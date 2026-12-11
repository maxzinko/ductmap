import { describe, expect, it } from "vitest";
import { describeSmtpError } from "./mail";

const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);

describe("describeSmtpError", () => {
  it("names the common failures", () => {
    expect(describeSmtpError(err("connect ECONNREFUSED 10.0.0.1:587", { code: "ECONNREFUSED" })).kind).toBe("refused");
    expect(describeSmtpError(err("getaddrinfo ENOTFOUND smtp.nope.test", { code: "EDNS" })).kind).toBe("not-found");
    expect(describeSmtpError(err("Connection timeout", { code: "ETIMEDOUT" })).kind).toBe("timeout");
    expect(describeSmtpError(err("Invalid login", { code: "EAUTH", responseCode: 535, response: "535 5.7.8 Authentication failed" }))).toEqual({
      kind: "auth",
      reply: "535 5.7.8 Authentication failed",
    });
  });

  it("looks inside an AggregateError (localhost resolves to ::1 and 127.0.0.1)", () => {
    const agg = new AggregateError(
      [err("connect ECONNREFUSED ::1:1", { code: "ECONNREFUSED" }), err("connect ECONNREFUSED 127.0.0.1:1", { code: "ECONNREFUSED" })],
      "",
    );
    Object.assign(agg, { code: "ESOCKET" });
    expect(describeSmtpError(agg)).toEqual({ kind: "refused", reply: "connect ECONNREFUSED ::1:1; connect ECONNREFUSED 127.0.0.1:1" });
  });
});
