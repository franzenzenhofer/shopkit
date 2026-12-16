import { describe, expect, it } from "vitest";
import { isKitError } from "../src/errors/index.ts";
import {
  addBusinessDays, amountToFreeShipping, austrianHolidayDates, austrianHolidays, easterSunday, EU_COUNTRIES, isBusinessDay,
  isEuCountry, quoteShipping, zoneOf, zones, type ShippingRule,
} from "../src/shipping/index.ts";

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (isKitError(error)) return error.code;
    throw error;
  }
  return "no error";
};

const rules: readonly ShippingRule[] = [
  { id: "at-light", label: "Parcel up to 2 kg", zones: ["AT"], toGrams: 2000, price: 490, freeFromGross: 5000, deliveryDays: { min: 1, max: 2 } },
  { id: "at-heavy", label: "Parcel 2 kg and more", zones: ["AT"], fromGrams: 2000, price: 790, deliveryDays: { min: 1, max: 3 } },
  { id: "at-express", label: "Express", zones: ["AT", "DE"], price: 1490, deliveryDays: { min: 1, max: 1 } },
  { id: "de", label: "Parcel Germany", zones: ["DE"], price: 690, freeFromGross: 9000, deliveryDays: { min: 2, max: 4 } },
  { id: "eu", label: "EU", zones: ["EU"], toGross: 20_000, price: 1290, deliveryDays: { min: 3, max: 6 } },
];

describe("countries and zones", () => {
  it("lists the 27 EU member states", () => {
    expect(EU_COUNTRIES).toHaveLength(27);
    expect(new Set(EU_COUNTRIES).size).toBe(27);
    expect(isEuCountry("fr")).toBe(true);
    expect(isEuCountry("CH")).toBe(false);
    expect(isEuCountry("GB")).toBe(false);
  });

  it("maps countries to zones in order", () => {
    expect(zones.map((zone) => zone.id)).toEqual(["AT", "DE", "CH", "EU", "WORLD"]);
    expect(zoneOf("at").id).toBe("AT");
    expect(zoneOf("DE").id).toBe("DE");
    expect(zoneOf("CH").id).toBe("CH");
    expect(zoneOf("FR").id).toBe("EU");
    expect(zoneOf("US").id).toBe("WORLD");
  });

  it("rejects bad codes and tables without a catch-all", () => {
    expect(codeOf(() => zoneOf("Austria"))).toBe("shipping_bad_country");
    expect(codeOf(() => zoneOf("US", zones.slice(0, 4)))).toBe("shipping_no_zone");
  });
});

describe("Easter and Austrian holidays", () => {
  it("computes Easter Sunday for known years", () => {
    expect(easterSunday(2024)).toBe("2024-03-31");
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    expect(codeOf(() => easterSunday(1500))).toBe("shipping_bad_year");
  });

  it("matches the published 2026 and 2027 moving holidays", () => {
    const pick = (year: number): Record<string, string> =>
      Object.fromEntries(austrianHolidays(year).map((holiday) => [holiday.name, holiday.date]));
    expect(pick(2026)).toMatchObject({ Ostermontag: "2026-04-06", "Christi Himmelfahrt": "2026-05-14",
      Pfingstmontag: "2026-05-25", Fronleichnam: "2026-06-04" });
    expect(pick(2027)).toMatchObject({ Ostermontag: "2027-03-29", "Christi Himmelfahrt": "2027-05-06",
      Pfingstmontag: "2027-05-17", Fronleichnam: "2027-05-27" });
  });

  it("has 13 holidays per year, sorted, with the fixed ones", () => {
    const list = austrianHolidays(2026);
    expect(list).toHaveLength(13);
    expect(list.map((holiday) => holiday.date)).toEqual([...list.map((holiday) => holiday.date)].sort());
    expect(list.map((holiday) => holiday.date)).toEqual(expect.arrayContaining(["2026-01-01", "2026-05-01", "2026-10-26", "2026-12-25"]));
    expect(austrianHolidayDates(2026, 2027)).toHaveLength(26);
  });
});

describe("business days", () => {
  const holidays = austrianHolidayDates(2026, 2027);

  it("skips weekends", () => {
    const friday = new Date("2026-12-11T10:00:00Z");
    expect(addBusinessDays(friday, 1).toISOString()).toBe("2026-12-14T10:00:00.000Z");
    expect(addBusinessDays(friday, 5).toISOString()).toBe("2026-12-18T10:00:00.000Z");
  });

  it("skips public holidays, also Easter Monday", () => {
    const thursday = new Date("2026-04-02T10:00:00Z");
    expect(addBusinessDays(thursday, 2, { holidays }).toISOString()).toBe("2026-04-07T10:00:00.000Z");
    expect(addBusinessDays(new Date("2026-12-23T11:00:00Z"), 2, { holidays }).toISOString()).toBe("2026-12-28T11:00:00.000Z");
  });

  it("keeps the local wall-clock time across the DST change", () => {
    const beforeChange = new Date("2026-03-27T10:00:00Z");
    expect(addBusinessDays(beforeChange, 1).toISOString()).toBe("2026-03-30T09:00:00.000Z");
  });

  it("uses the time zone to decide the calendar day", () => {
    const lateFriday = new Date("2026-12-11T23:30:00Z");
    expect(addBusinessDays(lateFriday, 1, { timeZone: "Europe/Vienna" }).toISOString()).toBe("2026-12-13T23:30:00.000Z");
    expect(addBusinessDays(lateFriday, 1, { timeZone: "UTC" }).toISOString()).toBe("2026-12-14T23:30:00.000Z");
    expect(addBusinessDays(lateFriday, 1, { timeZone: "Asia/Tokyo" }).toISOString()).toBe("2026-12-13T23:30:00.000Z");
  });

  it("answers isBusinessDay and rejects bad input", () => {
    expect(isBusinessDay(new Date("2026-12-12T10:00:00Z"))).toBe(false);
    expect(isBusinessDay(new Date("2026-12-25T10:00:00Z"), { holidays })).toBe(false);
    expect(isBusinessDay(new Date("2026-12-15T10:00:00Z"), { holidays })).toBe(true);
    expect(codeOf(() => addBusinessDays(new Date(), -1))).toBe("shipping_bad_days");
    expect(codeOf(() => addBusinessDays(new Date(), 1, { timeZone: "Nowhere/City" }))).toBe("shipping_bad_time_zone");
    expect(codeOf(() => addBusinessDays(new Date("nope"), 1))).toBe("shipping_bad_date");
  });
});

describe("quoteShipping", () => {
  it("picks rules by weight and sorts cheapest first", () => {
    const light = quoteShipping({ country: "AT", weightGrams: 1500, orderGross: 3000, rules });
    expect(light.map((option) => [option.ruleId, option.price])).toEqual([["at-light", 490], ["at-express", 1490]]);
    const heavy = quoteShipping({ country: "AT", weightGrams: 2000, orderGross: 3000, rules });
    expect(heavy.map((option) => option.ruleId)).toEqual(["at-heavy", "at-express"]);
  });

  it("applies the free-shipping threshold at exactly the threshold", () => {
    const below = quoteShipping({ country: "AT", weightGrams: 500, orderGross: 4999, rules })[0];
    const at = quoteShipping({ country: "AT", weightGrams: 500, orderGross: 5000, rules })[0];
    expect(below).toMatchObject({ ruleId: "at-light", price: 490, free: false });
    expect(at).toMatchObject({ ruleId: "at-light", price: 0, free: true });
    expect(amountToFreeShipping(3000, 5000)).toBe(2000);
    expect(amountToFreeShipping(6000, 5000)).toBe(0);
  });

  it("limits rules by order value and reports zone and delivery days", () => {
    const [option] = quoteShipping({ country: "fr", weightGrams: 800, orderGross: 19_999, rules });
    expect(option).toMatchObject({ ruleId: "eu", zone: "EU", price: 1290, delivery: { minDays: 3, maxDays: 6 } });
    expect(codeOf(() => quoteShipping({ country: "FR", weightGrams: 800, orderGross: 20_000, rules }))).toBe("shipping_no_option");
  });

  it("gives concrete delivery dates over a holiday weekend", () => {
    const holidays = austrianHolidayDates(2026, 2026);
    const [option] = quoteShipping({ country: "DE", weightGrams: 500, orderGross: 3000, rules: [rules[3] as ShippingRule],
      from: new Date("2026-04-02T10:00:00Z"), holidays });
    expect(option?.delivery).toEqual({ minDays: 2, maxDays: 4, earliest: "2026-04-07", latest: "2026-04-09" });
  });

  it("fails loud on bad input", () => {
    expect(codeOf(() => quoteShipping({ country: "US", weightGrams: 1, orderGross: 100, rules }))).toBe("shipping_no_option");
    expect(codeOf(() => quoteShipping({ country: "AT", weightGrams: 1.5, orderGross: 100, rules }))).toBe("shipping_bad_weight");
    expect(codeOf(() => quoteShipping({ country: "AT", weightGrams: 10, orderGross: 10.5, rules }))).toBe("money_not_cents");
    expect(codeOf(() => quoteShipping({ country: "Austria", weightGrams: 10, orderGross: 100, rules }))).toBe("shipping_bad_country");
  });
});
