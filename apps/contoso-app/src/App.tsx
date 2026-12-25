import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgePercent, Boxes, CalendarDays, House, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Shapes, Ship, Sparkles, Sun, Target, Truck, Warehouse, X } from "lucide-react";

import { ChatPanel } from "@/components/chat-panel";
import { FilterButton, FilterSheet } from "@/components/filter-sheet";
import { PrivilegeGate } from "@/components/privilege-gate";
import { DistributorsPage } from "@/features/distributors/overview-page";
import { ImportFilters, ImportHeaderRow, ImportProvider } from "@/features/import/import-header";
import { OursPage } from "@/features/import/ours-page";
import { MarketPage } from "@/features/import/overview-page";
import { SuppliersPage } from "@/features/import/suppliers-page";
import { InvestmentPage } from "@/features/investment/overview-page";
import { PromotionsPage } from "@/features/investment/promotions-page";
import { PlanPage } from "@/features/plan/overview-page";
import { GroupsPage } from "@/features/models/groups-page";
import { PortfolioPage } from "@/features/models/portfolio-page";
import { ReachPage } from "@/features/distributors/reach-page";
import { ResponsiblePage } from "@/features/distributors/responsible-page";
import { HomePage } from "@/features/home/home-page";
import { ExpiryPage } from "@/features/stock/expiry-page";
import { OrdersPage } from "@/features/stock/orders-page";
import { StockPage } from "@/features/stock/stock-page";
import { ContosoItemsPage } from "@/features/contoso/items-page";
import { ContosoPartnersPage } from "@/features/contoso/partners-page";
import { ContosoProfitPage } from "@/features/contoso/profit-page";
import { ContosoSalesPage } from "@/features/contoso/sales-page";
import { ContosoFilters, ContosoHeaderRow, ContosoProvider } from "@/features/contoso/contoso-header";
import { useSignOut } from "@/hooks/auth.context";
import { useImport } from "@/hooks/import.context";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { useThemeContext } from "@/hooks/theme.context";
import { useContoso } from "@/hooks/contoso.context";
import { useViewer } from "@/hooks/viewer.context";
import { formatDate, formatDateTime, toModelDate, words } from "@/lib/format";
import { rowsOf } from "@/lib/rows";
import { cn } from "@/lib/utils";
import { connection, freshness } from "@/queries";

/**
 * The sections of the menu and the tabs of each. A section with tabs opens on its first tab;
 * a tab names the pages under it. The address is `#<section>/<tab>`, or `#<section>/<tab>/<page>` for a page under a tab.
 */
const SECTIONS = [
    { id: "home", icon: House, tabs: [] },
    {
        id: "contoso",
        icon: Warehouse,
        tabs: [{ id: "sales" }, { id: "items", pages: ["retailers"] }, { id: "partners" }, { id: "profit" }],
    },
    { id: "distributors", icon: Truck, tabs: [{ id: "overview" }, { id: "responsible" }, { id: "reach" }] },
    { id: "stock", icon: Boxes, tabs: [{ id: "overview" }, { id: "orders" }, { id: "expiry" }] },
    { id: "investment", icon: BadgePercent, tabs: [{ id: "overview" }, { id: "promotions" }] },
    { id: "plan", icon: Target, tabs: [{ id: "overview" }] },
    { id: "import", icon: Ship, tabs: [{ id: "overview" }, { id: "suppliers" }, { id: "ours" }] },
    { id: "models", icon: Shapes, tabs: [{ id: "portfolio" }, { id: "groups" }] },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

interface Tab {
    id: string;
    /** The ids of the pages under the tab. */
    pages?: readonly string[];
}

interface Route {
    section: SectionId;
    tab: string | null;
    /** A page under the tab, such as `retailers`; the tab's own page when null. */
    page: string | null;
}

function parseRoute(hash: string): Route {
    const [sectionId, tabId, pageId] = hash.replace(/^#/, "").split("/");
    const section = SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0];
    const tabs: readonly Tab[] = section.tabs;
    const tab = tabs.find((t) => t.id === tabId) ?? tabs[0] ?? null;
    const page = tab && pageId && tab.pages?.includes(pageId) ? pageId : null;
    return { section: section.id, tab: tab?.id ?? null, page };
}

/** The page in the address bar, so the back button and a shared link open the same page. */
function useRoute(): Route {
    const [route, setRoute] = useState(() => parseRoute(window.location.hash));
    useEffect(() => {
        const onChange = () => setRoute(parseRoute(window.location.hash));
        window.addEventListener("hashchange", onChange);
        return () => window.removeEventListener("hashchange", onChange);
    }, []);
    return route;
}

function sectionLabel(id: SectionId, w: ReturnType<typeof words>): { title: string; note: string | null } {
    if (id === "distributors") return { title: w.distributorsPage.title, note: w.distributorsPage.note };
    if (id === "stock") return { title: w.stockPage.title, note: w.stockPage.note };
    if (id === "investment") return { title: w.investmentPage.title, note: w.investmentPage.note };
    if (id === "plan") return { title: w.planPage.title, note: w.planPage.note };
    if (id === "import") return { title: w.importPage.title, note: w.importPage.note };
    if (id === "models") return { title: w.modelsPage.title, note: w.modelsPage.note };
    return id === "contoso" ? { title: w.contoso, note: w.contosoNote } : { title: w.home, note: null };
}

function useLastRefresh(): Date | null {
    const { data } = useSemanticModelQuery({ connection, query: freshness.query });
    return toModelDate(rowsOf<freshness.Freshness>(data)[0]?.last_refresh);
}

/** The client's logo; on the dark theme it sits on a white plate, as its dark letters need a light ground. */
function ContosoLogo({ className }: { className?: string }) {
    return (
        <span className={cn("inline-flex items-center rounded-xl dark:bg-white dark:px-3 dark:py-2", className)}>
            <img src="/brand/logo.svg" alt="Contoso" className="block h-7 w-auto" />
        </span>
    );
}

/** The symbol alone, for the closed menu, on a white plate on both themes. */
function ContosoSymbol() {
    return (
        <span className="grid size-11 place-items-center rounded-xl bg-white p-1 ring-1 ring-border dark:ring-0">
            <img src="/brand/symbol.svg" alt="Contoso" className="block size-full" />
        </span>
    );
}

/** The menu closed or open, kept on the computer between visits; open when nothing is kept. */
const MENU_KEY = "contoso.menu.collapsed";
function useCollapsed(): [boolean, () => void] {
    const [collapsed, setCollapsed] = useState(() => {
        try {
            return window.localStorage.getItem(MENU_KEY) === "1";
        } catch {
            return false;
        }
    });
    const toggle = () =>
        setCollapsed((was) => {
            try {
                window.localStorage.setItem(MENU_KEY, was ? "0" : "1");
            } catch {
                /* the choice holds for this visit only */
            }
            return !was;
        });
    return [collapsed, toggle];
}

/** True while the window is at least 768 pixels wide: the chat then opens beside the page, and below it over the whole window. */
const WIDE_WINDOW = "(min-width: 768px)";
/** From this width the menu stands beside the page and the filters stay in the header row; below it the filters open as a sheet. */
const MENU_WINDOW = "(min-width: 1024px)";

const ICON_BUTTON =
    "grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The menu: the logo, the sections, the theme and the freshness of the model. With onToggle a button closes
 * the menu to a rail of the symbol and the icons of the sections, and opens the menu again.
 */
function SideMenu({
    lastRefresh,
    active,
    onNavigate,
    collapsed = false,
    onToggle,
    chatOpen = false,
    onChat,
}: {
    lastRefresh: Date | null;
    active: SectionId;
    onNavigate?: () => void;
    collapsed?: boolean;
    onToggle?: () => void;
    chatOpen?: boolean;
    /** Opens the chat beside the page, or closes it. */
    onChat?: () => void;
}) {
    const { culture } = useViewer();
    const { isDark, toggleTheme } = useThemeContext();
    const signOut = useSignOut();
    const w = words(culture);

    return (
        <div className="flex h-full flex-col">
            <div className={cn("relative flex h-20 shrink-0 items-center justify-center border-b border-border", collapsed ? "px-2" : "px-6")}>
                {collapsed ? <ContosoSymbol /> : <ContosoLogo />}
                {onToggle && !collapsed && (
                    <button type="button" onClick={onToggle} aria-label={w.collapseMenu} title={w.collapseMenu} className={cn(ICON_BUTTON, "absolute top-1/2 right-2 size-9 -translate-y-1/2 pointer-coarse:size-11")}>
                        <PanelLeftClose className="icon-size-300" aria-hidden="true" />
                    </button>
                )}
            </div>
            <nav aria-label={w.menu} className={cn("flex-1 overflow-y-auto py-6", collapsed ? "px-2" : "px-3")}>
                {onToggle && collapsed && (
                    <div className="mb-3 flex justify-center">
                        <button type="button" onClick={onToggle} aria-label={w.expandMenu} title={w.expandMenu} aria-expanded={false} className={ICON_BUTTON}>
                            <PanelLeftOpen className="icon-size-300" aria-hidden="true" />
                        </button>
                    </div>
                )}
                <ul className="flex flex-col gap-1">
                    {SECTIONS.map((section) => {
                        const { title, note } = sectionLabel(section.id, w);
                        const isActive = section.id === active;
                        return (
                            <li key={section.id}>
                                <a
                                    href={`#${section.id}`}
                                    onClick={onNavigate}
                                    aria-current={isActive ? "page" : undefined}
                                    aria-label={collapsed ? title : undefined}
                                    title={collapsed ? title : undefined}
                                    className={cn(
                                        "flex items-center rounded-2xl py-3 text-300 leading-300 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        collapsed ? "justify-center px-0" : "gap-3 px-4",
                                        isActive ? "bg-accent text-emphasis-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground",
                                    )}
                                >
                                    <section.icon className={cn("icon-size-300 shrink-0", isActive && "text-signal")} aria-hidden="true" />
                                    {!collapsed && (
                                        <span className="min-w-0">
                                            <span className="block">{title}</span>
                                            {note && <span className="block text-100 leading-100 font-normal text-muted-foreground">{note}</span>}
                                        </span>
                                    )}
                                </a>
                            </li>
                        );
                    })}
                </ul>
            </nav>
            <div className={cn("border-t border-border py-5", collapsed ? "px-2" : "px-3")}>
                {/* Business rule: the AI assistant opens from the foot of the menu, above the theme, as a panel beside the current page; it is no page (docs/app.md, AI assistant) */}
                {onChat && (
                    <button
                        type="button"
                        onClick={onChat}
                        aria-pressed={chatOpen}
                        aria-label={w.chat.title}
                        title={w.chat.title}
                        className={cn(
                            "mb-3 flex w-full items-center rounded-2xl py-3 text-left text-300 leading-300 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            collapsed ? "justify-center px-0" : "gap-3 px-4",
                            chatOpen ? "bg-accent text-emphasis-foreground" : "text-muted-foreground hover:bg-hover hover:text-foreground",
                        )}
                    >
                        <Sparkles className={cn("icon-size-300 shrink-0", chatOpen && "text-signal")} aria-hidden="true" />
                        {!collapsed && <span>{w.chat.title}</span>}
                    </button>
                )}
                <div className={cn("flex items-center gap-1", collapsed ? "flex-col" : "ml-1")}>
                    <button type="button" onClick={toggleTheme} aria-label={isDark ? w.lightMode : w.darkMode} title={isDark ? w.lightMode : w.darkMode} className={ICON_BUTTON}>
                        {isDark ? <Sun className="icon-size-300" aria-hidden="true" /> : <Moon className="icon-size-300" aria-hidden="true" />}
                    </button>
                    {signOut && (
                        <button type="button" onClick={signOut} aria-label={w.signOut} title={w.signOut} className={ICON_BUTTON}>
                            <LogOut className="icon-size-300" aria-hidden="true" />
                        </button>
                    )}
                </div>
                <div className={cn("mt-4 px-4", collapsed && "sr-only")}>
                    <p className="text-100 leading-100 font-bold uppercase tracking-[0.08em] text-muted-foreground">{w.freshness}</p>
                    <p className="mt-2 text-200 leading-200 text-muted-foreground">{w.dataAsOf}</p>
                    <p className="text-300 leading-300 font-semibold text-foreground">{formatDateTime(lastRefresh, culture)}</p>
                </div>
            </div>
        </div>
    );
}

function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
    const { culture } = useViewer();
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);
    return (
        <AnimatePresence>
            {open && (
                <div className="fixed inset-0 z-30 lg:hidden">
                    <motion.div className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
                    <motion.aside
                        role="dialog"
                        aria-modal="true"
                        className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-border bg-background shadow-container-16"
                        initial={{ x: "-100%" }}
                        animate={{ x: 0 }}
                        exit={{ x: "-100%" }}
                        transition={{ type: "spring", stiffness: 380, damping: 38 }}
                    >
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={words(culture).close}
                            className="absolute top-[1.125rem] right-3 z-10 grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-hover"
                        >
                            <X className="icon-size-300" aria-hidden="true" />
                        </button>
                        {children}
                    </motion.aside>
                </div>
            )}
        </AnimatePresence>
    );
}

/** The tabs of a section under its title. */
function SectionTabs({ route }: { route: Route }) {
    const { culture } = useViewer();
    const w = words(culture);
    const section = SECTIONS.find((s) => s.id === route.section);
    const tabs: readonly Tab[] = section?.tabs ?? [];
    if (tabs.length === 0) return null;
    const label = { sales: w.tabSales, items: w.tabItems, partners: w.tabPartners, profit: w.tabProfit, overview: route.section === "stock" ? w.stockPage.tab : route.section === "investment" ? w.investmentPage.tab : route.section === "plan" ? w.planPage.tab : route.section === "import" ? w.importPage.overviewTab : w.distributorsPage.tab, responsible: w.responsiblePage.tab, reach: w.reachPage.tab, orders: w.ordersPage.tab, expiry: w.expiryPage.tab, promotions: w.investmentPage.promotionsTab, suppliers: w.importPage.suppliersTab, ours: w.importPage.oursTab, portfolio: w.modelsPage.portfolioTab, groups: w.modelsPage.groupsTab } as Record<string, string>;
    const open = tabs.find((t) => t.id === route.tab) ?? tabs[0];

    return (
        <div className="border-t border-border px-4 sm:px-6 lg:px-10">
            <nav aria-label={w.sectionPages} className="-mb-px flex min-w-0 gap-1 overflow-x-auto">
                {tabs.map((tab) => {
                    const isOpen = tab.id === open.id;
                    return (
                        <a
                            key={tab.id}
                            href={`#${route.section}/${tab.id}`}
                            aria-current={isOpen ? "page" : undefined}
                            className={cn(
                                "shrink-0 border-b-2 px-3 py-3 text-300 leading-300 font-semibold whitespace-nowrap transition-colors max-lg:px-2 max-lg:text-[14px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                isOpen ? "border-signal text-emphasis-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {label[tab.id] ?? tab.id}
                        </a>
                    );
                })}
            </nav>
        </div>
    );
}

function Shell() {
    const { culture } = useViewer();
    const w = words(culture);
    const lastRefresh = useLastRefresh();
    const route = useRoute();
    const [menuOpen, setMenuOpen] = useState(false);
    const [collapsed, toggleCollapsed] = useCollapsed();
    // Business rule: the AI assistant opens beside the page and widens to the whole width right of the menu and back; below 768 pixels it covers the window (docs/app.md, AI assistant)
    const wideWindow = useMediaQuery(WIDE_WINDOW);
    const [chatOpen, setChatOpen] = useState(false);
    const [chatWide, setChatWide] = useState(false);
    const closeChat = () => {
        setChatOpen(false);
        setChatWide(false);
    };
    const toggleChat = () => (chatOpen ? closeChat() : setChatOpen(true));
    // Below 1024 pixels the filters open as a sheet from the top line; the pages of the sell-out keep no filter on the partner
    const filtersInSheet = !useMediaQuery(MENU_WINDOW);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const { filters } = useContoso();
    const { filters: marketFilters } = useImport();
    const sellOut = route.section === "investment" ? route.tab === "promotions" : route.section === "models" ? route.tab === "groups" : route.section !== "contoso";
    const activeFilters = route.section === "import"
        ? Object.values(marketFilters).filter((v) => v.length > 0).length
        : Object.entries(filters).filter(([key, v]) => v.length > 0 && !(sellOut && key === "partner")).length;
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), 0, 1);
    const title = route.section === "home" ? w.briefing : sectionLabel(route.section, w).title;

    return (
        <div className={cn("min-h-full lg:grid lg:transition-[grid-template-columns] lg:duration-200", collapsed ? "lg:grid-cols-[76px_1fr]" : "lg:grid-cols-[256px_1fr]")}>
            <aside className="sticky top-0 hidden h-screen overflow-hidden border-r border-border bg-rail/60 backdrop-blur lg:block">
                <SideMenu lastRefresh={lastRefresh} active={route.section} collapsed={collapsed} onToggle={toggleCollapsed} chatOpen={chatOpen} onChat={toggleChat} />
            </aside>
            <Drawer open={menuOpen} onClose={() => setMenuOpen(false)}>
                <SideMenu lastRefresh={lastRefresh} active={route.section} onNavigate={() => setMenuOpen(false)} chatOpen={chatOpen} onChat={() => { setMenuOpen(false); toggleChat(); }} />
            </Drawer>

            <div className="flex min-w-0">
                <div className={cn("flex min-h-screen min-w-0 flex-1 flex-col", chatOpen && chatWide && wideWindow && "hidden")}>
                    {/* Below 1024 pixels only the top line stays at the top while the page scrolls */}
                    <header className="border-border max-lg:contents lg:sticky lg:top-0 lg:z-20 lg:border-b lg:bg-background/75 lg:pt-[env(safe-area-inset-top)] lg:backdrop-blur-md">
                        <div className="flex h-16 items-center gap-3 border-border px-4 max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:-mb-px max-lg:box-content max-lg:border-b max-lg:bg-background/75 max-lg:pt-[env(safe-area-inset-top)] max-lg:backdrop-blur-md sm:px-6 lg:h-20 lg:px-10">
                            <button
                                type="button"
                                onClick={() => setMenuOpen(true)}
                                aria-label={w.menu}
                                className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-hover lg:hidden"
                            >
                                <Menu className="icon-size-300" aria-hidden="true" />
                            </button>
                            <h1 className="min-w-0 truncate font-page-title text-500 leading-500 font-bold tracking-tight text-emphasis-foreground lg:text-hero-700 lg:leading-hero-700">
                                {title}
                            </h1>
                            <div className="ml-auto flex shrink-0 items-center gap-1 lg:hidden">
                                {route.section !== "home" && <FilterButton active={activeFilters} open={filtersOpen} onClick={() => setFiltersOpen(true)} />}
                                <button
                                    type="button"
                                    onClick={toggleChat}
                                    aria-pressed={chatOpen}
                                    aria-label={w.chat.title}
                                    title={w.chat.title}
                                    className="grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-hover md:hidden"
                                >
                                    <Sparkles className="icon-size-300" aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                        <SectionTabs route={route} />
                        {route.section !== "home" ? (
                            route.section === "import" ? <ImportHeaderRow filtersInSheet={filtersInSheet} /> : <ContosoHeaderRow sellOut={sellOut} filtersInSheet={filtersInSheet} today={route.section === "stock"} year={route.section === "plan"} fixed={route.section !== "models" ? undefined : route.tab === "groups" ? { title: w.modelsPage.groupsLabel, note: w.modelsPage.groupsNote } : { title: w.modelsPage.portfolioLabel, note: w.modelsPage.portfolioNote }} />
                        ) : (
                            <div className="flex items-center gap-2 border-t border-border px-4 py-3 text-200 leading-200 sm:px-6 lg:px-10">
                                <CalendarDays className="icon-size-200 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <p className="truncate text-muted-foreground">
                                    <span className="font-bold text-foreground">{w.yearToDate}</span>
                                    {" · "}
                                    {formatDate(firstDay, culture)} – {formatDate(today, culture, true)}
                                </p>
                            </div>
                        )}
                    </header>

                    <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col px-4 pt-6 pb-6 sm:px-6 lg:px-10 lg:pt-8">
                        {route.section === "home" ? <HomePage /> : route.section === "investment" ? (route.tab === "promotions" ? <PromotionsPage /> : <InvestmentPage />) : route.section === "plan" ? <PlanPage /> : route.section === "models" ? (route.tab === "groups" ? <GroupsPage /> : <PortfolioPage />) : route.section === "import" ? (route.tab === "suppliers" ? <SuppliersPage /> : route.tab === "ours" ? <OursPage /> : <MarketPage />) : route.section === "stock" ? (route.tab === "orders" ? <OrdersPage /> : route.tab === "expiry" ? <ExpiryPage /> : <StockPage />) : route.section === "distributors" ? (route.tab === "responsible" ? <ResponsiblePage /> : route.tab === "reach" ? <ReachPage /> : <DistributorsPage />) : route.tab === "items" ? <ContosoItemsPage /> : route.tab === "partners" ? <ContosoPartnersPage /> : route.tab === "profit" ? <ContosoProfitPage /> : <ContosoSalesPage />}
                    </main>
                </div>
                {filtersInSheet && route.section !== "home" && (
                    <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)}>
                        {route.section === "import" ? <ImportFilters inSheet /> : <ContosoFilters sellOut={sellOut} withPeriod={route.section === "contoso" || route.section === "distributors" || route.section === "investment"} />}
                    </FilterSheet>
                )}
                <ChatPanel open={chatOpen} onClose={closeChat} wide={wideWindow && chatWide} onWideChange={wideWindow ? setChatWide : undefined} />
            </div>
        </div>
    );
}

function App() {
    return (
        <PrivilegeGate>
            <ContosoProvider>
                <ImportProvider>
                    <Shell />
                </ImportProvider>
            </ContosoProvider>
        </PrivilegeGate>
    );
}

export default App;
