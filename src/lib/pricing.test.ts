import { describe, expect, it } from "vitest";
import { FOUNDING, PAID, money, monthsFree, perMonth, periodPrice, proPrice, savingChip } from "./pricing";

describe("money", () => {
  it("drops cents for whole dollars", () => {
    expect(money(12)).toBe("$12");
    expect(money(0)).toBe("$0");
  });
  it("shows two decimals otherwise", () => {
    expect(money(7.5)).toBe("$7.50");
    expect(money(90 / 12)).toBe("$7.50");
    expect(money(100 / 12)).toBe("$8.33");
  });
});

describe("per month and months free", () => {
  it("spreads the yearly price over 12 months", () => {
    expect(perMonth(PAID, "yearly")).toBe(10);
    expect(perMonth(PAID, "monthly")).toBe(12);
    expect(perMonth(FOUNDING, "yearly")).toBe(7.5);
  });
  it("counts the months yearly billing saves", () => {
    expect(monthsFree(PAID)).toBe(2);
    expect(monthsFree(FOUNDING)).toBe(2);
    expect(monthsFree({ monthly: 10, yearly: 110 })).toBe(1);
    expect(savingChip(PAID)).toBe("2 months free");
    expect(savingChip({ monthly: 10, yearly: 110 })).toBe("1 month free");
  });
});

describe("proPrice", () => {
  it("leads with the founding price for the whole period while it's offered, with the regular one to strike through and in the spoken sentence", () => {
    expect(proPrice("yearly", true)).toEqual({
      big: "$90",
      per: "year",
      sub: "Billed yearly. Two months free.",
      was: "$120",
      spoken: "$90 a year, the founding price. The regular price is $120 a year.",
    });
    expect(proPrice("monthly", true)).toEqual({
      big: "$9",
      per: "month",
      sub: "Billed monthly. Cancel any time.",
      was: "$12",
      spoken: "$9 a month, the founding price. The regular price is $12 a month.",
    });
  });
  it("shows the regular price, with nothing struck through, when the founding price is off", () => {
    expect(proPrice("yearly", false)).toEqual({
      big: "$120",
      per: "year",
      sub: "Billed yearly. Two months free.",
      was: null,
      spoken: "$120 a year. Two months free.",
    });
    expect(proPrice("monthly", false)).toEqual({
      big: "$12",
      per: "month",
      sub: "Billed monthly. Cancel any time.",
      was: null,
      spoken: "$12 a month.",
    });
  });
});

describe("periodPrice", () => {
  it("shows the whole period's price", () => {
    expect(periodPrice(FOUNDING, "yearly")).toBe("$90/yr");
    expect(periodPrice(FOUNDING, "monthly")).toBe("$9/mo");
  });
});
