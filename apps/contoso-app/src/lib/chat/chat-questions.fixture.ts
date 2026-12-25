/**
 * Test questions of the chat with the tool input that each question expects. The spec builds the
 * query of every question, so a measure or column that leaves the model fails the test. The
 * reference rows stay out of the repo: run a question's query against the model to see them.
 */
export const chatQuestions: { id: number; question: string; input: Record<string, unknown> }[] = [
    {
        id: 1,
        question: "What are our sales this year?",
        input: {
            measures: ["Sales Value Actual Year"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 2,
        question: "How do this year's sales compare with last year to date?",
        input: {
            measures: ["Sales Value Actual Year", "Sales Value Prior Year YTD", "Index Sales Value Actual/Prior YTD", "Variance Sales Value Actual/Prior YTD"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 3,
        question: "Who are our ten largest customers this year?",
        input: {
            measures: ["Sales Value Actual Year"],
            group_by: ["customer[name]"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
            top_n: 10,
        },
    },
    {
        id: 4,
        question: "Show the sales of each month of 2026.",
        input: {
            measures: ["Sales Value"],
            group_by: ["date[month]", "date[month_name]"],
            filters: [
                { column: "date[year]", operator: "equals", values: [2026] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
            sort_by: "date[month]",
            sort_direction: "ascending",
        },
    },
    {
        id: 5,
        question: "Are we on plan this year?",
        input: {
            measures: ["Sales Plan YTD", "Index Sales Value Actual/Plan YTD", "Variance Sales Value Actual/Plan YTD"],
        },
    },
    {
        id: 6,
        question: "Which distributors sold the most to retailers this year?",
        input: {
            measures: ["Sell-out Value Actual Year"],
            group_by: ["distributor[distributor]"],
            top_n: 10,
        },
    },
    {
        id: 7,
        question: "Which customers owe us the most for over 90 days?",
        input: {
            measures: ["Balance Over 90 Days", "Balance"],
            group_by: ["customer[name]"],
            sort_by: "Balance Over 90 Days",
            top_n: 20,
        },
    },
    {
        id: 8,
        question: "What is the stock value in the central store?",
        input: { measures: ["Stock Value Central Store"] },
    },
    {
        id: 9,
        question: "How does the gross margin this year compare with last year?",
        input: {
            measures: ["Gross Margin Actual Year", "Gross Margin Prior Year YTD", "Index Gross Margin Actual/Prior YTD"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 10,
        question: "What share of sales went in discounts this year?",
        input: { measures: ["Discount Share Actual Year"] },
    },
    {
        id: 11,
        question: "From which countries does the market import the most?",
        input: {
            measures: ["Import Value Latest Year"],
            group_by: ["customs_import[origin_country]"],
            top_n: 10,
        },
    },
    {
        id: 12,
        question: "Sales by item cluster in the first quarter of 2026, without the cluster Other.",
        input: {
            measures: ["Sales Value", "Sales Quantity"],
            group_by: ["item[cluster]"],
            filters: [
                { column: "date[date]", operator: "between", values: ["2026-01-01", "2026-03-31"] },
                { column: "item[cluster]", operator: "not_in", values: ["Other"] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 13,
        question: "How do the sales of 1 to 10 September 2026 compare with the period before?",
        input: {
            measures: ["Sales Value"],
            group_by: ["period_compare[period_compare]"],
            filters: [
                { column: "date[date]", operator: "between", values: ["2026-09-01", "2026-09-10"] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 14,
        question: "Which item clusters grew the most in September 2026 against August?",
        input: {
            measures: ["Sales Value"],
            group_by: ["item[cluster]"],
            filters: [
                { column: "period_compare[period_compare]", operator: "equals", values: ["Index Current/Prior"] },
                { column: "date[year]", operator: "equals", values: [2026] },
                { column: "date[month]", operator: "equals", values: [9] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 15,
        question: "How many packs did we sell this year against last year?",
        input: {
            measures: ["Sales Quantity Actual Year", "Sales Quantity Prior Year YTD", "Index Sales Quantity Actual/Prior YTD"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 16,
        question: "How are the sales of 1 to 21 December?",
        input: {
            measures: ["Sales Value"],
            filters: [
                { column: "date[date]", operator: "between", values: ["2026-12-01", "2026-12-21"] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 17,
        question: "What is the sales quantity this year?",
        input: {
            measures: ["Sales Quantity Actual Year"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 18,
        question: "What is the plan in packs up to today?",
        input: {
            measures: ["Sales Plan Quantity YTD"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 19,
        question: "How much must we sell a day to reach the plan of the year?",
        input: {
            measures: ["Plan Daily Need", "Plan Working Days Remaining"],
            filters: [
                { column: "date[year]", operator: "equals", values: [2026] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 20,
        question: "Will we reach the plan at the end of the year?",
        input: {
            measures: ["Sales Value Projected Year-End", "Index Sales Value Projected/Plan"],
            filters: [
                { column: "date[year]", operator: "equals", values: [2026] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 21,
        question: "Which ten products sold best this year?",
        input: {
            measures: ["Sales Value Actual Year"],
            group_by: ["item[description]"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
            top_n: 10,
        },
    },
    {
        id: 22,
        question: "Which products fell the most against last year?",
        input: {
            measures: ["Variance Sales Value Actual/Prior YTD"],
            group_by: ["item[description]"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
            sort_by: "Variance Sales Value Actual/Prior YTD",
            sort_direction: "ascending",
            top_n: 10,
        },
    },
    {
        id: 23,
        question: "How are the sales to retailers by agent this year?",
        input: {
            measures: ["Sales Value Actual Year"],
            group_by: ["place[agent]"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Sell-out"] }],
        },
    },
    {
        id: 24,
        question: "How much have customers paid this year against last year?",
        input: { measures: ["Received Payments Actual Year", "Received Payments Prior Year YTD", "Index Received Payments Actual/Prior YTD"] },
    },
    {
        id: 25,
        question: "For how many days does the stock of the central store last?",
        input: { measures: ["Stock Cover Days Central Store"] },
    },
    {
        id: 26,
        question: "Which products in the central store do not last to the end of the year?",
        input: {
            measures: ["Central Store Balance Year-End"],
            group_by: ["item[description]"],
            sort_by: "Central Store Balance Year-End",
            sort_direction: "ascending",
            top_n: 20,
        },
    },
    {
        id: 27,
        question: "What is our share of the market?",
        input: { measures: ["Contoso Market Share Market Year"] },
    },
    {
        id: 28,
        question: "How many retailers bought this year?",
        input: {
            measures: ["Numeric Distribution Actual Year"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Sell-out"] }],
        },
    },
    {
        id: 29,
        question: "How many returns did we have this year?",
        input: {
            measures: ["Returns Value Actual Year"],
            filters: [{ column: "data_set[data_set]", operator: "equals", values: ["Contoso"] }],
        },
    },
    {
        id: 30,
        question: "What was the cost of sales this year against last year?",
        input: {
            measures: ["Sales Cost"],
            group_by: ["time_window[time_window]"],
            filters: [
                { column: "time_window[time_window]", operator: "in", values: ["Actual Year", "Prior Year YTD", "Index Actual/Prior YTD"] },
                { column: "data_set[data_set]", operator: "equals", values: ["Contoso"] },
            ],
        },
    },
    {
        id: 31,
        question: "How much stock is expired?",
        input: {
            measures: ["Stock Lot Packs", "Stock Lot Value"],
            filters: [{ column: "expiry_band[expiry_band]", operator: "equals", values: ["Expired"] }],
        },
    },
    {
        id: 32,
        question: "Which lots expire within 6 months?",
        input: {
            measures: ["Stock Lot Packs", "Stock Lot Value"],
            group_by: ["item[description]", "store_stock_lot[lot]", "store_stock_lot[expiry_date]"],
            filters: [{ column: "expiry_band[expiry_band]", operator: "equals", values: ["Up to 6 months"] }],
            sort_by: "store_stock_lot[expiry_date]",
            sort_direction: "ascending",
        },
    },
    {
        id: 33,
        question: "What is the expired stock in the central store worth?",
        input: {
            measures: ["Stock Lot Value"],
            filters: [
                { column: "expiry_band[expiry_band]", operator: "equals", values: ["Expired"] },
                { column: "store_stock_lot[store]", operator: "equals", values: ["Central Store"] },
            ],
        },
    },
];
