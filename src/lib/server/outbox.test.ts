import { describe, expect, it } from "vitest";
import { mailDomain } from "./outbox";

describe("mailDomain", () => {
  it("takes the From address's domain, with or without a name", () => {
    expect(mailDomain("Harbor <News@Harbor.App>")).toBe("harbor.app");
    expect(mailDomain("noreply@example.com")).toBe("example.com");
  });
  it("falls back when there's no From yet", () => {
    expect(mailDomain(undefined)).toBe("ductmap.invalid");
    expect(mailDomain("not an address")).toBe("ductmap.invalid");
  });
});
