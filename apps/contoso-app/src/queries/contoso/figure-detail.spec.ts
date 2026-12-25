import { describe, expect, it } from "vitest";

import { invoiceItems, invoices, items, query, returnedItems } from "./figure-detail";
import { NO_FILTERS } from "./filters";
import { thisMonth } from "./period";

const month = thisMonth(new Date(2026, 11, 8));

describe("figure detail", () => {
    it("reads Contoso's own sales under the period and the filters of the page", () => {
        const q = query("gross_profit", month, { ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("DATE(2026, 12, 1), DATE(2026, 12, 8)");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("reads gross profit as net sales less cost", () => {
        const q = query("gross_profit", month, NO_FILTERS);
        for (const m of ["[Sales Net Value Actual Year]", "[Sales Cost Actual Year]", "[Gross Profit Actual Year]"]) {
            expect(q).toContain(m);
        }
        expect(q).not.toContain("Profit Bridge");
    });

    it("reads only the measures of the chosen figure", () => {
        const q = query("returns", month, NO_FILTERS);
        expect(q).toContain("\"returns\", [Returns Value Actual Year]");
        expect(q).not.toContain("Collection Rate");
    });

    it("reads the payments with the collection rate and the balance at the end of the period", () => {
        const q = query("payments", month, NO_FILTERS);
        for (const m of ["[Collection Rate]", "[Balance At Period Start]", "[Invoiced]"]) {
            expect(q).toContain(m);
        }
    });

    it("reads the balance at the end of the period in its four age bands", () => {
        const q = query("payments", month, NO_FILTERS);
        for (const m of ["[Balance 0-30 Days]", "[Balance 31-60 Days]", "[Balance 61-90 Days]", "[Balance Over 90 Days]"]) {
            expect(q).toContain(m);
        }
    });

    it("reads the margin of the same days last year", () => {
        expect(query("gross_profit", month, NO_FILTERS)).toContain("\"margin_prior\", [Gross Margin Prior Year YTD]");
    });

    it("reads the last sale over every date", () => {
        expect(query("invoices", month, NO_FILTERS)).toContain("\"last_sale\", CALCULATE([Last Sale Date], REMOVEFILTERS('date'))");
    });

    it("lists the products that the count of products counts, the largest sales first", () => {
        const q = items(month, { ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("'item'[item_no]");
        expect(q).toContain("\"products\", [Products Count Actual Year]");
        expect(q).toContain("[products] > 0");
        expect(q).toContain("ORDER BY [sales] DESC");
        expect(q).toContain("DATE(2026, 12, 1), DATE(2026, 12, 8)");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("lists the products returned, the largest return first", () => {
        const q = returnedItems(month, NO_FILTERS);
        expect(q).toContain("'item'[item_no]");
        expect(q).toContain("\"returns\", [Returns Value Actual Year]");
        expect(q).toContain("ORDER BY [returns] ASC");
        expect(q).toContain("TREATAS({ 1 }, data_set[data_set_order])");
    });

    it("lists the documents that the count of invoices counts, the latest first", () => {
        const q = invoices(month, { ...NO_FILTERS, group: ["Focus"] });
        expect(q).toContain("sell_in[document_no]");
        expect(q).toContain("customer[name]");
        expect(q).toContain("\"invoices\", [Invoices Count Actual Year]");
        expect(q).toContain("[invoices] > 0");
        expect(q).toContain("ORDER BY 'date'[date] DESC");
        expect(q).toContain("DATE(2026, 12, 1), DATE(2026, 12, 8)");
        expect(q).toContain("TREATAS({ \"Focus\" }, 'item'[agent_group])");
    });

    it("splits the count of invoices into invoices and credit memos", () => {
        const q = query("invoices", month, NO_FILTERS);
        expect(q).toContain("\"invoice_docs\", CALCULATE([Invoices Count Actual Year], sell_in[document_type] = \"Invoice\")");
        expect(q).toContain("\"credit_memo_docs\", CALCULATE([Invoices Count Actual Year], sell_in[document_type] = \"Credit memo\")");
    });

    it("reads the products per invoice", () => {
        expect(query("per_invoice", month, NO_FILTERS)).toContain("\"per_invoice\", [Products per Invoice Actual Year]");
    });

    it("reads the product lines of each document", () => {
        expect(invoices(month, NO_FILTERS)).toContain("\"lines\", YearToDay(COUNTROWS(sell_in))");
    });

    it("reads the products of one document, its number escaped", () => {
        const q = invoiceItems("SH-\"26\"-1", month, NO_FILTERS);
        expect(q).toContain("TREATAS({ \"SH-\"\"26\"\"-1\" }, sell_in[document_no])");
        expect(q).toContain("'item'[description]");
        expect(q).toContain("\"packs\", [Sales Quantity Actual Year]");
        expect(q).toContain("\"lines\", YearToDay(COUNTROWS(sell_in))");
        expect(q).not.toContain("[Invoice Lines]");
        expect(q).toContain("[lines] > 0");
        expect(q).toContain("DATE(2026, 12, 1), DATE(2026, 12, 8)");
    });
});
