# analytics

Pure numbers for a shop dashboard: funnel, period buckets, forecast, anomalies, FAQ search, budgets. Data in, results
out, no storage. Timestamps are unix seconds, days are `"YYYY-MM-DD"` keys.

Import: `import { computeFunnel, forecast } from "@franzai/shopkit/analytics";`

## Funnel
`computeFunnel([{ name, count }])` -> steps `{ name, count, rateFromPrevious, rateFromFirst, lost }` (rates 0..1, `undefined`
when the denominator is 0). `describeRate(part, whole)` -> `"12.5 % (25 of 200)"`: rates always travel with counts.
```ts
computeFunnel([{ name: "views", count: 1000 }, { name: "paid", count: 50 }])[1]; // rateFromFirst 0.05, lost 950
```

## Period buckets
`dayKey(unix, timeZone)`, `weekStart(day)` (Monday), `periodKey(day, period)`, `addDays`, `dayRange(from, to)`,
`fillDays(rows, from, to)` (zero-fills gaps), `aggregate(dayValues, "day"|"week"|"month")` -> `{ bucket, value, days }`,
`bucketTimed([{ at, value }], period, timeZone = "UTC")` (timestamps straight into buckets), `periodBounds`, `dayStartUnix`.
```ts
bucketTimed(orders.map((o) => ({ at: o.createdAt, value: o.total })), "week", "Europe/Vienna");
```

## Forecast and anomalies
`forecast(values, horizon)` -> `{ status: "ok", line, points: [{ step, trend, movingAverage, lower, upper }] }`: linear
trend (never below 0) with an approximate 95 % prediction interval; fewer than 7 values returns
`{ status: "not_enough_data", have, needed }`. `findAnomalies(values, threshold = 2.5)` flags z-scores in both directions
(`{ index, value, zScore, direction }`). Also `linearTrend`, `movingAverage`.
```ts
const f = forecast(dailyRevenue, 7); if (f.status === "ok") console.log(f.points[0]);
```

## FAQ search
`searchFaq(entries, query, limit = 3)` over `{ id, question, answer, keywords }`: keyword 3, question 2, answer 1 points,
simple stemming, stop words ignored, best first, score 0 dropped. `tokenize(text)`.
```ts
searchFaq(faq, "when does my delivery arrive")[0]?.entry.answer;
```

## Budgets
`budgetStatus(budget, actual, rules = DEFAULT_RULES)` -> `{ budget, actual, used, remaining, level }`, level `ok` below
80 %, `warning` from 80 %, `breached` from 100 %. `evaluateBudgets(budgets, actualsById)`, `levelFor(used, rules)`.
`newAlerts(statuses, bucketOf, firedKeys)` returns each crossing once per budget, period bucket and level; you store the keys.
```ts
const alerts = newAlerts(evaluateBudgets(budgets, actuals), () => "2026-12", fired);
```
