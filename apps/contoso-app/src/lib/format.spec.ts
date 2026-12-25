import { describe, expect, it } from "vitest";

import { formatEuro, formatModelValue, formatWhole } from "./format";

// The group separator of French is a narrow no-break space; the tests compare the digits only
const digits = (text: string) => text.replace(/\s/g, " ");

describe("number format", () => {
    it("groups every thousand of a grouped language, from four digits on", () => {
        expect(digits(formatWhole(8250, "fr-FR"))).toBe("8 250");
        expect(digits(formatEuro(8250, "fr-FR"))).toBe("8 250 €");
        expect(digits(formatWhole(123456, "fr-FR"))).toBe("123 456");
    });

    it("leaves numbers under a thousand as they are", () => {
        expect(formatWhole(937, "fr-FR")).toBe("937");
    });

    it("groups every thousand in English", () => {
        expect(formatWhole(8250, "en-US")).toBe("8,250");
    });
});

describe("formatModelValue", () => {
    it("writes a figure with the format string of the model, in the number style of the app", () => {
        expect(formatModelValue(123456.78, "#,0", "en-US")).toBe("123,457");
        expect(formatModelValue(123456.78, "#,0", "fr-FR")).toBe(formatWhole(123456.78, "fr-FR"));
        expect(formatModelValue(7.6, "0", "en-US")).toBe("8");
        expect(formatModelValue(1234.5, "#,0.00", "en-US")).toBe("1,234.50");
        expect(formatModelValue(1234, '#,0 "€"', "en-US")).toBe("1,234 €");
        expect(formatModelValue(12.5, '#,0.00\\ "€";-#,0.00\\ "€";#,0.00\\ "€"', "en-US")).toBe("12.50 €");
        expect(formatModelValue(42, '#,0 "d"', "en-US")).toBe("42 d");
    });

    it("writes shares and changes as percentages, with the sign of each section", () => {
        expect(formatModelValue(-0.123, "0.0%;-0.0%;0.0%", "en-US")).toBe("-12.3%");
        expect(formatModelValue(0.125, "+0.0%;-0.0%;0.0%", "en-US")).toBe("+12.5%");
        expect(formatModelValue(-0.05, "+0.0%;-0.0%;0.0%", "en-US")).toBe("-5.0%");
        expect(formatModelValue(0, "+0.0%;-0.0%;0.0%", "en-US")).toBe("0.0%");
        expect(formatModelValue(1.02, "0.0%", "en-US")).toBe("102.0%");
        expect(formatModelValue(-1500, "+#,0;-#,0;#,0", "en-US")).toBe("-1,500");
    });

    it("leaves a value that it cannot write as it is", () => {
        expect(formatModelValue(46000, "dd/mm/yyyy", "en-US")).toBe(46000);
        expect(formatModelValue(5.5, "", "en-US")).toBe(5.5);
        expect(formatModelValue(null, "#,0", "en-US")).toBeNull();
        expect(formatModelValue("text", "#,0", "en-US")).toBe("text");
    });
});
