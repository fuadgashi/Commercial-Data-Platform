/** The classes and the search that the pages of Distributors share. */
export const CARD = "flex min-w-0 flex-col rounded-card border border-border bg-card p-5";
export const TITLE = "text-400 leading-400 font-bold text-emphasis-foreground";
export const NOTE = "text-100 leading-100 text-muted-foreground";
export const HEAD = "text-100 leading-100 font-semibold text-muted-foreground";
export const ROW_BUTTON = "w-full rounded-lg px-2 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring";

/** A short box that scrolls, for a list in a side panel, with its head on top. */
export const LIST_BOX = "max-h-80 overflow-y-auto overscroll-contain rounded-xl bg-muted/60";
export const LIST_HEAD = `sticky top-0 z-10 border-b border-strong-border bg-muted px-3 py-1.5 ${HEAD}`;

/** The text in lower case without the marks on its letters, so "cafe" finds "CAFÉ". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const matches = (name: string | null, search: string) => plain(name ?? "").includes(plain(search.trim()));

/** The order of a table of Distributors: the column and its direction. */
export type Sort<K extends string> = { key: K; descending: boolean };

/** Orders the rows by the column of the sort: numbers with a blank at the bottom, names by the culture. */
export function ordered<T, K extends string>(rows: T[], sort: Sort<K>, value: (row: T, key: K) => string | number | null, culture: string): T[] {
    return [...rows].sort((a, b) => {
        const x = value(a, sort.key), y = value(b, sort.key);
        const order = typeof x === "string" || typeof y === "string" ? String(x ?? "").localeCompare(String(y ?? ""), culture) : (x ?? -Infinity) - (y ?? -Infinity);
        return sort.descending ? -order : order;
    });
}
