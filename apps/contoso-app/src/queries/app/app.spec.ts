import { describe, expect, it } from "vitest";

import { query as freshness } from "./freshness";
import { query as viewer } from "./viewer";

describe("viewer", () => {
    it("reads the privilege and the language of the signed-in user from the model", () => {
        expect(viewer).toContain("\"privilege\", [User Privilege]");
        expect(viewer).toContain("\"culture\", [User Culture]");
    });

    it("reads no figure before the privilege is known", () => {
        expect(viewer.match(/\[[^\]]+\]/g)).toEqual(["[User Privilege]", "[User Culture]"]);
    });
});

describe("freshness", () => {
    it("reads the last refresh of the model", () => {
        expect(freshness).toContain("\"last_refresh\", MAX(refresh_model[last_refresh_utc])");
    });
});
