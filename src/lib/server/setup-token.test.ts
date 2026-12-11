import { describe, expect, it } from "vitest";
import { newToken, normalizeToken } from "./setup-token";

describe("setup token", () => {
  it("looks like XXXX-XXXX-XXXX without look-alike characters", () => {
    for (let i = 0; i < 50; i++) expect(newToken()).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  });
  it("forgives case, spaces and missing dashes", () => {
    expect(normalizeToken(" 7kq2 xr9m 4ftb ")).toBe("7KQ2-XR9M-4FTB");
    expect(normalizeToken("7KQ2XR9M4FTB")).toBe("7KQ2-XR9M-4FTB");
  });
});
