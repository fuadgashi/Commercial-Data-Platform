/**
 * Number display in the viewer's language. Formatting only: every value comes from a measure.
 */
function locale(culture: string): string {
    return culture.toLowerCase().startsWith("en") ? "en-GB" : culture;
}

/**
 * A number format of the viewer's language that groups every thousand, so 8250 reads 8 250:
 * some languages group only from five digits on by default.
 */
function numberFormat(culture: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    return new Intl.NumberFormat(locale(culture), { useGrouping: "always", ...options } as Intl.NumberFormatOptions);
}

export function formatEuro(value: number | null, culture: string, compact = false): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, {
        style: "currency",
        currency: "EUR",
        notation: compact ? "compact" : "standard",
        maximumFractionDigits: compact ? 1 : 0,
    }).format(value);
}

/** A unit price in euro with the cents, as the model formats `Net Price ex VAT`. */
/**
 * A figure written with a format string of the model, such as `#,0`, `0.0%`, `+#,0;-#,0;#,0` or
 * `#,0 "€"`, in the number style of the app: thousands grouped, the decimals the string asks for,
 * the sign and the text around the number. A string without a digit placeholder, such as a date
 * format, leaves the value as it is. The chat sends Claude its figures written this way.
 */
export function formatModelValue(value: unknown, format: string, culture: string): unknown {
    if (typeof value !== "number" || !Number.isFinite(value) || format === "") return value;
    const sections = format.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    const section = value < 0 && sections.length > 1 ? sections[1] : value === 0 && sections.length > 2 ? sections[2] : sections[0];
    const unsigned = sections.length > 1 && value < 0 ? -value : value;
    const first = section.search(/[#0]/);
    if (first < 0) return value;
    const core = section.slice(first).match(/^[#0,.]*/)?.[0] ?? "";
    const text = (part: string) => part.replace(/\\(.)/g, "$1").replace(/"([^"]*)"/g, "$1");
    const percent = section.includes("%");
    const prefix = text(section.slice(0, first));
    const suffix = text(section.slice(first + core.length)).replace("%", "");
    const decimals = core.includes(".") ? core.split(".")[1] : "";
    const written = numberFormat(culture, {
        style: percent ? "percent" : "decimal",
        useGrouping: core.includes(",") ? "always" : false,
        minimumFractionDigits: (decimals.match(/0/g) ?? []).length,
        maximumFractionDigits: decimals.length,
    } as Intl.NumberFormatOptions).format(unsigned);
    return `${prefix}${written}${suffix}`;
}

export function formatPrice(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export function formatChange(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    const text = numberFormat(culture, {
        style: "percent",
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
    }).format(Math.abs(value));
    return `${value >= 0 ? "▲" : "▼"} ${text}`;
}

export function formatPercent(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, { style: "percent", maximumFractionDigits: 0 }).format(value);
}

export function formatWhole(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, { maximumFractionDigits: 0 }).format(value);
}

/** A number with one decimal, such as "12.5", for an average count. */
export function formatOneDecimal(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

/** A share with one decimal, such as "50.0 %", for a margin. */
export function formatShare(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    return numberFormat(culture, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

/**
 * The share of the plan of the whole month that is due by today: the plan to date over the plan of
 * the month. Gold weights the working days, so the share is not the share of the working days passed.
 */
export function planShare(planToDate: number | null, planMonth: number | null): number | null {
    return planToDate === null || !planMonth ? null : planToDate / planMonth;
}

/** A share of a whole as a width, kept between 0 and 100 percent. */
export function widthOf(part: number | null, whole: number | null): string {
    if (part === null || whole === null || whole <= 0) return "0%";
    return `${Math.min(100, Math.max(0, (part / whole) * 100))}%`;
}

/**
 * The model's refresh moment: a date-time the model already holds in local time. Arrow hands it
 * over without a zone, so it is read and shown as UTC to keep the clock the model wrote.
 */
export function toModelDate(value: unknown): Date | null {
    if (value instanceof Date) return value;
    if (typeof value === "number" || typeof value === "bigint") return new Date(Number(value));
    if (typeof value === "string") return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
    return null;
}

/** Formats a date with the month name capitalised, so "6 dec" becomes "6 Dec". */
function withCapitalMonth(format: Intl.DateTimeFormat, value: Date): string {
    return format
        .formatToParts(value)
        .map((part) => (part.type === "month" ? part.value.charAt(0).toUpperCase() + part.value.slice(1) : part.value))
        .join("");
}

/** The refresh moment on the 24-hour clock, such as "6 Dec 2026, 01:00". */
export function formatDateTime(value: Date | null, culture: string): string {
    if (!value || Number.isNaN(value.getTime())) return "–";
    return withCapitalMonth(
        new Intl.DateTimeFormat(locale(culture), {
            day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
        }),
        value,
    );
}

/** A date in the viewer's language, such as "6 Dec" or "6 Dec 2026". */
export function formatDate(value: Date | null, culture: string, withYear = false): string {
    if (!value || Number.isNaN(value.getTime())) return "–";
    return withCapitalMonth(new Intl.DateTimeFormat(locale(culture), { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) }), value);
}

/**
 * An amount short enough for a narrow column, with its unit: "1.25 M €" from a million, "250.5 K €"
 * from a thousand, else whole euro. The full amount goes in the hover of the cell.
 */
export function formatShortEuro(value: number | null, culture: string): string {
    if (value === null || Number.isNaN(value)) return "–";
    const size = Math.abs(value);
    const number = (v: number, digits: number) =>
        numberFormat(culture, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
    if (size >= 1_000_000) return `${number(value / 1_000_000, 2)} M €`;
    if (size >= 1_000) return `${number(value / 1_000, 1)} K €`;
    return `${number(value, 0)} €`;
}

/** The short name of a month in the viewer's language, capitalised, such as "Dec". */
export function formatMonth(value: Date, culture: string): string {
    const name = new Intl.DateTimeFormat(locale(culture), { month: "short" }).format(value);
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The shortest name of a month in the viewer's language, capitalised, such as "Dh" or "D", for a chart on a phone. */
export function formatMonthLetter(value: Date, culture: string): string {
    const name = new Intl.DateTimeFormat(locale(culture), { month: "narrow" }).format(value);
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The names of products without the pack size at the end, such as "EXAMPLE 500ml" for "EXAMPLE 500ml / 6 pcs"; names that would then be the same stay whole. */
export function shortItemNames(names: readonly string[]): string[] {
    const short = names.map((name) => name.replace(/\s+\/\s+[^/]*$/, ""));
    return names.map((name, i) => (short.filter((s) => s === short[i]).length > 1 ? name : short[i]));
}

/** A product's name and its variant, which starts at the first word that begins with a digit: "SAMPLE Plus" and "500ml+250ml"; no variant when no word does. */
export function splitItemName(name: string): { name: string; variant: string } {
    const match = /^(.*?\S)\s+(\d.*)$/.exec(name);
    return match ? { name: match[1], variant: match[2] } : { name, variant: "" };
}

/** A month with its year in the viewer's language, capitalised, such as "December 2026". */
export function formatMonthYear(value: Date, culture: string): string {
    const name = new Intl.DateTimeFormat(locale(culture), { month: "long", year: "numeric" }).format(value);
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The short name of a weekday in the viewer's language, capitalised, such as "Tue". */
export function formatWeekday(value: Date, culture: string): string {
    const name = new Intl.DateTimeFormat(locale(culture), { weekday: "short" }).format(value);
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The word of the description of each figure of Other figures: how the figure is calculated. */
export const FIGURE_DESCRIPTION = {
    gross_profit: "descGrossProfit", products: "descProducts", payments: "descPayments", invoices: "descInvoices", returns: "descReturns", per_invoice: "descPerInvoice",
} as const satisfies Record<string, keyof ReturnType<typeof words>>;

/** The app's own words by language, for the phrases the model holds no label for. A language is added as one more entry. */
const WORDS = {
    en: {
        briefing: "Today's briefing", home: "Home", menu: "Menu", close: "Close", collapseMenu: "Close the menu", expandMenu: "Open the menu",
        lightMode: "Light mode", darkMode: "Dark mode", freshness: "Model freshness", dataAsOf: "Data as of", signOut: "Sign out",
        yearToDate: "Year to date", loadFailed: "The data did not load. Try again in a moment.",
        planToDate: "Plan to date", projected: "Projected year-end", customers: "Customers buying",
        sellThroughNote: "of the sell-in sold on to retailers",
        across: "Across the business",
        plan: "Plan", neededPerDay: "needed per working day", pace: "pace", workingDaysLeft: "working days left",
        stock: "Stock", daysOfCover: "days of cover", distributors: "distributors",
        paymentsReceived: "Payments received",
        itemsLow: (n: number, count: string) => (n === 0 ? "no item running low" : n === 1 ? "1 item running low" : `${count} items running low`),
        newCustomers: "New customers", newThisYear: "new customers this year",
        sellOut: "Sell-out",
        days: "days",
        responsiblePage: {
            tab: "Responsible", team: "Team", teams: { agent: "Sales representatives", fieldrep: "Field representatives" },
            person: { agent: "Sales rep", fieldrep: "Field rep" }, allTeam: { agent: "All sales representatives", fieldrep: "All field representatives" },
            sales: { agent: "Sales by sales representative", fieldrep: "Sales by field representative" },
            pick: { agent: "Choose one to see the weeks and the places of the route", fieldrep: "Choose one to see the weeks and the places" },
            tipSales: { agent: "What the distributors sold to the retailers in the places of the routes, every product, at Contoso's price without VAT.", fieldrep: "What the distributors sold of the products of the field representatives, in their places, at Contoso's price without VAT." },
            tipPlan: { agent: "The plan of the places of the routes up to today.", fieldrep: "The plan of the products and the places of the field representatives up to today." },
            noPlace: "No place in the file",
            map: "Where the sales go", routes: "Route", against: "Against", againstPlan: "Against the plan", below: "Below", above: "Above", noCompare: "Nothing to compare",
            mapNote: { routes: "The colour is the route; the stronger the colour, the larger the sales", plan: "The sales against the plan to date", prior: "The sales against the same days last year" },
            mapAlt: "Map of the country with the sales by place; the table of the places holds the same figures", mapHint: "Point at a place to see its sales, or tap it for its products and retailers.", noPerson: "no one is responsible here", mapCredit: "An invented map: the areas and the places are examples.",
            places: "Sales by place", place: "Place", searchPlace: "Search a place", placesNote: { routes: "The largest sales first", plan: "Furthest behind the plan first", prior: "The largest fall first" },
            ofTeam: { agent: "every product", fieldrep: "products of the field reps" }, sameDays: "same days", bought: "that bought",
            tipWonLost: "The retailers that bought; under them in green the ones that bought now and not in the same days last year, in red the ones that bought then and not now.",
            show: "Show", coverage: "Coverage", salesView: "Sales", coverageNote: "Top this year, below the same days last year",
            products: "Products", outOf: "of",
            barWon: "won", barLost: "lost",
            tipRetailers: "The retailers that bought in the place; below the same days last year and the change.",
            tipBar: "The bar: in green the retailers won, that bought now and not in the same days last year; in red the ones lost, that bought then and not now. Every place on one scale.",
            coverageShare: "Coverage", tipCoverage: "Coverage: of all the retailers known in the place, the share that bought in the period. Below: the retailers that bought, of every retailer that ever bought there in the data. A retailer that never bought from a distributor is not known.",
            tipProductsSold: "The products sold in the place; below the same days last year and the change.",
            groups: "By product group", group: "Group", allGroups: "All product groups",
            groupsNote: "A tap on a group or on one of its products shows the page for it alone; a second tap shows everything again.",
            allProducts: "Every product of the group",
            tipProducts: "The products the retailer bought in the period.",
            reachTitle: "Reach of the products", reach: "Reach", reachNote: "How many of the retailers that buy here bought each product; the widest first.",
            productReachNote: "How many of the products sold here each retailer bought; the widest first.",
            tipProductShare: "The products the retailer bought, of every product that a retailer of the place bought in the period.",
        },
        reachPage: {
            tab: "Reach", retailersPart: "Retailers", productsPart: "Products",
            retailers: "Retailers", newLost: "New / lost", productsPerRetailer: "Products per retailer", salesPerRetailer: "Sales per retailer",
            products: "Products", retailersPerProduct: "Retailers per product", ofRetailers: "of the retailers",
            tipRetailers: "How many different retailers bought, where the file names the retailer; the change against the same days last year.",
            tipNew: "The retailers that bought in the period and not in the same days last year; under them the ones that bought then and not now.",
            tipProductsPerRetailer: "How many different products a retailer bought on average.",
            tipSalesPerRetailer: "What a retailer bought on average, at Contoso's price without VAT.",
            tipProducts: "How many different products the retailers bought.",
            tipRetailersPerProduct: "How many retailers a product reached on average, and their share of every retailer that bought.",
            frequency: "How the retailers buy", frequencyHint: "The months count within the period picked; pick several months to see how regularly the retailers buy.",
            basket: "Products per retailer",
            concentration: "Concentration", concentrationNote: "How much of the sales stays with few",
            top10Retailers: "The largest 10% of the retailers", top20Retailers: "The largest 20% of the retailers", eightyLine: (share: string, n: string) => `${share} of the retailers (${n}) make 80% of the sales`,
            top3Products: "The 3 best-selling products", top10Products: "The 10 best-selling products",
            growth: "How the growth spreads", growthNote: "The retailers by the change of their sales against last year",
            months: "Retailers buying month by month", toDate: "to date", monthsNote: "This year and last year, whatever the period",
            reachBands: "Products by reach", reachBandsNote: "The products by the share of the retailers that buy them",
            more: "Could reach more retailers", moreNote: "Bought by fewer than half the retailers, but they sell well where they are",
            newProducts: "New products", newProductsNote: "No sales last year; the retailers reached this year",
            stopped: "Retailers that stopped", stoppedNote: "The products that retailers bought last year and not this year",
            reach: "Reach", retailerShare: "% of retailers", perRetailer: "€ per retailer", stoppedCount: "stopped", noRows: "Nothing in this period",
            moved: "Retailers won and lost", won: "Won", lost: "Lost", bought: "Bought", stoppedView: "Stopped",
            searchRetailer: "Search a retailer", searchProduct: "Search a product", metric: { 1: "Months", 2: "Change", 3: "Products" },
            sales: "Sales", salesNoteProducts: "Every product with sales, a plan or sales last year", salesNoteRetailers: "Every retailer named in the files, with sales this year or last year",
            distribution: "Dist.", tipDistribution: "How many retailers bought the product.",
            coverageOf: (n: string) => `Coverage of ${n}`, tipCoverage: "The retailers that bought the product this year, out of every retailer that ever bought in the files.",
            tipProductsBought: "How many products the retailer bought.", tipProductsCoverage: "The products the retailer bought this year, out of every product ever sold in the files.",
            falling: (n: string, euro: string) => `${n} falling ${euro}`, rising: (n: string, euro: string) => `${n} rising ${euro}`, shareOfSales: "share of the sales",
            moreTab: "Could reach more", newTab: "New", stoppedTab: "Stopped", monthsBought: "Months with a purchase", productsBought: "Products bought",
            basketStory: (n: string, total: string, band: string) => `${n} of ${total} retailers bought ${band.toLowerCase()}`,
            eightyStory: (n: string) => `${n} retailers make 80% of the sales`,
            reachStory: (n: string, total: string, band: string) => `${n} of ${total} products sell ${band.toLowerCase()}`,
        },
        distributorsPage: {
            allDistributors: "All distributors", searchItem: "Search a product", searchRetailerName: "Search by the name of the retailer", noRetailerName: "No name in the list of retailers", salesUpTo: "Has sales up to",
            title: "Distributors", note: "Sales, stock and files", tab: "Overview", distributor: "Distributor", pickRow: "Choose a distributor to see its weeks and its growth", weeks: "Sales by week", ofSales: "of the sales", tipShare: "The share of this distributor in the sales of all distributors in the period.",
            sales: "Sales of the distributors", noSales: "No sales in this period",
            productsSoldHead: "Products sold", retailers: "Retailers",
            tipSales: "What the distributors sold to the retailers, at Contoso's price without VAT.", tipPlan: "The plan of the distributors up to today.",
            filesEnd: (date: string) => `The files reach ${date}; the days after it are not reported yet.`,
            monthlyFile: (names: string) => `${names} reports once a month, so its month counts in the first week.`, tipRetailers: "How many different retailers bought, where the file names the retailer.", productsWord: "products",
            stock: "Stock of the distributors", stockNote: "Today, whatever the period", quantity: "Quantity", units: "units", inStock: "in stock", lasts: "Cover", days: "Days", daysWord: "days",
            counted: "Counted", noCount: "Sends no stock", noStock: "No stock to show", stockItems: "Products in stock",
            tipStock: "How many units the distributors hold today.", tipStockItems: "How many different products the distributors hold.", tipCover: "How many days the stock lasts at the pace of the last 90 days of sales.",
            howStock: "The last count + what Contoso sold them since − what they sold the retailers. Cover: how many days the stock lasts at the sales of the last 90 days.",
            growth: "Where the growth comes from",
            cause: {
                units: { name: "Quantity at existing retailers", tip: "The retailers bought more or less of the products they also bought last year." },
                added: { name: "Products added at existing retailers", tip: "Retailers that already bought took products they did not buy last year." },
                new_products: { name: "New products", tip: "Products with no sales last year." },
                new_retailers: { name: "New retailers", tip: "Retailers that did not buy last year." },
                stopped: { name: "Stopped at the retailers", tip: "Retailers that no longer buy, and products a retailer no longer buys." },
                no_retailer: { name: "Sales without a retailer name", tip: "The change of the sales whose rows in the file name no retailer." },
                price: { name: "Price per unit", tip: "The price per unit is higher or lower than last year for the same retailer and product." },
            },
            shared: "Shared retailers", sharedNote: "By the number of distributors they buy from this year", namedRetailers: "retailers", sharedLeft: "Sales without a retailer name are not counted.",
            from: { one: "From one distributor", two: "From two distributors", three: "From three or more" }, fromShort: { one: "One", two: "Two", three: "Three or more" },
            files: "Quality of the files", filesNote: "Complete: it has sales from the last 14 days and at least 95% of the sales name the retailer. Not complete: at least one of the two is missing.",
            complete: "Complete", incomplete: "Not complete", daysAgo: (n: string) => `${n} days ago`, daily: "Sales day by day", monthly: "One amount for the whole month", named: "Sales that name the retailer",
        },
        stockPage: {
            title: "Stock", note: "Where it is and how long it lasts", tab: "Overview", today: "Today", todayNote: "Today, whatever the period",
            total: "Total stock", central: "Central store", distributors: "At the distributors", production: "Production store",
            units: "units", daysWord: "days", perDay: "sold per day", outsideTotal: "not in the total", counted: "Counted", noCountYet: "No count",
            tipTotal: "The central store and the distributors today, and how many days it lasts at the distributors' sales to the retailers over the last 90 days.",
            tipCentral: "Units in the central store today, from Business Central, and their value at the list price without VAT; the days they last at the sales of all distributors.",
            tipDistributors: "Each distributor's latest count + what Contoso sold it since − what it sold to the retailers since; the days it lasts at the distributors' sales.",
            tipProduction: "Units in the finished-goods stores outside Central: produced and not yet moved to Central. They are not in the total.",
            where: "Where the stock is", whereNote: "Share of the total stock; a tap on a place shows its products", coverOf: (days: string) => `${days} days of cover`, place: "Place", share: "Share", quantity: "Quantity", days: "Days", pace: "Per day",
            noCount: "Sends no stock", countAge: (date: string, days: string) => `Counted ${date}, ${days} days ago`, countShort: (date: string, days: string) => `${date} · ${days} days ago`, noCountNote: (place: string, pace: string) => `${place} sends no stock · ${pace} sold per day`,
            tipShare: "The share of this place in the total stock of the central store and the distributors.",
            tipCover: "How many days the stock lasts: the central store at the sales of all distributors, a distributor at its own sales, over the last 90 days.",
            tipPace: "Units sold to the retailers per day over the last 90 days.",
            watch: "Watch", watchNote: "As the model marks each product, the same as the report's Stock page",
            low: "Running low", over: "Overstocked", noLow: "No product is running low", noOver: "No product is overstocked",
            tipLow: "Products that still sell and whose stock lasts the shortest; the units waiting in the production store beside them.",
            tipOver: "Products whose stock lasts the longest, or that have stock and no sales in 90 days; the largest value in the central store first.",
            noSale: "No sales in 90 days", inProduction: "in production", centralValueColumn: "Central value", seeAll: (count: string) => `See all ${count} in the table`, noPlaceItems: "No product in stock here", tableBox: "The products, scrolling", stockColumn: "Stock", tipSplit: "The total of the central store and the distributors; the bar: dark the central store, light the distributors.", valueColumn: "Value", tipValue: "The value in the central store at the list price without VAT.", valueTitle: "Where the value is", valueNote: (shown: string) => `The 10 products with the largest value in the central store · ${shown}`, valueTotal: "in the central store in all", noValue: "No product with value in the central store",
            table: "Stock by product", tableNote: "Today; a tap on a product shows its stock by place", search: "Search a product",
            show: { all: "All", noSale: "No sales" },
            item: "Product", centralColumn: "Central", distributorsColumn: "Distributors", totalColumn: "Total", productionColumn: "In production",
            tipStatus: { low: "Running low", over: "Overstocked" },
            noRows: "No product to show", byPlace: "By place", howStock: "The central store from Business Central; each distributor's latest count + what Contoso sold it since − what it sold to the retailers since. The days: the stock over the sales per day of the last 90 days.",
        },
        ordersPage: {
            tab: "Orders",
            soldTitle: "Sold to date", ytgTitle: "Orders to come", yearTitle: "Expected year", shortTitle: "Products short",
            sameDaysLastYear: "Last year", inCentral: "in Central", shortWithProduction: (count: string) => `${count} even with production`,
            tipSold: "The quantity the distributors sold to the retailers this year to date, against the same days last year.",
            tipYtg: "The quantity the distributors are expected to sell from today to 31 December, so what they will order: last year's sales in these days times this year's growth, for each product and distributor.",
            tipYear: "Sold to date + the orders to come, against the agents' plan for the year in quantity.",
            tipShort: "The products the central store does not cover to 31 December; under it, those that even the central store and the production store together do not cover.",
            sold: "Sold", forecast: "Forecast", lastYear: "Last year", plan: "Plan",
            monthsTitle: "Sales and forecast by month", monthsNote: "This year's quantity, sold and expected, with last year and the plan; move over the months for the figures", expectedLine: "Expected (sold + forecast)", ofItem: (name: string) => `Only ${name}`,
            chosen: "Product", allItems: "All products", chooseHint: "Tap a product in the list or the table to see it alone across the page",
            distributorsTitle: "Orders to come by distributor", distributorsNote: "From today to 31 December, against the same days last year", noDistributors: "No distributor with orders to come",
            shortListTitle: "Products short", shortListNote: "Stock that does not cover the orders to come to 31 December; a tap on a product chooses it for the whole page",
            chip: { central: "Short in Central", production: "Short even with production", covered: "Covered by production" },
            tipChip: {
                central: "The central store holds less than the orders to come to 31 December.",
                production: "Even the central store and the production store together are not enough.",
                covered: "Short in Central, but the production store covers it: these need moving from production to Central.",
            },
            noShort: { central: "The central store covers every product", production: "With production every product is covered", covered: "No product that only production covers" },
            item: "Product",
            demand: "Demand to 31 Dec", demandShort: "Demand", stockToday: "Our stock today", verdictTitle: "Enough?",
            soldShort: "sold", centralShort: "Central", productionShort: "production", atDistributors: (q: string) => `at the distributors ${q}`,
            verdict: { enough: "Enough", production: "With production" }, verdictMissing: (q: string) => `Short ${q}`,
            verdictNote: { enough: (q: string) => `${q} left in Central`, production: (q: string) => `take ${q} from production` },
            hoverVerdict: {
                enough: (q: string) => `The Central stock covers the demand to 31 December. On 31 December ${q} are left in Central.`,
                production: (q: string) => `Central does not cover the demand. Move ${q} from production to Central to cover it to 31 December.`,
                missing: (q: string) => `Even Central and production together are not enough: ${q} are missing to 31 December.`,
            },
            hoverBar: {
                enough: (a: string, p: string, d: string) => `Central holds ${a}, production ${p}. The black line is the demand: ${d}. The Central stock passes the line: enough.`,
                production: (a: string, p: string, d: string) => `Central holds ${a}, production ${p}. The black line is the demand: ${d}. Central is not enough, but with production it is.`,
                missing: (a: string, p: string, d: string) => `Central holds ${a}, production ${p}. The black line is the demand: ${d}. Even with production it is not enough: the red part up to the line is missing.`,
            },
            hoverDemand: (ytg: string, sold: string) => `The distributors are expected to order ${ytg} from today to 31 December. This year they have sold ${sold}.`,
            hoverDistributors: (q: string) => `The stock the distributors hold today: ${q}. They keep it, so it does not count towards covering the demand.`,
            legendCentral: "Stock in Central", legendProduction: "Stock in production", legendDemand: "Demand to 31 Dec", legendMissing: "Short",
            tipDemand: "What the distributors are expected to sell, so to order, from today to 31 December; under it, what they sold this year to date.",
            tipStock: "The bar: the stock in the central store (dark) and in production (light) today, against the line of the demand to 31 December.",
            tipVerdictHead: "Whether our stock covers the demand to 31 December: from Central, with production, or short.",
            tableTitle: "Orders by product", tableNote: "Quantity; a tap on a product chooses it for the whole page", search: "Search a product",
            noRows: "No product to show",
        },
        expiryPage: {
            tab: "Expiry", cards: "Expiry groups", units: "units",
            bands: { 1: "Expired", 2: "Up to 6 months", 3: "6–12 months", 4: "Over 12 months", 5: "No date" },
            stores: "Expiry by store", storesNote: "The quantity of each store by expiry group; a tap on a store shows only its lots",
            table: "Stock by lot", tableNote: "Today, the earliest expiry date first; a tap on a product shows all its lots", tableBox: "The lots, scrolling",
            search: "Search a product or a lot", item: "Product", lot: "Lot", lots: "Lots", store: "Store", expires: "Expires", quantity: "Quantity", value: "Value", total: "Total",
            band: "Expiry", allBands: "All expiry groups", allStores: "Both stores", noRows: "No lot to show", valueNote: "at the list price without VAT",
            how: "The lots on hand in Business Central, expired lots included. The value is the quantity at the list price without VAT. A lot without a price in Business Central shows a value of 0.",
        },
        investmentPage: {
            title: "Investment", note: "Discounts and promotions", tab: "Overview", promotionsTab: "Promotions",
            openPromotions: "A tap shows how they are counted and each distributor",
            changeShort: "Change", colDate: "Date", colDocument: "Document", colAmount: "Amount", linesCount: (n: string) => `${n} credit notes`,
            openPromotionsLink: "Open Promotions", mix: "Mix", tipMix: "The investment on the invoices, dark, and by credit note, light", creditPart: (share: string) => `${share} by credit note`,
            noMonthData: "No promotion figures for this month yet", colPeriod: "Days", colSteps: "From quantity → discount",
            stepsCount: (products: string, promotions: string) => `${products} products · ${promotions} promotions`,
            figuresTitle: "Investment in sales", total: "Total investment", invoice: "On invoices", credit: "By credit note", share: "Share of sales", listLine: "Sales at list price",
            tipTotal: "All that Contoso gives its partners to sell: the discount on invoices and the commercial credit notes, without VAT.",
            tipInvoice: "The list value of the invoices less what was invoiced: the discount on the line and on the invoice, and the free goods.",
            tipCredit: "The commercial credit notes of the period; the credits for expired products are left out.",
            tipShare: "The investment as a part of the sales at list price, without VAT. A rise means more is given for each euro sold.",
            howTotal: "The discount on invoices, the list value less what was invoiced, plus the commercial credit notes given later, all without VAT. The share sets the investment against the sales at list price. The investment is a cost, so a rise shows in red.",
            howItem: "With a filter on the products only the discount on invoices counts: a credit note carries no product.",
            monthsTitle: "Investment by month", monthsNote: "This year whatever the period; move over the months for the figures",
            legendInvoice: "On invoices", legendCredit: "By credit note", legendLast: "Last year", legendShare: "Share of sales",
            kindsTitle: "Credit notes by kind", kindsNote: "A tap on a kind lists its credit notes", allLines: "See every credit note",
            noKinds: "No credit note in this period", kindsItem: "A credit note carries no product, so the kinds show for every product.", ofCredit: "of the credit notes",
            linesTitle: "Credit notes", search: "Search a partner, a document or a word", more: (n: string) => `The ${n} largest credit notes`, noLines: "No credit note to show", document: "Document",
            partnersTitle: "Who receives the investment", partnersNote: "A tap on a partner shows the whole page for that partner alone",
            partner: "Partner", sales: "Sales at list price", salesShort: "Sales", totalShort: "Investment", shareShort: "Share",
            rows: { all: "All", rising: "Share rising" },
            tipSales: "The sales at list price, without VAT: what the investment is set against.",
            tipTotalColumn: "The discount on invoices and by credit note, with the same days last year and the change.",
            tipShareColumn: "The investment as a part of the partner's sales at list price, with the change against the same days last year.",
            promotionsTitle: "Promotions: calculated and paid", calculated: "Calculated", paid: "Paid", gap: "Difference", promotedSales: "Promoted sell-out",
            paidMore: "Paid more than the promotions give", paidLess: "Paid less than the promotions give", paidSame: "Paid as the promotions give", noPromotions: "No promotion in this period",
            tipCalculated: "The discount that the steps of the promotions give on what the retailers bought from the distributors.",
            tipPaid: "The credit notes of the kind Commercial activities, in the month they pay for.",
            tipGap: "Paid less calculated: above zero more was paid than the promotions give.",
            howPromotions: "Calculated: for each retailer, product and day, the packs bought from every distributor give the step reached in the promotion of that day, and the discount is the value of that sell-out at Contoso's price times the discount of the step. Paid: the credit notes of the kind Commercial activities, counted in the month they pay for, in the months a promotion covers.",
            promotionsItem: "A credit note carries no product, so with a filter on the products only the calculated discount shows.",
            promotionsRole: "You see the credit notes of your customer types only, while the calculated discount covers the whole sell-out.",
            rate: "Rate", ofDiscount: "Share", ofPromotionDays: "of the sell-out of the promotion days",
            tipPromotedSales: "The retailers' purchases from the distributors of a promoted product on a day its promotion runs, at Contoso's price to the distributor.",
            tipRate: "The calculated discount over the promoted sell-out.", tipShareOfDiscount: "The retailer's part of the calculated discount of the period.",
            promotionMonthsTitle: "Calculated and paid by month", promotionMonthsNote: "This year to today; move over the months for the figures",
            distributorsTitle: "By distributor", distributorsNote: "A credit note pays the distributor, so the two meet here; the largest difference first",
            rowsTitle: "Where the promotions go", rowsNote: "The calculated discount by retailer or by product, the largest first",
            retailers: "Retailers", products: "Products", retailer: "Retailer", product: "Product", searchRetailer: "Search a retailer", searchProduct: "Search a product", promotedSalesShort: "Sell-out",
            paidNoRow: "The paid discount goes to the distributor, so it has no row by retailer or by product.",
            steps: "Promotions in the period", stepsNote: "Each product with its days and its steps: from the quantity a retailer buys to the discount it earns", step: "From quantity", noSteps: "No promotion runs in the period",
        },
        chat: {
            title: "Assistant", note: "Questions on the data", question: "Question",
            empty: "Ask about sales, stock, the plan, receivables or the market.",
            aiNotice: "Answers by AI",
            placeholder: "Ask about the data, such as: how did sales go this month?", send: "Send", newChat: "New conversation",
            close: "Close the assistant", wide: "Full width", side: "Side panel",
            thinking: "Thinking…", lookingUp: "Looking up", lookingUpData: "Looking up the data…",
            refused: "The assistant declined this question. Try asking it another way.",
            cut: "The answer was cut off. Ask a narrower question.",
            tooManySteps: "This question needed too many lookups. Ask a narrower question.",
            error: "The assistant could not answer:", tryAgain: "Try again",
        },
        planPage: {
            title: "Plan", note: "Will the year reach it", tab: "Overview",
            yearLabel: "Year", yearNote: "the whole year, whatever the period",
            dataSet: "Sales", own: "Our sales", sellOut: "Sell-out",
            tipOwn: "Contoso's sales to its customers, from Business Central, against the distributors' plan; a customer that is not a distributor counts its own sales as its plan.",
            tipSellOut: "The distributors' sales to the retailers against the plan of the sales agents.",
            yearTitle: "The year against the plan", actual: "Sales this year", ofPlanToDate: "of the plan to date", aheadOfPlan: "ahead of the plan to date", behindPlan: "behind the plan to date",
            planYear: "Plan of the year", planToDate: "Plan to date", projected: "Expected year-end", ofYearPlan: "of the plan of the year", lastYear: "Last year, same days", againstLastYear: "against last year",
            tipActual: "The sales of this year up to today.", tipPlanToDate: "The plan of the working days up to today.",
            tipProjected: "The sales so far plus the working days left at the pace so far per working day.", tipPlanYear: "The plan of every working day of the year.",
            tipPrior: "The sales of last year up to the same day.",
            legendSales: "Sales", legendPlanToDate: "Plan to date", legendProjected: "Expected year-end", legendPlanYear: "Plan of the year",
            paceTitle: "What it takes", remaining: "Left to reach the plan", reached: "The plan of the year is reached", daysLeft: "working days left",
            need: "Needed per working day", pace: "Pace so far", tipNeed: "What is left of the plan of the year over the working days left.", tipPace: "The sales so far over the working days passed.",
            productsUnder: (under: string, all: string) => `${under} of ${all} products with a plan are below their plan to date`, showBelow: "Show them below",
            markNote: "The line on each bar marks the plan to date", vsPlan: "vs plan", monthDone: "Whole month", monthToDate: "Up to today", collapse: "Show the whole plan", expand: "Show its months above",
            monthsTitle: "Sales and plan by month", monthsNote: "This year; a month to come holds the plan alone; move over the months for the figures",
            monthPlan: "Plan of the month", ofPlan: "of the plan to date", toCome: "to come",
            gapsTitle: "Where the plan falls short", gapsNote: "Against the plan to date, the largest shortfall first; a tap on a row shows its months",
            kinds: { distributor: "Distributors", family: "Families", item: "Products" },
            column: { distributor: "Distributor", family: "Product family", item: "Product" },
            rows: { all: "All", below: "Below plan", above: "Above plan" },
            otherCustomers: "Other customers", search: "Search",
            colSales: "Sales", colPlan: "Plan to date", colGap: "Difference", colIndex: "Of plan", colRemaining: "Left of the year", colGrowth: "vs last year",
            tipColSales: "The sales of this year up to today.", tipColGap: "The sales less the plan to date.", tipColIndex: "The change of the sales against the plan to date.",
            tipColRemaining: "The plan of the year less the sales so far; zero once reached.", tipColGrowth: "The change against the same days last year.",
            panelMonths: "By month", month: "Month",
        },
        importPage: {
            title: "Import", note: "The market by the customs records", overviewTab: "Market", suppliersTab: "Importers", oursTab: "Our markets",
            customsYear: "Customs year", against: "against", againstYearBefore: "against the year before",
            filter: { segment: "Segment", classGroup: "Class group", form: "Form", country: "Country of origin", importer: "Importer" },
            figuresTitle: "The market", value: "Import value", quantity: "Quantity imported", price: "Value per unit", importers: "Importers", manufacturers: (n: string) => `${n} manufacturers`,
            tipValue: "The value of the customs import records, as the files state it.", tipQuantity: "The units imported, from the customs records.",
            tipPrice: "The import value over the units imported.", tipImporters: "The companies that imported in the year.",
            bridgeTitle: "What moved the import value", bridgeNote: "From the year before to the latest year, in four parts that add up to the change",
            bridge: { packs: "Change in quantity", price: "Value per unit", new: "New products", dropped: "Dropped products" },
            bridgeTip: {
                packs: "The change in units of the products imported in both years, at the year before's value per unit.",
                price: "The rest of the change of the products imported in both years.",
                new: "The value of the products imported in the latest year only.",
                dropped: "Minus the value of the products imported in the year before only.",
            },
            splitTitle: "Where the market is", splitNote: "The import value of the latest year, the light band the year before; a tap on a row opens its details",
            split: { segment: "Segment", classGroup: "Class group", form: "Form", country: "Country" },
            gone: (names: string) => `Nothing imported in the latest year: ${names}`,
            units: "units", onlyIn: (year: string) => `only in ${year}`,
            colSegment: "Segment", colValue: "Value", colChange: "Change", colIndex: "Growth", colPrice: "Per unit", colLeader: "Leading importer",
            productsTitle: "Products that moved the market", productsNote: "The ten products whose import value changed most, the rises and the falls apart", rises: "Rises", falls: "Falls",
            concentrationTitle: "How concentrated the market is", top10Importers: "Ten largest importers", top10Manufacturers: "Ten largest manufacturers", ofValue: "of the import value", importersCount: (n: string) => `${n} importers`,
            tipTop10: "The share of the ten largest in the import value; a rise is a more concentrated market.",
            suppliersTitle: "Who imports and who makes it", suppliersNote: "Each with what happened to it against the year before, the largest first",
            kinds: { importer: "Importers", manufacturer: "Manufacturers" }, column: { importer: "Importer", manufacturer: "Manufacturer" },
            status: { all: "All", 1: "New", 2: "Growing", 3: "Declining", 4: "Stopped" },
            tipStatus: "New: imported in the latest year and not the year before. Growing or declining: both years, by the value. Stopped: the year before and not the latest.",
            colStatus: "Status", colShare: "Share", colQuantity: "Quantity", search: "Search",
            oursTitle: "Contoso in its markets", share: "Share in the customs year", shareExpected: "Share expected this year", sellOut: "Contoso's sell-out", imports: "Imported into its markets", marketImporters: "Importers in its markets",
            tipShare: "Contoso's sell-out in units over itself and the units imported into its markets; units of different sizes count alike, so the share is approximate.",
            tipShareExpected: "The sell-out expected for this whole year, so far and the forecast to December, against the same imports.",
            tipSellOut: "The distributors' sell-out of Contoso's items in the customs year, in units.", tipImports: "The units imported into the markets of Contoso's families.",
            expected: "expected this year", expectedShort: "expected", narrowNote: "Form, country and importer narrow the imports only: with any of them the share sets Contoso's whole sell-out against those imports.",
            marketsTitle: "Market by market", marketsNote: "Each market of Contoso's families, the largest first; a tap opens who supplies it",
            colMarket: "Market", colImports: "Imported", colImporters: "Importers", colSellOut: "Sell-out",
            inside: { manufacturer: "Manufacturers", product: "Products" }, perUnit: "per unit", noRows: "Nothing imported",
        },
        modelsPage: {
            title: "Models", note: "Portfolio and groups", portfolioTab: "Portfolio", groupsTab: "Groups",
            portfolioLabel: "This year to date", portfolioNote: "against the same days last year, whatever the period",
            groupsLabel: "Last twelve months", groupsNote: "the sell-out, whatever the period",
            quadrantsTitle: "The portfolio", quadrantsNote: "Each product against the average product of its product family and against its own sales last year; a tap picks a quadrant and zooms the matrix on it",
            quadrantTip: {
                1: "Large and shrinking: sales at or above the average product of its family, and below last year.",
                2: "Large and growing: sales at or above the average product of its family, and at or above last year.",
                3: "Small and growing: sales below the average product of its family, and at or above last year.",
                4: "Small and shrinking: sales below the average product of its family, and below last year.",
            },
            products: (n: string) => `${n} products`, ofSales: "of the sales on the matrix", all: "All",
            matrixTitle: "The matrix", matrixNote: "The share against the average product of its family on a log scale, the growth against last year; the bubble is the sales",
            axisShare: "Relative share", axisGrowth: "Growth", average: "average", noGrowth: "no change",
            tableTitle: "Products on the matrix", tableNote: "A product with too little sales this year is not on the matrix",
            colProduct: "Product", colFamily: "Product family", colQuadrant: "Quadrant", colSales: "Sales", colPrior: "Last year", colGrowth: "Growth", colShare: "Rel. share",
            tipShare: "The product's sales over the average product of its product family; 1× is the average, the bar runs right above it and left below it on a log scale.",
            timesAverage: (x: string) => `${x} the sales of the average product of its family`,
            tipGrowth: "Against the same days last year; a product new this year reads +100%, one that stopped selling -100%.",
            kinds: { item: "Products", retailer: "Retailers" },
            groupsTitle: "The four groups",
            kindNote: { item: "By the value sold and the retailers reached; D is the strongest", retailer: "By the value bought and the products bought; A is the strongest" },
            group: "Group", members: { item: (n: string) => `${n} products`, retailer: (n: string) => `${n} retailers` },
            ofSellOut: "of the sell-out", presence: { item: "Retailers reached", retailer: "Products bought" }, ofAll: "of all",
            tipMethod: "The groups come from k-means on the last twelve months of the sell-out, recomputed at each refresh: a core product is bought by nearly every retailer, a core retailer buys nearly every product.",
            weeksTitle: "Sell-out by week", weeksNote: "The last twelve months, one line for each group; move over the weeks for the figures",
            scale: "Scale", scaleOne: "One scale", scaleEach: "Each group",
            scatterTitle: "Value against presence",
            scatterNote: { item: "Each product: the value sold on a log scale against the retailers reached", retailer: "Each retailer: the value bought on a log scale against the products bought" },
            membersTitle: { item: "The products", retailer: "The retailers" }, colName: { item: "Product", retailer: "Retailer" },
            colValue: "Value", colPresence: { item: "Retailers", retailer: "Products" }, week: "Week of",
            colGrowthYear: "Growth this year", tipGrowthYear: "This year to date against the same days last year, whatever the twelve months; one new this year reads +100%.",
            colLastSale: "Last sale", tipLastSale: "The day of the last sell-out, with the days since; the head sorts by the days, the longest first.",
            daysAgo: (n: number, days: string) => (n === 0 ? "today" : n === 1 ? "1 day ago" : `${days} days ago`),
            tipSalesShare: "The part of the sell-out of the twelve months.",
            tipPresenceShare: { item: "The part of the retailers that bought in the twelve months.", retailer: "The part of the products bought in the twelve months." },
        },
        contoso: "Contoso", contosoNote: "Key figures", sectionPages: "Section pages",
        tabSales: "Sales",
        periodMonth: "Month", periodPick: "Pick dates",
        allMonths: "Whole year", thisMonthChip: "This month", pickMonths: "Tick one or more months", monthsCount: "months",
        today: "Today", yesterday: "Yesterday", thisWeek: "This week", lastWeek: "Last week", last7Days: "Last 7 days", last30Days: "Last 30 days",
        pickStart: "Tap the first day", pickEnd: "Tap the last day", previousMonth: "Previous month", nextMonth: "Next month",
        kpiSales: "Sales", kpiGrossProfit: "Gross profit", kpiPresence: "Product presence", kpiPayments: "Payments received",
        kpiInvoices: "Invoices issued", kpiReturns: "Returns value",
        wholeMonth: "whole month", wholeYear: "whole year", planWholeMonth: "Plan for the whole month", byToday: "by today",
        filters: "Filters", filterGroup: "Group", filterFamily: "Product family", filterItem: "Item",
        filterPartner: "Partner", filterAll: "All", clearFilters: "Clear filters",
        filterChosen: "chosen", filterSearch: "Search", filterNothing: "Nothing found", filterBlank: "(none)",
        paymentsNoItem: "Payments are booked by customer, not by item: the item filters leave them as they are.",
        abovePlan: "above the plan to date", belowPlan: "below the plan to date",
        moreThanLastYear: "more than last year", lessThanLastYear: "less than last year",
        lastTwelveMonths: "of the last 12 complete months", thisMonthSoFar: "this month so far",
        listByDay: "Day by day", listByMonth: "Month by month",
        openDay: "Tap a day to see the partners", openMonth: "Tap a month to see the partners",
        dayColumn: "Day", monthColumn: "Month", salesColumn: "Sales",
        hintBars: "Solid: this year's sales; inside the band of the same days last year, inside the band of the plan to date",
        hintSales: "Contoso's own sales this year: list price × quantity with VAT, before discount, net of credit memos",
        hintPlan: "The plan to date: the plan of the days of the period up to today, spread over the working days",
        hintPacks: "Contoso's own quantity sold this year, net of credit memos",
        hintPlanPacks: "The plan in quantity to date: the plan of the days of the period up to today, spread over the working days",
        sameDaysPacksHint: "The quantity of the same days of the period, one year back",
        hintMargin: "Gross profit over net sales after discount, both excl. VAT",
        hintPartners: "The customers with at least one purchase",
        noSales: "No sales", total: "Total", partnersWhoBought: "Partners that bought",
        tabItems: "Items", kpiPerInvoice: "Items per invoice", kpiPacks: "Quantity sold",
        tabPartners: "Partners", kpiBalance: "Balance owed", soldOn: "sold on to retailers", over90: "over 90 days", dso: "DSO",
        roseMost: "Rose the most", fellMost: "Fell the most", dataOnlyFrom: "has data only from", productsSold: "Products sold", inYear: "in", stockNow: "Stock today", stockNoCount: "sends no stock", stockLastCount: "Last count", hintStock: "Today's stock, worked out from the last count. Without VAT, at list price.", hintStockDays: "How many days the stock lasts at the sales to retailers of the last 90 days", whyHead: "Why the sales moved", hintWeekSellOut: "Proseware: the whole month shows in the first week.", salesFell: "Sales fell", salesRose: "Sales rose", whyQ: "Why?", fewerPacks: "Fewer packs", morePacks: "More packs", lowerPrice: "Lower price", higherPrice: "Higher price", newWord: "new", lostWord: "lost",
        hintVolume: "The part of the change from more or fewer packs, at last year's price per pack, item by item",
        hintPrice: "The part of the change from a different price per pack, on this year's packs, item by item",
        moneyHead: "Payments and balance", noPaymentsInPeriod: "No payment in the period", balanceRose: "Rose in the period", balanceFell: "Fell in the period",
        colSellIn: "Sales", colSellOut: "To retailers", colRetailers: "Retailers",
        daysSincePayment: "days since the last payment", debtByAge: "Balance by age", monthByMonth: "Month by month",
        lastPayment: "Last payment", inCredit: "In credit", noteInCredit: "customers that paid more than they owe", noteDso: "how many days of sales are still unpaid", noBalance: "No open balance",
        hintPartnerSales: "Contoso's sales to the partners. With VAT, before discount.", hintPartnerPlan: "The plan to date. With VAT.", hintPartnerSellOut: "What the distributors sold to retailers.\nWithout VAT, at Contoso's price.",
       
        hintDso: "Days sales outstanding: the balance over the sales on credit, times the days of the period",
        sales: "Sales",
        atThisPace: "at the pace of the last 12 months", thisYearSoFar: "this year so far",
        familiesAndItems: "Product Families and items", openFamily: "Tap a family for its items and partners, and an item for its partners",
        familyColumn: "Family / item", items: "items", packs: "Quantity",
        partnersOf: "Partners", allItems: "All items", share: "Share", partnersCount: "partners",
        boughtLastYearOnly: "Bought last year, not this year",
        against: "vs", againstPlanToDate: "vs the plan to date", againstYearPlan: "vs the plan of the year",
        searchItems: "Search a family or an item", itemsMeasure: "Show", sortBy: "Sort by",
        highestFirst: "highest first", lowestFirst: "lowest first",
        retailers: "Retailers", openRetailers: "The distributors' sales of the choice to each retailer", net: "net",
        itemDetails: "Item details", priceHead: "Price", netPrice: "Net price", listPrice: "List price", centralStore: "Central store", productionStore: "Production store", atDistributors: "At the distributors",
        shortByYearEnd: "short by the end of the year", stockTotal: "Total", covers: "covers", cover: "Cover", notInTotal: "not in the total",
        coverHint: "The days the stock lasts at the pace of the sales to the retailers over the last 90 days",
        netPriceNote: "The average per unit sold in the period, after the discount on the invoice, without VAT",
        listPriceNote: "The average per unit sold in the period, at the list price before the discount, without VAT",
        retailersNote: "The distributors' sales to the retailers (sell-out)",
        fileDates: "Last sale in the file", fileDatesNote: "The last sale in the file of each distributor: the sales after it are not in yet",
        kpiSellOut: "Sell-out", kpiRetailers: "Retailers buying", kpiNewRetailers: "New retailers", kpiStoppedRetailers: "Stopped buying",
        newRetailersNote: "Bought in the period, not in the same days last year", stoppedRetailersNote: "Bought in the same days last year, not in the period",
        sortAtoZ: "A to Z", sortZtoA: "Z to A", retailer: "Retailer", cluster: "Cluster", difference: "Difference",
        unlistedRetailers: "Not in the list of retailers", unlistedNote: "tax numbers without a name, and the sales without a tax number",
        monthsWithSales: "Months with sales", lastSale: "Last sale", daysAgo: "days ago",
        packsShadeNote: "Quantity per month this year; the darker the cell, the nearer the retailer's best month of this year. The same month last year on hover.",
        retailerGroup: "Retailers shown", groupAll: "All", groupNew: "New", groupStopped: "Stopped buying",
        searchRetailer: "Search a retailer", retailerView: "Table view", viewValues: "Value", viewPacks: "Quantity by month",
        projection: "Projection", salesByMonth: "Sales by month this year", otherFigures: "Other figures",
        otherMonths: "Other months of this year", value: "Value", change: "Change",
        retailersUnit: "retailers", showMore: "Show more",
        figureHow: "How it is calculated", figureParts: "The calculation for this period",
        figureAge: "Balance by age",
        figureContext: "In context", figureItemsSold: "Products sold", figureMonthsSales: "Sales by week this year", weekOfMonth: "Week", weekSoFar: "this week so far", figureItemsReturned: "Products returned", figureInvoicesIssued: "Invoices issued", figureInvoiceProducts: "Invoices and their products", searchInvoice: "Search an invoice", noInvoice: "No invoice with this number", linesColumn: "Products", openInvoice: "Show the products of the invoice", docInvoices: "Invoices", docCreditMemos: "Credit memos", dateColumn: "Date", documentColumn: "Document", customerColumn: "Customer",
        valueHint: "The value of the chosen period", sameDaysHint: "The value of the same days of the period, one year back",
        changeHint: "The change of the value against the same days last year",

        band0to30: "0–30 days", band31to60: "31–60 days", band61to90: "61–90 days", bandOver90: "Over 90 days", figureOpen: "Show how it is calculated",
        lastSaleInData: "Last sale in the data", filtersApply: "The filters of the page apply.",
        descGrossProfit: "How much is earned from sales, once the cost of the goods is taken off.",
        descProducts: "How many different products were sold in the period.",
        descPayments: "Funds received from customers in the period.",
        descBalance: "What the customers owe at the end of the period: the invoices less the payments and the credit memos, with VAT.",
        descInvoices: "How many invoices and credit memos were issued in the period.",
        descReturns: "The credit memos of the type RETURN, at the list price with VAT.",
        descPerInvoice: "How many products an invoice holds on average.",
        partNetSales: "Net sales after discount, excl. VAT", partCost: "Cost of the goods sold", partMargin: "Gross margin",
        partInvoices: "Invoices and credit memos", partLines: "Product lines",
        partBalanceStart: "Balance at the start of the period", partInvoiced: "Invoiced in the period", partCollectionRate: "Collection rate",
        partCollectionFormula: "payments ÷ (balance at the start + invoiced)",
        itemColumn: "Product",
        tabProfit: "Profit", profitSteps: "From sales to profit", stepList: "Sales at list price", stepDiscount: "Discount on invoices", stepNet: "Net sales", stepCost: "Cost of goods sold",
        howProfit: "Sales at list price, less the discount on invoices and the cost of the goods. The margin is the gross profit divided by net sales. Every amount is without VAT. Credit notes are not taken off.",
        profitWhy: "Why the profit moved", profitRose: "The profit rose", profitFell: "The profit fell", profitSame: "The profit did not move", mainReason: "Main reason", heldBack: "Pulled the other way",
        driver: {
            volume: { name: "Quantity", up: "More units sold raised the profit.", down: "Fewer units sold lowered the profit.", how: "The change in quantity at last year's average profit per unit." },
            mix: { name: "Product mix", up: "The sales moved to products that earn more.", down: "The sales moved to products that earn less.", how: "Includes new products and products no longer sold." },
            list: { name: "List price", up: "A higher list price per unit raised the profit.", down: "A lower list price per unit lowered the profit.", how: "Compares only the products sold in both years." },
            discount: { name: "Discount on invoices", up: "A smaller discount per unit raised the profit.", down: "A larger discount per unit lowered the profit.", how: "Compares only the products sold in both years, without credit notes." },
            cost: { name: "Cost", up: "A lower cost per unit raised the profit.", down: "A higher cost per unit lowered the profit.", how: "Compares only the products sold in both years." },
        },
        driversNote: "The five factors add up to the change against the same days last year.",
        noDrivers: "Nothing was sold on the same days last year, so there is nothing to compare with.",
        profitMonths: "Profit by month", discountHead: "Discount", discountTotal: "Total discount", discountCredit: "Discount by credit note", discountShare: "Share of sales",
        howDiscount: "The discount on invoices plus the discount given later by credit note. Gross profit takes off only the discount on invoices.",
        howDiscountItem: "The discount on invoices. Credit notes carry no product, so they do not show here.",
        tipShare: "The part of the sales that went to discount.",
        tipMargin: "The part of net sales that is left as gross profit.",
        tipNet: "What is left of the sales after the discount on invoices, without VAT.", tipCost: "What the goods that were sold cost.",
        tipDiscount: "All the discount given to the partners, on invoices and by credit note.", tipDiscountItem: "The discount given on invoices.",
        profitBy: "Profit by product and partner", marginShort: "Margin", profitShort: "Profit",
        rowsAll: "All", rowsBelow: "Profit below zero", rowsFalling: "Margin falling", pickRow: "Tap a row to see its profit alone",
        itemsWhoMoved: "Products that moved the profit", partnersWhoMoved: "Partners that moved the profit", noMovers: "No change to show",
    },
};

export function words(culture: string) {
    return WORDS[culture.slice(0, 2).toLowerCase() as keyof typeof WORDS] ?? WORDS.en;
}
