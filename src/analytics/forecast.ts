/** Linear-trend and moving-average forecast with a simple prediction interval, plus z-score anomalies. */

export const MIN_FORECAST_POINTS = 7;
export const MIN_ANOMALY_POINTS = 7;
const Z_95 = 1.96;
const MA_WINDOW = 7;

export interface TrendLine {
  readonly slope: number;
  readonly intercept: number;
  /** Standard deviation of the residuals (n - 2 degrees of freedom). */
  readonly residualSd: number;
  readonly n: number;
  readonly meanX: number;
  readonly sxx: number;
}

export interface ForecastPoint {
  /** 1 = the first period after the series. */
  readonly step: number;
  /** Linear trend projection, never below 0. */
  readonly trend: number;
  /** Mean of the last 7 values, flat baseline. */
  readonly movingAverage: number;
  readonly lower: number;
  readonly upper: number;
}

export type ForecastResult =
  | { readonly status: "ok"; readonly line: TrendLine; readonly points: readonly ForecastPoint[] }
  | { readonly status: "not_enough_data"; readonly have: number; readonly needed: number };

const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / (values.length || 1);

/** Ordinary least squares of value on index 0..n-1. */
export const linearTrend = (values: readonly number[]): TrendLine => {
  const n = values.length;
  const meanX = (n - 1) / 2;
  const meanY = mean(values);
  const sxx = values.reduce((s, _, x) => s + (x - meanX) ** 2, 0);
  const sxy = values.reduce((s, y, x) => s + (x - meanX) * (y - meanY), 0);
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = meanY - slope * meanX;
  const sse = values.reduce((s, y, x) => s + (y - (intercept + slope * x)) ** 2, 0);
  return { slope, intercept, residualSd: n > 2 ? Math.sqrt(sse / (n - 2)) : 0, n, meanX, sxx };
};

/** Trailing moving average; entries before a full window average what is available. */
export const movingAverage = (values: readonly number[], window = MA_WINDOW): readonly number[] =>
  values.map((_, i) => mean(values.slice(Math.max(0, i - window + 1), i + 1)));

/**
 * Forecasts `horizon` periods ahead: the linear trend (clamped at 0) with an approximate 95 % prediction interval,
 * and the flat 7-period moving average as a baseline. Fewer than 7 values returns "not_enough_data".
 */
export const forecast = (values: readonly number[], horizon: number): ForecastResult => {
  if (values.length < MIN_FORECAST_POINTS) return { status: "not_enough_data", have: values.length, needed: MIN_FORECAST_POINTS };
  const line = linearTrend(values);
  const baseline = mean(values.slice(-MA_WINDOW));
  const points = Array.from({ length: horizon }, (_, i) => {
    const x = line.n + i;
    const trend = Math.max(0, line.intercept + line.slope * x);
    const spread = Z_95 * line.residualSd * Math.sqrt(1 + 1 / line.n + (x - line.meanX) ** 2 / line.sxx);
    return { step: i + 1, trend, movingAverage: baseline, lower: Math.max(0, trend - spread), upper: trend + spread };
  });
  return { status: "ok", line, points };
};

export interface Anomaly {
  readonly index: number;
  readonly value: number;
  readonly zScore: number;
  readonly direction: "high" | "low";
}

export type AnomalyResult =
  | { readonly status: "ok"; readonly mean: number; readonly sd: number; readonly anomalies: readonly Anomaly[] }
  | { readonly status: "not_enough_data"; readonly have: number; readonly needed: number };

/** Flags values whose z-score (against the whole series) is at least `threshold` in either direction. */
export const findAnomalies = (values: readonly number[], threshold = 2.5): AnomalyResult => {
  if (values.length < MIN_ANOMALY_POINTS) return { status: "not_enough_data", have: values.length, needed: MIN_ANOMALY_POINTS };
  const m = mean(values);
  const sd = Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
  if (sd === 0) return { status: "ok", mean: m, sd, anomalies: [] };
  const anomalies = values.flatMap((value, index) => {
    const zScore = (value - m) / sd;
    return Math.abs(zScore) >= threshold ? [{ index, value, zScore, direction: zScore > 0 ? "high" as const : "low" as const }] : [];
  });
  return { status: "ok", mean: m, sd, anomalies };
};
