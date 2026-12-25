import { useEffect, useRef, useState, type ComponentType } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useViewer } from "@/hooks/viewer.context";
import { formatChange, formatEuro, widthOf, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { cn } from "@/lib/utils";
import { connection, contosoFilterChoices, contosoFilters, contosoPeriod } from "@/queries";

/**
 * The parts that the tabs of Contoso share: the filters, the comparisons of the figures, and the
 * bars and the tags of a row. The period has its own file, `period-picker.tsx`.
 */

type Period = contosoPeriod.Period;

export function Skeleton({ className }: { className: string }) {
    return <div className={`animate-pulse rounded-card border border-border bg-card ${className}`} aria-busy="true" />;
}

export function QueryError({ message }: { message: string }) {
    return (
        <div role="alert" className="rounded-card border border-destructive/40 bg-card p-6 text-300 leading-300 text-foreground">
            <ErrorText message={message} />
        </div>
    );
}

/** Green for a rise and red for a fall; `upIsBad` turns it round, as for returns. */
function changeClass(value: number | null, upIsBad = false) {
    if (value === null || value === 0) return "text-muted-foreground";
    return (value > 0) !== upIsBad ? "text-good" : "text-bad";
}

// ---------------------------------------------------------------------------------------------
// The filters

type Filters = contosoFilters.Filters;
type ItemFilter = "group" | "family" | "item";

const ITEM_COLUMN = { group: "agent_group", family: "product_family", item: "description" } as const;

/** A list long enough to need a search box. */
const SEARCH_FROM = 8;

function sorted(values: Iterable<string>): string[] {
    return [...values].sort((a, b) => a.localeCompare(b));
}

/**
 * The choices of one filter on the items: the values of the rows that the other two filters on the
 * items keep, so choosing a group narrows the families and the items; a chosen value stays a
 * choice when the period has no sales of it.
 */
function itemChoices(rows: contosoFilterChoices.ItemChoice[], filters: Filters, key: ItemFilter): string[] {
    const others = (Object.keys(ITEM_COLUMN) as ItemFilter[]).filter((other) => other !== key);
    const values = new Set<string>(filters[key]);
    for (const row of rows) {
        const kept = others.every((other) => {
            const value = row[ITEM_COLUMN[other]];
            return filters[other].length === 0 || (value !== null && filters[other].includes(value));
        });
        const value = row[ITEM_COLUMN[key]];
        if (kept && value) values.add(value);
    }
    return sorted(values);
}

/** A branch or a leaf of a drill-down: the values it holds are the partners under it. */
interface TreeNode {
    key: string;
    label: string;
    values: string[];
    children?: TreeNode[];
}

/**
 * The partners as a drill-down: the customer type, then the city, then the partner, each level in
 * alphabetical order; an empty type or city shows as "(none)". A chosen partner without sales in
 * the period stays a choice at the top.
 */
function partnerTree(rows: contosoFilterChoices.PartnerChoice[], chosen: readonly string[], blank: string): TreeNode[] {
    const types = new Map<string, Map<string, Set<string>>>();
    const listed = new Set<string>();
    for (const row of rows) {
        if (!row.name) continue;
        const type = row.customer_type || blank;
        const city = row.city || blank;
        if (!types.has(type)) types.set(type, new Map());
        const cities = types.get(type) as Map<string, Set<string>>;
        if (!cities.has(city)) cities.set(city, new Set());
        (cities.get(city) as Set<string>).add(row.name);
        listed.add(row.name);
    }
    const leaf = (path: string, name: string): TreeNode => ({ key: `${path}/${name}`, label: name, values: [name] });
    const tree = sorted(types.keys()).map((type) => {
        const cities = types.get(type) as Map<string, Set<string>>;
        const children = sorted(cities.keys()).map((city) => {
            const names = sorted(cities.get(city) as Set<string>);
            return { key: `${type}/${city}`, label: city, values: names, children: names.map((n) => leaf(`${type}/${city}`, n)) };
        });
        return { key: type, label: type, values: children.flatMap((c) => c.values), children };
    });
    return [...chosen.filter((n) => !listed.has(n)).map((n) => leaf("", n)), ...tree];
}

/** The leaves of a tree whose label holds the search, with the branches that lead to them. */
function searchTree(nodes: TreeNode[], search: string): TreeNode[] {
    const term = search.toLowerCase();
    return nodes.flatMap((node) => {
        if (!node.children) return node.label.toLowerCase().includes(term) ? [node] : [];
        const children = searchTree(node.children, search);
        return children.length > 0 ? [{ ...node, children, values: children.flatMap((c) => c.values) }] : [];
    });
}

/** A checkbox that shows a branch with some of its values chosen as neither on nor off. */
function TreeCheck({ state, onChange }: { state: "on" | "off" | "some"; onChange: () => void }) {
    const box = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (box.current) box.current.indeterminate = state === "some";
    }, [state]);
    return (
        <input ref={box} type="checkbox" checked={state === "on"} onChange={onChange} className="mt-0.5 size-3.5 shrink-0 pointer-coarse:mt-0 accent-[var(--color-brand)]" />
    );
}

/**
 * The rows of a drill-down: a branch opens and closes with its arrow and shows how many partners
 * it holds; ticking a branch chooses every partner under it, or clears them when all are chosen.
 */
function TreeRows({ nodes, depth, chosen, expanded, searching, onExpand, onToggle }: {
    nodes: TreeNode[];
    depth: number;
    chosen: readonly string[];
    expanded: ReadonlySet<string>;
    searching: boolean;
    onExpand: (key: string) => void;
    onToggle: (values: string[]) => void;
}) {
    return (
        <>
            {nodes.map((node) => {
                const picked = node.values.filter((v) => chosen.includes(v)).length;
                const state = picked === 0 ? "off" : picked === node.values.length ? "on" : "some";
                const isOpen = searching || expanded.has(node.key);
                return (
                    <li key={node.key}>
                        <div className="flex items-start gap-1 rounded-md py-1.5 pr-2 pointer-coarse:items-center pointer-coarse:py-0 hover:bg-hover" style={{ paddingLeft: `${0.25 + depth}rem` }}>
                            {node.children ? (
                                <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    aria-label={node.label}
                                    onClick={() => onExpand(node.key)}
                                    className="pointer-coarse:mt-0 pointer-coarse:size-11 mt-0.5 grid size-4 shrink-0 place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                    <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} aria-hidden="true" />
                                </button>
                            ) : (
                                <span className="size-4 shrink-0 pointer-coarse:w-11" />
                            )}
                            <label className={`flex min-w-0 flex-1 cursor-pointer items-start gap-2 pointer-coarse:min-h-11 pointer-coarse:items-center text-200 leading-200 text-foreground ${node.children ? "font-semibold" : ""}`}>
                                <TreeCheck state={state} onChange={() => onToggle(node.values)} />
                                <span className="min-w-0">{node.label}</span>
                                {node.children && <span className="ml-auto shrink-0 font-normal text-muted-foreground">{node.values.length}</span>}
                            </label>
                        </div>
                        {node.children && isOpen && (
                            <ul>
                                <TreeRows nodes={node.children} depth={depth + 1} chosen={chosen} expanded={expanded} searching={searching} onExpand={onExpand} onToggle={onToggle} />
                            </ul>
                        )}
                    </li>
                );
            })}
        </>
    );
}

/**
 * One filter as a pill beside the period: its name, then "All", the one value chosen or how
 * many. It opens a checklist, or with `tree` a drill-down, with a search box for a long list; it
 * closes on a click outside it or on Escape. With `inSheet` it fills the row of the sheet of the filters,
 * and its list opens in place under it and closes on a second tap.
 */
export function FilterMenu({ label, choices, tree, chosen, onChange, inSheet = false }: {
    label: string;
    choices: string[];
    tree?: TreeNode[];
    chosen: readonly string[];
    onChange: (chosen: readonly string[]) => void;
    inSheet?: boolean;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    const box = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // In the sheet a list that closes on the touch moves the filter under the finger away
        if (!open || inSheet) return;
        const close = (e: MouseEvent) => {
            if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
        };
        const escape = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", escape);
        };
    }, [open, inSheet]);

    const shown = search ? choices.filter((c) => c.toLowerCase().includes(search.toLowerCase())) : choices;
    const summary = chosen.length === 0 ? w.filterAll : chosen.length === 1 ? chosen[0] : `${chosen.length} ${w.filterChosen}`;
    const toggle = (value: string) =>
        onChange(chosen.includes(value) ? chosen.filter((c) => c !== value) : [...chosen, value]);
    // A branch: clear its values when all are chosen, else choose the rest
    const toggleAll = (values: string[]) =>
        onChange(values.every((v) => chosen.includes(v)) ? chosen.filter((c) => !values.includes(c)) : [...chosen, ...values.filter((v) => !chosen.includes(v))]);
    const expand = (key: string) =>
        setExpanded((was) => {
            const next = new Set(was);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    const shownTree = tree && search ? searchTree(tree, search) : tree;

    return (
        <div ref={box} className={inSheet ? "w-full" : "relative"}>
            <button
                type="button"
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open);
                    setSearch("");
                }}
                title={chosen.length > 1 ? chosen.join("\n") : undefined}
                // Plain class strings: cn would drop text-200 beside the colour
                className={`flex ${inSheet ? "w-full px-4" : "max-w-[15rem] px-3"} items-center gap-1.5 rounded-full border py-1.5 text-200 leading-200 outline-none pointer-coarse:min-h-11 transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                    chosen.length > 0 ? "border-brand bg-brand/5 text-foreground" : "border-strong-border text-foreground hover:bg-hover"
                }`}
            >
                <span className="shrink-0 text-muted-foreground">{label}</span>
                <span className={`min-w-0 truncate ${chosen.length > 0 ? "font-semibold" : ""}`}>{summary}</span>
                <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", inSheet && "ml-auto", open && "rotate-180")} aria-hidden="true" />
            </button>
            {open && (
                <div className={`mt-1.5 flex flex-col rounded-card border border-border bg-card p-2 ${inSheet ? "" : "absolute left-0 top-full z-30 w-72 max-w-[calc(100vw-2rem)] shadow-lg"}`} role="group" aria-label={label}>
                    {choices.length > SEARCH_FROM && (
                        <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={w.filterSearch}
                            aria-label={`${label}: ${w.filterSearch}`}
                            autoFocus={!inSheet}
                            className="pointer-coarse:min-h-11 mb-1.5 rounded-md border border-strong-border bg-card px-2 py-1.5 text-200 leading-200 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    )}
                    <ul className="max-h-64 overflow-y-auto overscroll-contain">
                        {shownTree && (
                            <TreeRows nodes={shownTree} depth={0} chosen={chosen} expanded={expanded} searching={search !== ""} onExpand={expand} onToggle={toggleAll} />
                        )}
                        {!shownTree && shown.map((choice) => (
                            <li key={choice}>
                                <label className="flex cursor-pointer items-start gap-2 pointer-coarse:min-h-11 pointer-coarse:items-center rounded-md px-2 py-1.5 text-200 leading-200 text-foreground hover:bg-hover">
                                    <input type="checkbox" checked={chosen.includes(choice)} onChange={() => toggle(choice)} className="mt-0.5 size-3.5 shrink-0 pointer-coarse:mt-0 accent-[var(--color-brand)]" />
                                    <span className="min-w-0">{choice}</span>
                                </label>
                            </li>
                        ))}
                        {(shownTree ?? shown).length === 0 && <li className="px-2 py-1.5 text-200 leading-200 text-muted-foreground">{w.filterNothing}</li>}
                    </ul>
                    {chosen.length > 0 && (
                        <button
                            type="button"
                            onClick={() => onChange([])}
                            className="mt-1.5 self-end rounded-full px-2.5 py-1 pointer-coarse:min-h-11 text-100 leading-100 font-semibold text-brand-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {w.filterAll}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * Group, Product family, Product and Partner as pills in the bar of the period. Each list
 * offers what sold in the period under the other filters; "Clear filters" clears all four. With
 * `sellOut`, for the pages of the distributors, the three filters on the items alone, offering what
 * the distributors sold; the partner stays as chosen for the Contoso tabs.
 */
export function FilterBar({ period, filters, sellOut = false, onChange, inSheet = false }: { period: Period; filters: Filters; sellOut?: boolean; onChange: (filters: Filters) => void; inSheet?: boolean }) {
    const { culture } = useViewer();
    const w = words(culture);
    const items = useSemanticModelQuery({ connection, query: contosoFilterChoices.itemsQuery(period, filters, sellOut) });
    const partners = useSemanticModelQuery({ connection, query: contosoFilterChoices.partnersQuery(period, filters) });
    const itemRows = rowsOf<contosoFilterChoices.ItemChoice>(items.data);
    const partnerRows = rowsOf<contosoFilterChoices.PartnerChoice>(partners.data);
    const partnerNames = new Set<string>(filters.partner);
    for (const p of partnerRows) if (p.name) partnerNames.add(p.name);

    const fields: { key: contosoFilters.FilterKey; label: string; choices: string[]; tree?: TreeNode[] }[] = [
        { key: "group", label: w.filterGroup, choices: itemChoices(itemRows, filters, "group") },
        { key: "family", label: w.filterFamily, choices: itemChoices(itemRows, filters, "family") },
        { key: "item", label: w.filterItem, choices: itemChoices(itemRows, filters, "item") },
    ];
    if (!sellOut) fields.push({ key: "partner", label: w.filterPartner, choices: sorted(partnerNames), tree: partnerTree(partnerRows, filters.partner, w.filterBlank) });
    const anyChosen = fields.some((f) => filters[f.key].length > 0);

    return (
        <>
            {!inSheet && <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />}
            {fields.map((f) => (
                <FilterMenu key={f.key} inSheet={inSheet} label={f.label} choices={f.choices} tree={f.tree} chosen={filters[f.key]} onChange={(chosen) => onChange({ ...filters, [f.key]: chosen })} />
            ))}
            {anyChosen && (
                <button
                    type="button"
                    onClick={() => onChange(sellOut ? { ...contosoFilters.NO_FILTERS, partner: filters.partner } : contosoFilters.NO_FILTERS)}
                    className="rounded-full px-2.5 py-1.5 pointer-coarse:min-h-11 text-200 leading-200 font-semibold text-brand-foreground outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {w.clearFilters}
                </button>
            )}
        </>
    );
}

// ---------------------------------------------------------------------------------------------
// The comparisons of the figures

/**
 * Sales against the plan the model's change compares with: the plan and its amount, then one bar
 * on the scale of the larger of the sales and the plan, so the bar says whether the plan is
 * reached. The sales stand in dark blue up to the plan; past the plan they go on in green, with a
 * dark mark at the plan; short of the plan, the part of the plan not reached stands in red. Under
 * the bar, the model's change against the plan to date said as above or below it, and a note on the
 * right, such as the plan of the whole month and the share of it due by today.
 */
export function PlanProgress({ label, plan, sales, change, note }: {
    label: string;
    plan: number | null;
    sales: number | null;
    change: number | null;
    /** A note under the bar on the right, such as the plan of the whole month and the working days. */
    note?: string | null;
}) {
    const { culture } = useViewer();
    const w = words(culture);
    const said = change === null ? null : change >= 0 ? w.abovePlan : w.belowPlan;
    // The sales and the plan on the scale of the larger, in percent
    const scale = Math.max(plan ?? 0, sales ?? 0, 0);
    const share = (v: number) => (scale > 0 ? (Math.max(0, v) / scale) * 100 : 0);
    const within = share(Math.min(sales ?? 0, plan ?? 0));
    const over = share((sales ?? 0) - (plan ?? 0));
    const short = share((plan ?? 0) - (sales ?? 0));
    const summary = [`${w.kpiSales}: ${formatEuro(sales, culture)}`, `${label}: ${formatEuro(plan, culture)}`, ...(note ? [note] : [])].join("\n");
    return (
        <div className="text-200 leading-200">
            <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-muted-foreground">{label}</span>
                <span className="shrink-0 font-numeric text-300 leading-300 font-semibold text-emphasis-foreground" >{formatEuro(plan, culture)}</span>
            </div>
            <div className="relative mt-2" role="img" aria-label={summary} title={summary}>
                <div className="flex h-3 overflow-hidden rounded-full bg-plan/15">
                    <span className="h-full bg-this-year" style={{ width: `${within}%` }} />
                    {over > 0 && <span className="h-full bg-good" style={{ width: `${over}%` }} />}
                    {short > 0 && <span className="h-full bg-bad/25" style={{ width: `${short}%` }} />}
                </div>
                {over > 0 && (
                    // The plan, where the sales pass it
                    <span className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-emphasis-foreground" style={{ left: `${within}%` }} />
                )}
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-100 leading-100">
                {said ? <span className={`font-semibold ${changeClass(change)}`}>{formatChange(change, culture)} {said}</span> : <span />}
                {(note || over > 0) && (
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        {over > 0 && <span className="inline-block h-2.5 w-0.5 rounded-full bg-emphasis-foreground" aria-hidden="true" />}
                        {note ?? w.plan}
                    </span>
                )}
            </div>
        </div>
    );
}

export type Series = "this" | "last" | "plan";

const SERIES_COLOR = { this: "bg-this-year", last: "bg-last-year", plan: "bg-plan" } as const;

export function Dot({ series }: { series: Series }) {
    return <span className={`inline-block size-2 shrink-0 rounded-full ${SERIES_COLOR[series]}`} aria-hidden="true" />;
}

/** A bar's width on the shared scale, with at least a sliver for a value above zero. */
function barStyle(value: number | null | undefined, max: number) {
    const share = Math.min(1, Math.max(0, (value ?? 0) / max));
    return { width: `${(share * 100).toFixed(2)}%`, minWidth: share > 0 ? "2px" : undefined };
}

/**
 * The bars nest on one scale: for the year the plan to date as the widest band, the
 * same days last year as a band inside it, and this year as a solid bar in the middle,
 * so each gap shows at a glance.
 */
export function Bars({ f, max, withPlan, open }: {
    f: { sales: number | null; prior: number | null; plan?: number | null };
    max: number;
    withPlan: boolean;
    open?: boolean;
}) {
    return (
        <span className={`relative flex min-w-0 items-center ${withPlan ? "h-3.5" : "h-2.5"}`} aria-hidden="true">
            {withPlan && <span className={`absolute inset-y-0 left-0 rounded-[3px] ${SERIES_COLOR.plan}`} style={barStyle(f.plan, max)} />}
            <span className={`absolute left-0 rounded-[3px] ${withPlan ? "inset-y-0.5" : "inset-y-0"} ${SERIES_COLOR.last}`} style={barStyle(f.prior, max)} />
            <span className={`relative h-1.5 rounded-[2px] ${open ? "bg-signal" : SERIES_COLOR.this}`} style={barStyle(f.sales, max)} />
        </span>
    );
}

/**
 * One change as small text, green or red, under the amount it compares with; the hover names what
 * it compares with. No tag without a base to compare with: the model counts a blank base as +100%.
 */
export function Tag({ value, base, label }: { value: number | null | undefined; base: number | null | undefined; label: string }) {
    const { culture } = useViewer();
    if (value === null || value === undefined || !base) return null;
    const tone = value > 0 ? "text-good" : value < 0 ? "text-bad" : "text-muted-foreground";
    return (
        <span className={`whitespace-nowrap font-numeric text-[10px] leading-3 font-semibold ${tone}`} title={label}>
            {formatChange(value, culture)}
        </span>
    );
}

// ---------------------------------------------------------------------------------------------
// The tiles of a strip and the path to a choice

/** One change in a tile: the arrow and the percentage in green or red, then what it compares with. */
export interface Change {
    value: number | null;
    /** Nothing to compare with hides the change: the model counts a blank base as +100%. */
    base: number | null;
    against: string;
    /** What it compares with and its amount, on hover. */
    title: string;
}

/** A thin bar of a value filling its plan, with an optional mark at the working days passed. */
export interface Meter {
    value: number | null;
    of: number | null;
    title: string;
    mark?: number | null;
    markTitle?: string;
}

/**
 * One figure of a strip: the name, the value, short and in full on hover, at most two changes,
 * one muted line of detail and, for a figure with a plan, a thin bar of it filling the plan. With
 * `onClick` the whole tile is a switch, outlined while `pressed`.
 */
export function Tile({ icon: Icon, title, value, full, changes, detail, meter, onClick, pressed }: {
    icon: ComponentType<{ className?: string }>;
    title: string;
    value: string;
    full?: string;
    changes: Change[];
    detail?: string;
    meter?: Meter;
    onClick?: () => void;
    pressed?: boolean;
}) {
    const { culture } = useViewer();
    return (
        <section className={`relative flex min-w-0 flex-col rounded-card border bg-card px-4 py-3.5 ${pressed ? "border-this-year" : "border-border"} ${onClick ? "hover:bg-hover" : ""}`} aria-label={title}>
            {onClick && (
                <button type="button" onClick={onClick} aria-pressed={pressed} aria-label={title} title={detail} className="absolute inset-0 rounded-card outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            )}
            <h2 className="flex items-center gap-1.5 text-100 leading-100 font-bold uppercase tracking-[0.06em] text-muted-foreground">
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{title}</span>
            </h2>
            <p className="mt-1.5 truncate font-numeric text-500 leading-500 font-bold tracking-tight text-emphasis-foreground" title={full}>{value}</p>
            {changes.map((c) =>
                c.base ? (
                    <p key={c.against} className="mt-0.5 text-100 leading-100" title={c.title}>
                        <span className={`font-semibold ${c.value === null || c.value === 0 ? "text-muted-foreground" : c.value > 0 ? "text-good" : "text-bad"}`}>{formatChange(c.value, culture)}</span>{" "}
                        <span className="text-muted-foreground">{c.against}</span>
                    </p>
                ) : null,
            )}
            {meter && (
                <div className="relative mt-2" title={meter.title}>
                    <div className="h-1 overflow-hidden rounded-full bg-plan/20">
                        <div className="h-full rounded-full bg-this-year" style={{ width: widthOf(meter.value, meter.of) }} />
                    </div>
                    {meter.mark !== undefined && meter.mark !== null && (
                        <span className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-plan" style={{ left: widthOf(meter.mark, 1) }} title={meter.markTitle} />
                    )}
                </div>
            )}
            {detail && <p className="mt-auto truncate pt-1.5 text-100 leading-100 text-muted-foreground" title={detail}>{detail}</p>}
        </section>
    );
}

/** A step of a path to a choice; a step with `onClick` or `href` goes back to it. */
export interface Crumb {
    label: string;
    onClick?: () => void;
    href?: string;
}

/** The path to a choice, each step before the last a way back to it. */
export function Crumbs({ crumbs, label }: { crumbs: Crumb[]; label: string }) {
    const link = "truncate rounded pointer-coarse:py-3.5 font-semibold text-brand-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";
    return (
        <nav aria-label={label} className="flex min-w-0 flex-wrap items-center gap-x-1 text-200 leading-200">
            {crumbs.map((c, i) => (
                <span key={i} className="flex min-w-0 items-center gap-x-1">
                    {i > 0 && <ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    {c.href ? (
                        <a href={c.href} className={link}>{c.label}</a>
                    ) : c.onClick ? (
                        <button type="button" onClick={c.onClick} className={link}>{c.label}</button>
                    ) : (
                        <span className="truncate font-medium text-foreground" aria-current="page">{c.label}</span>
                    )}
                </span>
            ))}
        </nav>
    );
}
