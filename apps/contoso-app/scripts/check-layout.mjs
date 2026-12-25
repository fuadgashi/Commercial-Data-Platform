// Checks the layout of every page, of the menu and of the AI assistant of Contoso App at phone, tablet
// and desktop sizes, in Microsoft Edge with the device emulation of Playwright, against the layout rules
// of docs/app.md, Appearance.
//
// Run from apps/contoso-app while `npm run dev` serves the app:
//   node scripts/check-layout.mjs [--size phone-portrait] [--page stock/orders] [--base http://localhost:5173]
//
// Edge opens with its own profile folder outside the repo; sign in by hand in that window on the first run.
// The screenshots and report.md hold data of Contoso and go to layout-screens/, which Git ignores;
// the console shows only names of pages and counts of breaks.
//
// Each page loads once in each of two Edge sessions, one with touch and one without; every size of a session
// reuses the loaded page. Exit code 0: the run is complete, read report.md. Exit code 2: a page showed loading
// placeholders until the timeout, so the run stopped.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';

const SIZES = [
    { name: 'phone-small', width: 320, height: 640, touch: true },
    { name: 'phone-portrait', width: 375, height: 812, touch: true },
    { name: 'phone-landscape', width: 812, height: 375, touch: true },
    { name: 'tablet-portrait', width: 768, height: 1024, touch: true },
    { name: 'tablet-landscape', width: 1024, height: 768, touch: true },
    { name: 'desktop', width: 1280, height: 800, touch: false },
];

// The addresses of SECTIONS in src/App.tsx; the run reports a page of the menu or of the tabs that this list lacks.
const PAGES = [
    'home',
    'contoso/sales', 'contoso/items', 'contoso/items/retailers', 'contoso/partners', 'contoso/profit',
    'distributors/overview', 'distributors/responsible', 'distributors/reach',
    'stock/overview', 'stock/orders', 'stock/expiry',
    'investment/overview', 'investment/promotions',
    'plan/overview',
    'import/overview', 'import/suppliers', 'import/ours',
    'models/portfolio', 'models/groups',
];

const MIN_TOUCH_PX = 44;
const LIST_LIMIT = 8;
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const SESSION_RESTORE_MS = 15 * 1000;
const LOAD_TIMEOUT_MS = 60 * 1000;
const CLICK_TIMEOUT_MS = 5 * 1000;
const QUIET_MS = 400;
const RESIZE_QUIET_MS = 150;
const QUIET_LIMIT_MS = 3 * 1000;

const { values } = parseArgs({
    options: {
        base: { type: 'string', default: 'http://localhost:5173' },
        size: { type: 'string', multiple: true },
        page: { type: 'string', multiple: true },
        out: { type: 'string', default: 'layout-screens' },
        profile: { type: 'string', default: join(process.env.LOCALAPPDATA ?? '.', 'contoso-layout-edge') },
    },
});

function choose(all, wanted, nameOf, kind) {
    if (!wanted) return all;
    const unknown = wanted.filter((name) => !all.some((entry) => nameOf(entry) === name));
    if (unknown.length > 0) {
        throw new Error(`Unknown ${kind} ${unknown.join(', ')}; use ${all.map(nameOf).join(', ')}`);
    }
    return all.filter((entry) => wanted.includes(nameOf(entry)));
}

const base = new URL(values.base);
if (base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
    throw new Error(`Run the check only against the local dev server, not ${base.hostname}`);
}
const sizes = choose(SIZES, values.size, (size) => size.name, 'size');
const pages = choose(PAGES, values.page, (name) => name, 'page');
const outDir = resolve(values.out);
await mkdir(outDir, { recursive: true });
await rm(join(outDir, 'report.md'), { force: true });

const slug = (text) => text.replace(/[^a-z0-9]+/g, '-');
const report = [];
const missing = new Set();

/** Waits until the menu of the app is in the page, and asks for the sign-in when the sign-in button shows. */
async function waitForApp(page) {
    // the menu holds this link, also while a narrow window hides the menu
    const menu = page.locator('aside a[href="#contoso"]').first();
    const restored = await menu.waitFor({ state: 'attached', timeout: SESSION_RESTORE_MS }).then(() => true, () => false);
    if (restored) return;
    if (await page.getByRole('button', { name: /sign in/i }).isVisible().catch(() => false)) {
        console.log('Sign in by hand in the Edge window; waiting up to 5 minutes.');
    }
    await menu.waitFor({ state: 'attached', timeout: SIGN_IN_TIMEOUT_MS });
}

/** Waits until the page stays unchanged for a moment, at most 3 seconds, because an animation may never end. */
async function quiet(page, still = QUIET_MS) {
    await page.evaluate(({ still, limit }) => new Promise((done) => {
        const finish = () => {
            observer.disconnect();
            clearTimeout(timer);
            clearTimeout(end);
            done();
        };
        let timer = setTimeout(finish, still);
        const end = setTimeout(finish, limit);
        const observer = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(finish, still);
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    }), { still, limit: QUIET_LIMIT_MS });
}

/** Waits until the page shows no loading placeholder; returns false when the timeout passes first. */
async function settle(page) {
    const loading = () => document.querySelectorAll('.animate-pulse, [aria-busy="true"]').length > 0;
    const end = Date.now() + LOAD_TIMEOUT_MS;
    do {
        await quiet(page);
        // a query that starts after another query brings a new placeholder, so look again after each wait
        if (!(await page.evaluate(loading))) return true;
        await page.waitForFunction(() => document.querySelectorAll('.animate-pulse, [aria-busy="true"]').length === 0, null, { timeout: Math.max(1, end - Date.now()) }).catch(() => {});
    } while (Date.now() < end);
    return false;
}

async function resize(page, size) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await quiet(page, RESIZE_QUIET_MS);
    await page.evaluate(() => window.scrollTo(0, 0));
}

/** Runs in the browser: measures the window against the layout rules. */
function measureLayout({ minTouch, limit, touch, width }) {
    const height = window.innerHeight;
    const parents = function* (element) {
        for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) yield node;
    };
    const describe = (element) => {
        const label = element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '';
        const text = label.replace(/\s+/g, ' ').trim().slice(0, 40);
        return `${element.tagName.toLowerCase()}${text ? ` "${text}"` : ''}`;
    };
    const visible = (element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        // an element of one pixel is text for screen readers only
        return style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1;
    };
    const clipped = (element) => [...parents(element)].some((node) => getComputedStyle(node).overflowX !== 'visible');
    const fixed = (element) => [element, ...parents(element)].some((node) => getComputedStyle(node).position === 'fixed');
    const all = [...document.body.querySelectorAll('*')].filter(visible);

    // 1. a page wider than the window, with the deepest elements past the right edge that no container clips
    const pageWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const past = new Set(all.filter((element) => element.getBoundingClientRect().right > width + 1 && !clipped(element) && !fixed(element)));
    const causes = [...past]
        .filter((element) => ![...element.children].some((child) => past.has(child)))
        .slice(0, limit)
        .map((element) => `${describe(element)} ends at ${Math.round(element.getBoundingClientRect().right)} px`);

    // 2. touch areas below the minimum; a link inside a sentence is no touch area of its own
    const controls = all.filter((element) => element.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]'));
    const small = !touch ? [] : controls.filter((element) => {
        if (element.matches('p a[href], li a[href]') && getComputedStyle(element).display === 'inline') return false;
        const rect = element.getBoundingClientRect();
        // half a pixel of tolerance for rounding
        return rect.width < minTouch - 0.5 || rect.height < minTouch - 0.5;
    });

    // 3. controls outside the window in a fixed or a stuck container that does not scroll
    const outOfReach = controls.filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.top < height && rect.bottom > 0 && rect.left < width && rect.right > 0) return false;
        for (const node of parents(element)) {
            const style = getComputedStyle(node);
            const scrolls = (value, content, box) => (value === 'auto' || value === 'scroll') && content > box;
            if (scrolls(style.overflowY, node.scrollHeight, node.clientHeight) || scrolls(style.overflowX, node.scrollWidth, node.clientWidth)) return false;
            if (style.position === 'fixed') return true;
            if (style.position === 'sticky' && style.top !== 'auto' && Math.abs(node.getBoundingClientRect().top - parseFloat(style.top)) < 1) return true;
        }
        return false;
    });

    // 4. the share of the window under a pinned header, for information
    const headers = all.filter((element) => {
        const rect = element.getBoundingClientRect();
        return ['sticky', 'fixed'].includes(getComputedStyle(element).position) && Math.abs(rect.top) < 1 && rect.width > width / 2 && rect.height < height;
    });

    return {
        pageWidth,
        wider: pageWidth > width + 1,
        causes,
        smallCount: small.length,
        small: small.slice(0, limit).map((element) => {
            const rect = element.getBoundingClientRect();
            return `${describe(element)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
        }),
        outOfReach: outOfReach.slice(0, limit).map(describe),
        errors: all.filter((element) => element.matches('[role="alert"]')).length,
        headerShare: Math.round((Math.max(0, ...headers.map((element) => element.getBoundingClientRect().height)) / height) * 100),
    };
}

/** Measures the open view, writes the findings to the report and takes the screenshot. */
async function check(page, size, name, fullPage) {
    const result = await page.evaluate(measureLayout, { minTouch: MIN_TOUCH_PX, limit: LIST_LIMIT, touch: size.touch, width: size.width });
    const breaks = [];
    if (result.errors > 0) breaks.push([`${result.errors} error messages show in place of data`, []]);
    if (result.wider) breaks.push([`the page is ${result.pageWidth} px wide in a window of ${size.width} px`, result.causes]);
    if (result.smallCount > 0) breaks.push([`${result.smallCount} controls have a touch area below ${MIN_TOUCH_PX} by ${MIN_TOUCH_PX} px`, result.small]);
    if (result.outOfReach.length > 0) breaks.push(['controls out of reach', result.outOfReach]);
    const lines = breaks.flatMap(([text, items]) => [`- BREAK: ${text}`, ...items.map((item) => `  - ${item}`)]);
    if (breaks.length === 0) lines.push('- no break');
    lines.push(`- the pinned header covers ${result.headerShare}% of the window height`);
    report.push(`### ${size.name} · ${name}\n\n${lines.join('\n')}`);
    await page.screenshot({ path: join(outDir, `${size.name}-${slug(name)}.png`), fullPage });
    console.log(`  ${size.name} ${name}: ${breaks.length} breaks, header ${result.headerShare}%`);
}

function recordBreak(size, name, text) {
    report.push(`### ${size.name} · ${name}\n\n- BREAK: ${text}`);
    console.log(`  ${size.name} ${name}: BREAK: ${text}`);
}

/** Notes every address of the menu and of the open tabs that PAGES lacks. */
async function compareAddresses(page) {
    const hrefs = await page.locator('aside nav a[href^="#"], header nav a[href^="#"]').evaluateAll((links) => links.map((link) => link.getAttribute('href').slice(1)));
    for (const href of hrefs) {
        if (!PAGES.some((name) => name === href || name.startsWith(`${href}/`))) missing.add(href);
    }
}

/** Opens and checks the menu where a button opens the menu, then the AI assistant. */
async function checkPanels(page, size) {
    const menuButton = page.locator('header button:has(svg.lucide-menu)');
    const drawer = page.locator('aside[role="dialog"]');
    const hasDrawer = await menuButton.isVisible();
    if (hasDrawer) {
        await menuButton.click({ timeout: CLICK_TIMEOUT_MS });
        await quiet(page);
        await check(page, size, 'menu', false);
    }
    const chatButton = (hasDrawer ? drawer : page.locator('aside')).locator('button:has(svg.lucide-sparkles)').first();
    try {
        await chatButton.click({ timeout: CLICK_TIMEOUT_MS });
    } catch {
        recordBreak(size, 'assistant', 'the button of the AI assistant is out of reach');
        await page.keyboard.press('Escape');
        return;
    }
    await quiet(page);
    await check(page, size, 'assistant', false);
    try {
        await page.getByRole('button', { name: /^(Close the assistant|Close the assistant)$/ }).click({ timeout: CLICK_TIMEOUT_MS });
    } catch {
        recordBreak(size, 'assistant', 'the button that closes the AI assistant is out of reach');
        // a new load closes the AI assistant for the next size
        await page.reload();
        await waitForApp(page);
        await settle(page);
    }
    await quiet(page);
}

/** Runs one Edge session; returns false when a page never finished loading. */
async function runSession(group) {
    const first = group[0];
    const context = await chromium.launchPersistentContext(values.profile, {
        channel: 'msedge',
        chromiumSandbox: true,
        headless: false,
        viewport: { width: first.width, height: first.height },
        deviceScaleFactor: first.touch ? 2 : 1,
        isMobile: first.touch,
        hasTouch: first.touch,
    });
    try {
        const page = context.pages()[0] ?? (await context.newPage());
        await page.goto(base.href);
        await waitForApp(page);
        for (const name of pages) {
            await page.evaluate((hash) => { window.location.hash = hash; }, name);
            if (!(await settle(page))) {
                console.log(`STOP: ${name} shows loading placeholders after ${LOAD_TIMEOUT_MS / 1000} seconds`);
                report.push(`### STOP at ${name}\n\n- the page shows loading placeholders after ${LOAD_TIMEOUT_MS / 1000} seconds`);
                return false;
            }
            await compareAddresses(page);
            for (const size of group) {
                await resize(page, size);
                await check(page, size, name, true);
            }
        }
        for (const size of group) {
            await resize(page, size);
            await checkPanels(page, size);
        }
        return true;
    } finally {
        await context.close();
    }
}

let complete = true;
try {
    for (const group of [sizes.filter((size) => size.touch), sizes.filter((size) => !size.touch)]) {
        if (complete && group.length > 0) complete = await runSession(group);
    }
} finally {
    if (missing.size > 0) {
        report.unshift(`### Pages outside the check\n\n${[...missing].map((href) => `- BREAK: PAGES lacks ${href}`).join('\n')}`);
        console.log(`BREAK: PAGES lacks ${[...missing].join(', ')}`);
    }
    await writeFile(join(outDir, 'report.md'), `# Layout check\n\n${report.join('\n\n')}\n`);
    console.log(`report: ${join(outDir, 'report.md')}`);
}
process.exitCode = complete ? 0 : 2;
