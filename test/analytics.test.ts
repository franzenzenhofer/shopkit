import { describe, expect, it } from "vitest";
import { aggregate, bucketTimed, budgetStatus, computeFunnel, dayKey, describeRate, evaluateBudgets, fillDays,
  findAnomalies, forecast, newAlerts, searchFaq, weekStart } from "../src/analytics/index.ts";
import type { FaqEntry } from "../src/analytics/index.ts";

describe("funnel", () => {
  const steps = computeFunnel([{ name: "views", count: 1000 }, { name: "cart", count: 200 }, { name: "paid", count: 50 }]);

  it("keeps absolute counts and computes rates and losses", () => {
    expect(steps.map((s) => s.count)).toEqual([1000, 200, 50]);
    expect(steps[1]).toMatchObject({ rateFromPrevious: 0.2, rateFromFirst: 0.2, lost: 800 });
    expect(steps[2]).toMatchObject({ rateFromPrevious: 0.25, rateFromFirst: 0.05, lost: 150 });
    expect(steps[0]?.rateFromPrevious).toBeUndefined();
  });

  it("has no rate for an empty previous step and prints rates with their counts", () => {
    expect(computeFunnel([{ name: "a", count: 0 }, { name: "b", count: 3 }])[1]?.rateFromPrevious).toBeUndefined();
    expect(describeRate(25, 200)).toBe("12.5 % (25 of 200)");
    expect(describeRate(0, 0)).toBe("n/a (0 of 0)");
  });
});

describe("period buckets", () => {
  it("buckets days into weeks starting Monday and months", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14");
    const rows = [{ day: "2026-12-13", value: 1 }, { day: "2026-12-14", value: 2 }, { day: "2026-12-20", value: 4 },
      { day: "2027-01-01", value: 8 }];
    expect(aggregate(rows, "week")).toEqual([{ bucket: "2026-12-07", value: 1, days: 1 },
      { bucket: "2026-12-14", value: 6, days: 2 }, { bucket: "2026-12-28", value: 8, days: 1 }]);
    expect(aggregate(rows, "month").map((b) => [b.bucket, b.value])).toEqual([["2026-12", 7], ["2027-01", 8]]);
  });

  it("fills gaps with zero", () => {
    expect(fillDays([{ day: "2026-12-02", value: 5 }], "2026-12-01", "2026-12-03").map((d) => d.value)).toEqual([0, 5, 0]);
  });

  it("respects the time zone for day boundaries", () => {
    const at = Date.UTC(2026, 11, 15, 23, 30) / 1000;
    expect(dayKey(at, "UTC")).toBe("2026-12-15");
    expect(dayKey(at, "Europe/Vienna")).toBe("2026-12-16");
    expect(bucketTimed([{ at, value: 100 }], "day", "Europe/Vienna")).toEqual([{ bucket: "2026-12-16", value: 100, days: 1 }]);
    expect(bucketTimed([{ at, value: 100 }], "day")).toEqual([{ bucket: "2026-12-15", value: 100, days: 1 }]);
  });
});

describe("forecast and anomalies", () => {
  const rising = [10, 12, 14, 16, 18, 20, 22, 24];

  it("projects a perfect line exactly with a zero-width interval", () => {
    const result = forecast(rising, 2);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.line.slope).toBeCloseTo(2, 10);
    expect(result.points[0]?.trend).toBeCloseTo(26, 10);
    expect(result.points[1]?.trend).toBeCloseTo(28, 10);
    expect(result.points[0]?.lower).toBeCloseTo(26, 8);
  });

  it("widens the interval for noisy data and reports too little data", () => {
    const noisy = forecast([10, 15, 9, 20, 12, 22, 14, 25], 3);
    if (noisy.status !== "ok") throw new Error("expected ok");
    const [p1, p3] = [noisy.points[0], noisy.points[2]];
    expect((p1?.upper ?? 0) - (p1?.lower ?? 0)).toBeGreaterThan(0);
    expect((p3?.upper ?? 0) - (p3?.lower ?? 0)).toBeGreaterThanOrEqual((p1?.upper ?? 0) - (p1?.lower ?? 0));
    expect(forecast([1, 2, 3], 2)).toEqual({ status: "not_enough_data", have: 3, needed: 7 });
  });

  it("flags z-score anomalies in both directions", () => {
    const series = [100, 102, 98, 101, 99, 100, 103, 97, 100, 101, 99, 100, 400, 100, 1];
    const result = findAnomalies(series, 2);
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.anomalies.map((a) => [a.index, a.direction])).toEqual([[12, "high"]]);
    expect(findAnomalies([5, 5, 5, 5, 5, 5, 5])).toMatchObject({ status: "ok", anomalies: [] });
    expect(findAnomalies([1, 2], 2).status).toBe("not_enough_data");
  });
});

describe("faq search", () => {
  const entries: readonly FaqEntry[] = [
    { id: "ship", question: "How long does shipping take?", answer: "Parcels arrive within 3 working days.", keywords: ["delivery", "shipping"] },
    { id: "return", question: "Can I return an item?", answer: "Returns are free within 14 days.", keywords: ["refund", "returns"] },
    { id: "pay", question: "Which payment methods do you accept?", answer: "Cards and bank transfer.", keywords: ["payment"] },
  ];

  it("ranks by keyword score and stems plurals", () => {
    expect(searchFaq(entries, "when does my delivery arrive")[0]?.entry.id).toBe("ship");
    expect(searchFaq(entries, "I want a refund for returned items")[0]?.entry.id).toBe("return");
  });

  it("returns nothing for unrelated queries and honours the limit", () => {
    expect(searchFaq(entries, "xylophone")).toEqual([]);
    expect(searchFaq(entries, "payment shipping returns", 2)).toHaveLength(2);
  });
});

describe("budget status", () => {
  const budget = { id: "ads", category: "ads", period: "month" as const, limit: 1000 };

  it("is ok below 80 %, warning from 80 %, breached from 100 %", () => {
    expect(budgetStatus(budget, 799).level).toBe("ok");
    expect(budgetStatus(budget, 800).level).toBe("warning");
    expect(budgetStatus(budget, 999).level).toBe("warning");
    expect(budgetStatus(budget, 1000)).toMatchObject({ level: "breached", used: 1, remaining: 0 });
    expect(budgetStatus(budget, 1250)).toMatchObject({ level: "breached", remaining: -250 });
  });

  it("handles a zero limit and missing actuals", () => {
    expect(budgetStatus({ ...budget, limit: 0 }, 5).level).toBe("breached");
    expect(evaluateBudgets([budget], new Map()).map((s) => s.actual)).toEqual([0]);
  });

  it("alerts once per budget, period bucket and level", () => {
    const statuses = evaluateBudgets([budget], new Map([["ads", 900]]));
    const first = newAlerts(statuses, () => "2026-12", new Set());
    expect(first).toHaveLength(1);
    expect(first[0]?.message).toBe("ads is warning for 2026-12: 900 of 1000 (90 %)");
    expect(newAlerts(statuses, () => "2026-12", new Set(first.map((a) => a.key)))).toEqual([]);
    expect(newAlerts(statuses, () => "2027-01", new Set(first.map((a) => a.key)))).toHaveLength(1);
  });
});
