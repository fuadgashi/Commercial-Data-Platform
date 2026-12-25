import type { SemanticModelQueryResult } from "@microsoft/rayfin-connector-fabric-semanticmodel";

/**
 * The rows of a successful query result as objects keyed by the bare column name:
 * `date[month]` and `[month]` both become `month`. Int64 values arrive as bigint and become
 * numbers; a blank stays null. Returns an empty list for a missing or failed result.
 */
export function rowsOf<T>(result: SemanticModelQueryResult | undefined): T[] {
    if (!result || result.status !== "success") return [];
    const names = result.table.columns.map((column) => {
        const match = /\[([^\]]+)\]$/.exec(column.name);
        return match ? match[1] : column.name;
    });
    return result.table.rows.map((row) => {
        const record: Record<string, unknown> = {};
        names.forEach((name, i) => {
            const value = row[i];
            record[name] = typeof value === "bigint" ? Number(value) : value ?? null;
        });
        return record as T;
    });
}
