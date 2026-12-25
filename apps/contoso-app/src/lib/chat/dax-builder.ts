/**
 * Builds the DAX queries of the chat from names in the catalogue.
 *
 * Every name is checked against the catalogue and every value is typed and escaped, so the chat runs
 * only DAX that this module writes, never DAX that Claude writes. A query only chooses measures,
 * columns, filters, rows and order: every figure comes from a measure of the model.
 */
// Business rule: the AI assistant uses only the measures and columns of the catalogue, and every calculation stays in the semantic model (docs/app.md, AI assistant)
import { catalogueData } from "../../../rayfin/functions/src/chat/catalogue";
import type { CatalogueColumn, CatalogueData, CatalogueGroup, CatalogueMeasure } from "../../../rayfin/functions/src/chat/catalogue";

export const MAX_MEASURES = 10;
export const MAX_GROUP_BY = 4;
export const MAX_FILTERS = 10;
export const MAX_VALUES = 100;
export const MAX_TEXT = 200;
export const MAX_ROWS = 500;
export const MAX_LIST_VALUES = 100;

const OPERATORS = ["equals", "in", "not_in", "between", "at_least", "at_most"] as const;
type Operator = (typeof OPERATORS)[number];
const DIRECTIONS = { descending: "DESC", ascending: "ASC" } as const;
export type SortDirection = keyof typeof DIRECTIONS;

/** A request that names something outside the catalogue or holds an invalid value. */
export class QueryError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "QueryError";
    }
}

export function quoteTable(name: string): string {
    return `'${name.replace(/'/g, "''")}'`;
}

export function quoteName(name: string): string {
    return `[${name.replace(/\]/g, "]]")}]`;
}

export function textLiteral(value: string): string {
    return `"${value.replace(/"/g, '""')}"`;
}

function measureAlias(index: number): string {
    return `__m${index}`;
}

function shown(value: unknown): string {
    return JSON.stringify(value) ?? String(value);
}

/** The measures and columns that the chat offers. */
export class Catalogue {
    readonly measures: Map<string, CatalogueMeasure>;
    readonly columns: Map<string, CatalogueColumn>;
    /** The calculation groups, by the column that selects the item. */
    readonly groups: Map<string, CatalogueGroup>;

    constructor(readonly data: CatalogueData) {
        this.measures = new Map(data.measures.map((measure) => [measure.name, measure]));
        this.columns = new Map(data.columns.map((column) => [`${column.table}[${column.column}]`, column]));
        this.groups = new Map((data.calculationGroups ?? []).map((group) => [`${group.table}[${group.column}]`, group]));
    }

    measureRef(name: string): string {
        if (!this.measures.has(name)) {
            throw new QueryError(`Unknown measure ${shown(name)}: pick a measure name from the catalogue.`);
        }
        return quoteName(name);
    }

    column(key: string): CatalogueColumn {
        const column = this.columns.get(key);
        if (!column) {
            throw new QueryError(`Unknown column ${shown(key)}: pick a column from the catalogue, written as table[column].`);
        }
        return column;
    }

    columnRef(key: string): string {
        const column = this.column(key);
        return quoteTable(column.table) + quoteName(column.column);
    }
}

export const chatCatalogue = new Catalogue(catalogueData);

function parseIsoDate(value: unknown): { year: number; month: number; day: number; time: number } | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!match) {
        return null;
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        return null;
    }
    return { year, month, day, time: date.getTime() };
}

function parseNumber(value: unknown): number | null {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "string" && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(value)) {
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }
    return null;
}

/** A value as a DAX literal of the data type of the column. */
export function literal(column: CatalogueColumn, value: unknown): string {
    const name = `${column.table}[${column.column}]`;
    if (column.type === "string") {
        const text = typeof value === "string" ? value : String(value);
        if (text.length > MAX_TEXT) {
            throw new QueryError(`A value for ${name} is longer than ${MAX_TEXT} characters.`);
        }
        return textLiteral(text);
    }
    if (column.type === "int64") {
        if (typeof value === "number" && Number.isSafeInteger(value)) {
            return String(value);
        }
        if (typeof value === "string" && /^-?\d{1,18}$/.test(value.trim())) {
            return String(BigInt(value.trim()));
        }
        throw new QueryError(`${name} takes whole numbers, not ${shown(value)}.`);
    }
    if (column.type === "double" || column.type === "decimal") {
        const number = parseNumber(value);
        if (number === null) {
            throw new QueryError(`${name} takes numbers, not ${shown(value)}.`);
        }
        return number.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
    }
    if (column.type === "boolean") {
        if (value === true || value === "true") {
            return "TRUE ()";
        }
        if (value === false || value === "false") {
            return "FALSE ()";
        }
        throw new QueryError(`${name} takes true or false, not ${shown(value)}.`);
    }
    const day = parseIsoDate(value);
    if (!day) {
        throw new QueryError(`${name} takes dates as YYYY-MM-DD, not ${shown(value)}.`);
    }
    return `DATE ( ${day.year}, ${day.month}, ${day.day} )`;
}

function ordered(column: CatalogueColumn, values: unknown[]): boolean {
    if (column.type === "dateTime") {
        return (parseIsoDate(values[0])?.time ?? 0) <= (parseIsoDate(values[1])?.time ?? 0);
    }
    return (parseNumber(values[0]) ?? 0) <= (parseNumber(values[1]) ?? 0);
}

export interface FilterSpec {
    column: string;
    operator: string;
    values: unknown[];
}

/** The DAX filter of one filter of a query. */
export function filterClause(catalogue: Catalogue, spec: Partial<FilterSpec>): string {
    const { column: key, operator, values } = spec;
    if (typeof key !== "string") {
        throw new QueryError("A filter needs a column, written as table[column].");
    }
    const column = catalogue.column(key);
    const ref = catalogue.columnRef(key);
    if (!OPERATORS.includes(operator as Operator)) {
        throw new QueryError(`Unknown operator ${shown(operator)}: use one of ${OPERATORS.join(", ")}.`);
    }
    if (!Array.isArray(values) || values.length === 0) {
        throw new QueryError(`The filter on ${key} needs a list of values.`);
    }
    if (values.length > MAX_VALUES) {
        throw new QueryError(`The filter on ${key} holds more than ${MAX_VALUES} values.`);
    }
    const expected = ({ equals: 1, between: 2, at_least: 1, at_most: 1 } as Record<string, number | undefined>)[operator as Operator];
    if (expected && values.length !== expected) {
        throw new QueryError(`The operator ${operator} takes exactly ${expected} value(s).`);
    }
    if (column.type === "boolean" && operator !== "equals" && operator !== "in" && operator !== "not_in") {
        throw new QueryError(`${key} takes only equals, in or not_in.`);
    }
    const literals = values.map((value) => literal(column, value));
    if (operator === "equals" || operator === "in") {
        return `TREATAS ( { ${literals.join(", ")} }, ${ref} )`;
    }
    if (operator === "not_in") {
        return `FILTER ( ALL ( ${ref} ), NOT ( ${ref} IN { ${literals.join(", ")} } ) )`;
    }
    if (operator === "between") {
        if (column.type !== "string" && !ordered(column, values)) {
            throw new QueryError(`The first value of between on ${key} is above the second value.`);
        }
        return `FILTER ( ALL ( ${ref} ), ${ref} >= ${literals[0]} && ${ref} <= ${literals[1]} )`;
    }
    const sign = operator === "at_least" ? ">=" : "<=";
    return `FILTER ( ALL ( ${ref} ), ${ref} ${sign} ${literals[0]} )`;
}

/** What shapeRows needs to rename, sort and cut the rows of a query. */
export interface QueryPlan {
    rename: Record<string, string>;
    sortKey: string;
    descending: boolean;
    limit: number;
    /** The calculation group of the query: its column, and the one item when a filter names one. */
    item?: { column: string; fixed: string | null };
}

/**
 * The calculation group of a query. A query takes one calculation group, as a group-by column or as a
 * filter on one item: with several items and no group-by column the model applies no item and returns
 * the plain measure without an error, so the builder refuses that form.
 */
// Business rule: a chat query selects one item of one calculation group, or groups by the column of the group (docs/model.md, Calculation groups)
function groupOfQuery(catalogue: Catalogue, groupBy: string[], filters: Partial<FilterSpec>[]): QueryPlan["item"] {
    const named = [...groupBy, ...filters.map((filter) => filter.column)];
    const keys = [...new Set(named.filter((key): key is string => typeof key === "string" && catalogue.groups.has(key)))];
    if (keys.length === 0) {
        return undefined;
    }
    if (keys.length > 1) {
        throw new QueryError(`Use one calculation group in a query, not ${keys.join(" and ")}.`);
    }
    const key = keys[0];
    const items = (catalogue.groups.get(key)?.items ?? []).map((item) => item.name);
    const own = filters.filter((filter) => filter.column === key);
    if (own.length > 1) {
        throw new QueryError(`Name one filter on ${key}.`);
    }
    let fixed: string | null = null;
    for (const filter of own) {
        if (filter.operator !== "equals" && filter.operator !== "in") {
            throw new QueryError(`${key} takes only equals or in.`);
        }
        const values = [...new Set(filter.values ?? [])];
        const unknown = values.find((value) => typeof value !== "string" || !items.includes(value));
        if (unknown !== undefined) {
            throw new QueryError(`Unknown item ${shown(unknown)} of ${key}: use one of ${items.join(", ")}.`);
        }
        if (values.length > 1 && !groupBy.includes(key)) {
            throw new QueryError(`Several items of ${key} need ${key} in group_by; without it, name one item with equals.`);
        }
        if (values.length === 1) {
            fixed = values[0] as string;
        }
    }
    return { column: key, fixed };
}

/** The format string of one measure value of a row: the format of the calculation item of the row when the item sets one, else the format of the measure. */
export function valueFormat(catalogue: Catalogue, plan: QueryPlan, row: QueryRow, measureFormat: string): string {
    if (!plan.item) {
        return measureFormat;
    }
    const name = plan.item.fixed ?? row[plan.item.column];
    const item = catalogue.groups.get(plan.item.column)?.items.find((entry) => entry.name === name);
    if (!item) {
        return measureFormat;
    }
    if (item.percentFormat && measureFormat.includes("%")) {
        return item.percentFormat;
    }
    return item.format || measureFormat;
}

export interface QuerySpec {
    measures: string[];
    groupBy?: string[];
    filters?: Partial<FilterSpec>[];
    sortBy?: string | null;
    sortDirection?: string;
    topN?: number | null;
}

/** The DAX of a query and the plan that shapeRows needs for the result. */
export function buildQuery(catalogue: Catalogue, spec: QuerySpec): { dax: string; plan: QueryPlan } {
    const measures = spec.measures;
    const groupBy = spec.groupBy ?? [];
    const filters = spec.filters ?? [];
    const sortDirection = spec.sortDirection ?? "descending";
    const topN = spec.topN ?? null;
    if (measures.length === 0) {
        throw new QueryError("Name at least one measure.");
    }
    if (measures.length > MAX_MEASURES || new Set(measures).size !== measures.length) {
        throw new QueryError(`Name 1 to ${MAX_MEASURES} different measures.`);
    }
    if (groupBy.length > MAX_GROUP_BY || new Set(groupBy).size !== groupBy.length) {
        throw new QueryError(`Name 0 to ${MAX_GROUP_BY} different group-by columns.`);
    }
    if (filters.length > MAX_FILTERS) {
        throw new QueryError(`Name at most ${MAX_FILTERS} filters.`);
    }
    if (topN !== null && !(Number.isInteger(topN) && topN >= 1 && topN <= MAX_ROWS)) {
        throw new QueryError(`top_n takes a whole number from 1 to ${MAX_ROWS}.`);
    }
    if (sortDirection !== "descending" && sortDirection !== "ascending") {
        throw new QueryError("sort_direction takes descending or ascending.");
    }

    const measureRefs = measures.map((measure) => catalogue.measureRef(measure));
    const groupRefs = groupBy.map((column) => catalogue.columnRef(column));
    const clauses = filters.map((filter) => filterClause(catalogue, filter));
    const item = groupOfQuery(catalogue, groupBy, filters);

    const sortBy = spec.sortBy || measures[0];
    let sortRef: string;
    let sortKey: string;
    if (measures.includes(sortBy)) {
        const alias = measureAlias(measures.indexOf(sortBy) + 1);
        sortRef = quoteName(alias);
        sortKey = `[${alias}]`;
    } else if (groupBy.includes(sortBy)) {
        sortRef = catalogue.columnRef(sortBy);
        sortKey = sortBy;
    } else {
        throw new QueryError("sort_by takes one of the measures or group-by columns of the query.");
    }

    const limit = topN ?? MAX_ROWS;
    const body = [
        ...groupRefs,
        ...clauses,
        ...measureRefs.map((ref, index) => `${textLiteral(measureAlias(index + 1))}, ${ref}`),
    ].join(",\n            ");
    const dax =
        "DEFINE\n" +
        "    VAR __data =\n" +
        "        SUMMARIZECOLUMNS (\n" +
        `            ${body}\n` +
        "        )\n" +
        "EVALUATE\n" +
        `    TOPN ( ${limit + 1}, __data, ${sortRef}, ${DIRECTIONS[sortDirection]} )`;
    const rename: Record<string, string> = {};
    measures.forEach((measure, index) => {
        rename[`[${measureAlias(index + 1)}]`] = measure;
    });
    return { dax, plan: { rename, sortKey, descending: sortDirection === "descending", limit, ...(item ? { item } : {}) } };
}

/** The DAX that lists the distinct values of one column, and the plan for shapeRows. */
export function buildValuesQuery(catalogue: Catalogue, columnKey: string, search?: string | null): { dax: string; plan: QueryPlan } {
    const column = catalogue.column(columnKey);
    const ref = catalogue.columnRef(columnKey);
    let source = `VALUES ( ${ref} )`;
    if (search) {
        if (column.type !== "string") {
            throw new QueryError(`search works only on text columns; ${columnKey} holds ${column.type}.`);
        }
        if (search.length > MAX_TEXT) {
            throw new QueryError(`search is longer than ${MAX_TEXT} characters.`);
        }
        source = `FILTER ( ${source}, CONTAINSSTRING ( ${ref}, ${textLiteral(search)} ) )`;
    }
    const dax =
        "DEFINE\n" +
        `    VAR __values = ${source}\n` +
        "EVALUATE\n" +
        `    TOPN ( ${MAX_LIST_VALUES + 1}, __values, ${ref}, ASC )`;
    return { dax, plan: { rename: {}, sortKey: columnKey, descending: false, limit: MAX_LIST_VALUES } };
}

export type QueryRow = Record<string, unknown>;

function compareValues(a: unknown, b: unknown): number {
    if (typeof a === "number" && typeof b === "number") {
        return a - b;
    }
    const [left, right] = [String(a), String(b)];
    return left < right ? -1 : left > right ? 1 : 0;
}

/** Renames the measure columns, sorts the rows and cuts them to the limit; also tells whether rows were cut. */
export function shapeRows(rows: QueryRow[], plan: QueryPlan): { rows: QueryRow[]; more: boolean } {
    const renamed = rows.map((row) => {
        const shaped: QueryRow = {};
        for (const [key, value] of Object.entries(row)) {
            const name = plan.rename[key] ?? (key.startsWith("[") ? key.replace(/^[[\]]+|[[\]]+$/g, "") : key);
            shaped[name] = value;
        }
        return shaped;
    });
    const key = plan.rename[plan.sortKey] ?? plan.sortKey;
    const present = renamed.filter((row) => row[key] != null);
    const missing = renamed.filter((row) => row[key] == null);
    present.sort((a, b) => (plan.descending ? compareValues(b[key], a[key]) : compareValues(a[key], b[key])));
    const sorted = [...present, ...missing];
    return { rows: sorted.slice(0, plan.limit), more: sorted.length > plan.limit };
}
