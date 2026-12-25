// Writes the catalogue of the chat: the visible measures and the columns of the semantic model
// "Commercial-Model" that the chat may use, each with the name, description and format the model gives it.
// The model is the one source of every name and description, so the chat never holds a second copy:
// the function shows the catalogue to Claude, and the browser builds every DAX query from its names.
//
//   node scripts/chat-schema.mjs           writes rayfin/functions/src/chat/catalogue.json
//   node scripts/chat-schema.mjs --check   exits 1 when that file is out of date

import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const DEFINITION = resolve(here, "../../../reports/Commercial-Model.SemanticModel/definition");
export const OUTPUT = resolve(here, "../rayfin/functions/src/chat/catalogue.json");

/**
 * Tables the chat never offers: the users of the row-level security, the label texts and the HTML of
 * the report, and the switches of the report's visuals (a field parameter and the series and columns
 * that a visual applies to whichever measure it shows), which mean nothing outside their visual.
 */
export const LEFT_OUT = new Set([
    "security",
    "labels",
    "label_measures",
    "html",
    "value_quantity",
    "week_compare",
    "year_compare",
    "year_plan_compare",
    "payment_metric",
]);

/**
 * Measures the chat never offers: the measures that answer only under the switch payment_metric of the
 * page Payment, and the names of the month and the day that a visual writes on an axis.
 */
export const LEFT_OUT_MEASURES = new Set([
    "Payment Metric Value",
    "Payment Metric Comparison",
    "Payment Metric Change",
    "Payment Metric Prior Year",
    "Payment Metric Gap Prior Year",
    "Payment Metric Gap Prior Year 3 Month Average",
    "Month Name Localized",
    "Day Name",
]);

/** The data types a column of the catalogue can hold, as the TMDL names them. */
const TYPES = new Set(["string", "int64", "double", "decimal", "dateTime", "boolean"]);

function indent(line) {
    let n = 0;
    while (line[n] === "\t") n++;
    return n;
}

/** The name after a keyword: `'Sales Value' = ...` or `sell_in` gives the name without quotes. */
function nameOf(rest) {
    const quoted = rest.match(/^'((?:[^']|'')*)'/);
    if (quoted) return quoted[1].replace(/''/g, "'");
    return rest.match(/^[^\s=]+/)?.[0] ?? rest;
}

/**
 * The format string that a dynamic format of the model stands for, so the chat formats the figure as
 * the report does: NumberFormat gives whole numbers, IndexFormat a change with one decimal (around 0)
 * or a ratio (around 1), and a definition that starts with a text gives that text. Any other
 * definition gives no format, and the figure goes to Claude as the model returns it.
 */
export function formatOfDefinition(definition) {
    if (/^NumberFormat\s*\(/.test(definition)) return "#,0";
    if (/IndexFormat\s*\(\s*SELECTEDMEASURE\s*\(\s*\)\s*,\s*1\s*\)/.test(definition)) return "0.0%";
    if (/IndexFormat\s*\(/.test(definition)) return "+0.0%;-0.0%;0.0%";
    const text = definition.match(/^"((?:[^"]|"")*)"/);
    return text ? text[1].replace(/""/g, '"') : "";
}

/**
 * The format of a calculation item, for the chat: `format` holds the format string of the item, or
 * nothing when the item keeps the format of the measure, and `percentFormat` holds the format string
 * that an item of a difference gives a measure of a percentage.
 */
export function formatOfItem(definition) {
    const byUnit = definition.match(/CONTAINSSTRING\s*\(\s*SELECTEDMEASUREFORMATSTRING\s*\(\s*\)\s*,\s*"%"\s*\)\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"/);
    if (byUnit) return { format: byUnit[2], percentFormat: byUnit[1] };
    return { format: formatOfDefinition(definition), percentFormat: "" };
}

/** One table of a `.tmdl` file: its description, visible columns and visible measures, and the items of a calculation group. */
export function parseTable(text) {
    const lines = text.replace(/\r/g, "").split("\n");
    const table = { name: "", description: "", hidden: false, columns: [], measures: [], items: [] };
    let pending = [];
    let member = null;
    let inGroup = false;
    let itemPending = [];
    let item = null;

    for (const line of lines) {
        const level = indent(line);
        const body = line.slice(level);
        if (body.startsWith("///")) {
            if (level <= 1) pending.push(body.slice(3).trim());
            else if (level === 2 && inGroup) itemPending.push(body.slice(3).trim());
            continue;
        }
        if (level <= 1 && body !== "") {
            inGroup = level === 1 && body === "calculationGroup";
            item = null;
            itemPending = [];
        }
        if (inGroup && level === 2) {
            item = null;
            if (body.startsWith("calculationItem ")) {
                item = { name: nameOf(body.slice(16)), description: itemPending.join(" "), format: "", percentFormat: "" };
                table.items.push(item);
            }
            itemPending = [];
            continue;
        }
        if (inGroup && level === 3 && item && body.startsWith("formatStringDefinition =")) {
            Object.assign(item, formatOfItem(body.slice(24).trim()));
            continue;
        }
        if (level === 0 && body.startsWith("table ")) {
            table.name = nameOf(body.slice(6));
            table.description = pending.join(" ");
            pending = [];
            continue;
        }
        if (level === 1) {
            member = null;
            if (body === "isHidden") table.hidden = true;
            const kind = body.match(/^(column|measure) (.*)$/);
            if (kind) {
                member = { kind: kind[1], name: nameOf(kind[2]), description: pending.join(" "), hidden: false, dataType: "", folder: "", format: "" };
                (kind[1] === "column" ? table.columns : table.measures).push(member);
            }
            pending = [];
            continue;
        }
        if (level === 2 && member) {
            if (body === "isHidden") member.hidden = true;
            else if (body.startsWith("dataType: ")) member.dataType = body.slice(10).trim();
            else if (body.startsWith("displayFolder: ")) member.folder = body.slice(15).trim();
            else if (body.startsWith("formatString: ")) member.format = body.slice(14).trim();
            else if (body.startsWith("formatStringDefinition =")) member.format = formatOfDefinition(body.slice(24).trim());
        }
    }
    table.columns = table.columns.filter((c) => !c.hidden);
    table.measures = table.measures.filter((m) => !m.hidden);
    return table;
}

/** The catalogue of the chat, read from the TMDL definition of the model. */
export function buildCatalogue(definition = DEFINITION) {
    const tables = readdirSync(join(definition, "tables"))
        .filter((f) => f.endsWith(".tmdl"))
        .sort()
        .map((f) => parseTable(readFileSync(join(definition, "tables", f), "utf8")))
        .filter((t) => !LEFT_OUT.has(t.name) && !t.hidden);

    const measures = [];
    const columns = [];
    const described = [];
    const calculationGroups = [];
    for (const t of tables) {
        const offered = t.columns.filter((c) => TYPES.has(c.dataType));
        if (t.items.length > 0 && offered.length === 1) {
            calculationGroups.push({ table: t.name, column: offered[0].name, description: t.description, items: t.items });
        }
        if (offered.length > 0 && t.description) described.push({ name: t.name, description: t.description });
        for (const c of offered) columns.push({ table: t.name, column: c.name, type: c.dataType, description: c.description });
        for (const m of t.measures.filter((m) => !LEFT_OUT_MEASURES.has(m.name))) measures.push({ name: m.name, description: m.description, folder: m.folder, format: m.format });
    }
    return { model: "Commercial-Model", source: "Commercial-Data-Platform", tables: described, measures, columns, calculationGroups };
}

export function render(catalogue) {
    return `${JSON.stringify(catalogue, null, 2)}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const text = render(buildCatalogue());
    if (process.argv.includes("--check")) {
        const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf8").replace(/\r/g, "") : "";
        if (current !== text) {
            console.error(`${OUTPUT} is out of date: run node scripts/chat-schema.mjs`);
            process.exit(1);
        }
    } else {
        writeFileSync(OUTPUT, text);
        const { measures, columns } = JSON.parse(text);
        console.log(`wrote ${OUTPUT}: ${measures.length} measures, ${columns.length} columns`);
    }
}
