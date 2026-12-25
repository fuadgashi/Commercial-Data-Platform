/** The moment the model last refreshed, already in the client's local time. */
export const query = `EVALUATE
ROW("last_refresh", MAX(refresh_model[last_refresh_utc]))`;

export interface Freshness {
    last_refresh: unknown;
}
