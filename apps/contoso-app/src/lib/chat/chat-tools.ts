/**
 * Runs the tool calls of Claude in the browser: builds the DAX from the catalogue, runs the DAX
 * through the connector as the signed-in user and shapes the rows for Claude. Every result carries
 * the DAX that ran.
 */
import { formatModelValue } from "@/lib/format";
import { buildQuery, buildValuesQuery, chatCatalogue, QueryError, shapeRows, valueFormat } from "./dax-builder";
import type { FilterSpec, QueryRow } from "./dax-builder";

/** Runs one DAX query and returns the rows keyed by the column names of the result. */
export type DaxRunner = (dax: string) => Promise<QueryRow[]>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown, name: string): string[] {
    if (value === undefined || value === null) {
        return [];
    }
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
        throw new QueryError(`${name} takes a list of names.`);
    }
    return value as string[];
}

function optionalString(value: unknown, name: string): string | null {
    if (value === undefined || value === null) {
        return null;
    }
    if (typeof value !== "string") {
        throw new QueryError(`${name} takes text.`);
    }
    return value;
}

function filterList(value: unknown): Partial<FilterSpec>[] {
    if (value === undefined || value === null) {
        return [];
    }
    if (!Array.isArray(value) || value.some((entry) => !isRecord(entry))) {
        throw new QueryError("filters takes a list of filters.");
    }
    return value as Partial<FilterSpec>[];
}

/**
 * The result of one tool call, as Claude reads it; a QueryError tells Claude what to correct. Every
 * measure value comes written with the format of the measure in the model, or of the calculation item
 * of the row, and the culture of the viewer, so Claude copies the figures and never formats or rounds
 * a number itself.
 */
export async function runChatTool(name: string, input: unknown, run: DaxRunner, culture: string): Promise<Record<string, unknown>> {
    if (!isRecord(input)) {
        throw new QueryError("The tool input takes an object.");
    }
    if (name === "query") {
        const measures = stringList(input.measures, "measures");
        const topN = input.top_n === undefined || input.top_n === null ? null : input.top_n;
        if (topN !== null && typeof topN !== "number") {
            throw new QueryError("top_n takes a whole number.");
        }
        const { dax, plan } = buildQuery(chatCatalogue, {
            measures,
            groupBy: stringList(input.group_by, "group_by"),
            filters: filterList(input.filters),
            sortBy: optionalString(input.sort_by, "sort_by"),
            sortDirection: optionalString(input.sort_direction, "sort_direction") ?? undefined,
            topN,
        });
        const { rows, more } = shapeRows(await run(dax), plan);
        const written = rows.map((row) => {
            const copy = { ...row };
            for (const measure of measures) {
                if (measure in copy) {
                    const format = valueFormat(chatCatalogue, plan, row, chatCatalogue.measures.get(measure)?.format ?? "");
                    copy[measure] = formatModelValue(copy[measure], format, culture);
                }
            }
            return copy;
        });
        return { rows: written, more_rows: more, dax };
    }
    if (name === "list_values") {
        const column = optionalString(input.column, "column");
        if (column === null) {
            throw new QueryError("column takes one column, written as table[column].");
        }
        const { dax, plan } = buildValuesQuery(chatCatalogue, column, optionalString(input.search, "search"));
        const { rows, more } = shapeRows(await run(dax), plan);
        return { column, values: rows.map((row) => row[column] ?? null), more_values: more, dax };
    }
    throw new QueryError(`Unknown tool ${JSON.stringify(name)}.`);
}

/** A cell as JSON carries it: a date as text, a big whole number as a number. */
export function plainCell(value: unknown): unknown {
    if (value instanceof Date) {
        const text = value.toISOString();
        return text.endsWith("T00:00:00.000Z") ? text.slice(0, 10) : text;
    }
    if (typeof value === "bigint") {
        return Number(value);
    }
    return value;
}

/** The rows of a query table, keyed by the column names. */
export function tableRows(table: { columns: readonly { name: string }[]; rows: readonly (readonly unknown[])[] }): QueryRow[] {
    return table.rows.map((cells) => {
        const row: QueryRow = {};
        table.columns.forEach((column, index) => {
            row[column.name] = plainCell(cells[index]);
        });
        return row;
    });
}
