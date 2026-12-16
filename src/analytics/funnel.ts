/** Funnel computation: ordered steps with absolute counts and rates. */

export interface FunnelInput {
  readonly name: string;
  readonly count: number;
}

export interface FunnelStep {
  readonly name: string;
  readonly count: number;
  /** Share of the previous step that reached this one (0..1); undefined for the first step or an empty previous step. */
  readonly rateFromPrevious: number | undefined;
  /** Share of the first step that reached this one (0..1); undefined when the first step is empty. */
  readonly rateFromFirst: number | undefined;
  /** Absolute drop-off versus the previous step (previous count minus this count, never negative). */
  readonly lost: number;
}

const ratio = (part: number, whole: number): number | undefined => (whole > 0 ? part / whole : undefined);

/** Turns ordered counts (views, cart adds, checkouts, paid) into steps with rates; counts are kept as given. */
export const computeFunnel = (inputs: readonly FunnelInput[]): readonly FunnelStep[] =>
  inputs.map((input, i) => {
    const previous = inputs[i - 1];
    const first = inputs[0];
    return {
      name: input.name, count: input.count,
      rateFromPrevious: previous === undefined ? undefined : ratio(input.count, previous.count),
      rateFromFirst: i === 0 || first === undefined ? undefined : ratio(input.count, first.count),
      lost: previous === undefined ? 0 : Math.max(0, previous.count - input.count),
    };
  });

/** "12.5 % (25 of 200)" or "n/a (0 of 0)"; the absolute numbers always travel with the rate. */
export const describeRate = (part: number, whole: number, digits = 1): string =>
  whole > 0 ? `${((part / whole) * 100).toFixed(digits)} % (${part} of ${whole})` : `n/a (${part} of ${whole})`;
