/** Budgets as plain data and actual-versus-budget status. Amounts are whatever integer unit the caller uses. */

export type BudgetLevel = "ok" | "warning" | "breached";

/** A spending cap: `category` names what is measured, `limit` is the most allowed per period. */
export interface Budget {
  readonly id: string;
  readonly category: string;
  readonly period: "day" | "week" | "month";
  readonly limit: number;
}

/** From `at` (share of the limit, 1 = 100 %) the budget is at `level`. The highest matching `at` wins. */
export interface AlertRule {
  readonly level: Exclude<BudgetLevel, "ok">;
  readonly at: number;
}

export const DEFAULT_RULES: readonly AlertRule[] = [{ level: "warning", at: 0.8 }, { level: "breached", at: 1 }];

export interface BudgetStatus {
  readonly budget: Budget;
  readonly actual: number;
  /** actual / limit (0 when the limit is 0 and nothing was spent, Infinity when spent against a 0 limit). */
  readonly used: number;
  readonly remaining: number;
  readonly level: BudgetLevel;
}

/** The level a usage ratio reaches under the rules. */
export const levelFor = (used: number, rules: readonly AlertRule[] = DEFAULT_RULES): BudgetLevel => {
  const hit = [...rules].sort((a, b) => b.at - a.at).find((rule) => used >= rule.at);
  return hit?.level ?? "ok";
};

/** Actual versus budget for one budget: warning from 80 %, breached from 100 % (default rules). */
export const budgetStatus = (budget: Budget, actual: number, rules: readonly AlertRule[] = DEFAULT_RULES): BudgetStatus => {
  const used = budget.limit > 0 ? actual / budget.limit : actual > 0 ? Number.POSITIVE_INFINITY : 0;
  return { budget, actual, used, remaining: budget.limit - actual, level: levelFor(used, rules) };
};

/** Statuses for many budgets; `actuals` maps budget id to the actual of the current period (missing = 0). */
export const evaluateBudgets = (budgets: readonly Budget[], actuals: ReadonlyMap<string, number>,
  rules: readonly AlertRule[] = DEFAULT_RULES): readonly BudgetStatus[] =>
  budgets.map((budget) => budgetStatus(budget, actuals.get(budget.id) ?? 0, rules));

/** One threshold crossing. `key` is unique per budget, period bucket and level, so it can fire only once. */
export interface AlertRecord {
  readonly key: string;
  readonly budgetId: string;
  readonly category: string;
  readonly level: Exclude<BudgetLevel, "ok">;
  readonly bucket: string;
  readonly actual: number;
  readonly limit: number;
  readonly message: string;
}

/**
 * Alerts for statuses at warning or breached whose key is not in `fired`. `bucketOf` names the period bucket a
 * budget is in now (e.g. "2026-12"); a new period therefore alerts again. Store the returned keys as `fired`.
 */
export const newAlerts = (statuses: readonly BudgetStatus[], bucketOf: (status: BudgetStatus) => string,
  fired: ReadonlySet<string>): readonly AlertRecord[] =>
  statuses.flatMap((status) => {
    if (status.level === "ok") return [];
    const bucket = bucketOf(status);
    const key = `${status.budget.id}:${bucket}:${status.level}`;
    if (fired.has(key)) return [];
    const percent = Number.isFinite(status.used) ? `${Math.round(status.used * 100)} %` : "no limit";
    return [{ key, budgetId: status.budget.id, category: status.budget.category, level: status.level, bucket,
      actual: status.actual, limit: status.budget.limit,
      message: `${status.budget.category} is ${status.level} for ${bucket}: ${status.actual} of ${status.budget.limit} (${percent})` }];
  });
