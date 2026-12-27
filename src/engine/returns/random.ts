import type { AssetClass, Plan, VolatilityId } from "../../schema.ts";
import type { ReturnSeries, YearReturns } from "../types.ts";
import { nominalReturns, plannedInflation } from "./fixed.ts";

/**
 * Used where the plan has no value of its own. Standard deviation per year, for inflation of the yearly surprise.
 * Measured, sources also in src/ui/labels.ts:
 * - Equity: 0.195, log returns of the MSCI World in DM and euros with net dividends, calendar years 1970 to 2024.
 *   Return triangle of Scalable Capital, link in the README. The index data may not be passed on, so it is not in this repo.
 * - Inflation: 0.012, what is left after the persistence below. World Bank via FRED, series FPCPITOTLZGDEU.
 * The others are own assumptions.
 */
export const DEFAULT_VOLATILITY: Record<VolatilityId, number> = {
  "volatility-equity": 0.195,
  "volatility-bonds": 0.06,
  "volatility-cash": 0.01,
  "volatility-property": 0.1,
  "volatility-business": 0.25,
  "volatility-inflation": 0.012,
};

/** Share of an inflation surprise that carries over to the next year. Germany 1960 to 2025: 0.77 (World Bank via FRED, series FPCPITOTLZGDEU). */
export const INFLATION_PERSISTENCE = 0.77;

/** How strongly each class moves with equity markets and with inflation surprises. Own assumptions. */
const LOADINGS: Record<AssetClass, { market: number; inflation: number }> = {
  equity: { market: Math.sqrt(1 - 0.2 ** 2), inflation: -0.2 },
  bonds: { market: 0.2, inflation: -0.4 },
  cash: { market: 0, inflation: 0.4 },
  property: { market: 0.2, inflation: 0 },
  business: { market: 0.5, inflation: 0 },
};
const CLASSES = Object.keys(LOADINGS) as AssetClass[];

/** Correlation of the yearly draws of a class with those of equity or with the inflation surprise. */
export function correlation(c: AssetClass, other: "equity" | "inflation"): number {
  const a = LOADINGS[c];
  return other === "inflation" ? a.inflation : a.market * LOADINGS.equity.market + a.inflation * LOADINGS.equity.inflation;
}

export const volatility = (plan: Plan, id: VolatilityId): number =>
  plan.assumptions.find((a) => a.id === id)?.value ?? DEFAULT_VOLATILITY[id];

/**
 * One random path. The assumption is the median: half of the paths grow faster, half slower.
 * The same seed and run always give the same draws, so that variants of a plan face the same markets.
 */
export function randomReturns(plan: Plan, years: { first: number; last: number }, seed: number, run: number): ReturnSeries {
  const normal = normals(seed, run);
  const sigma = Object.fromEntries(CLASSES.map((c) => [c, volatility(plan, `volatility-${c}`)])) as Record<AssetClass, number>;
  const inflationSigma = volatility(plan, "volatility-inflation");
  const path: YearReturns[] = [];
  let surprise = 0;
  for (let year = years.first; year <= years.last; year++) {
    const zInflation = normal();
    const zMarket = normal();
    surprise = surprise * INFLATION_PERSISTENCE + inflationSigma * zInflation;
    const base = nominalReturns(plan, plannedInflation(plan, year) + surprise);
    for (const c of CLASSES) {
      const { market, inflation } = LOADINGS[c];
      const own = Math.sqrt(Math.max(0, 1 - market ** 2 - inflation ** 2));
      const z = market * zMarket + inflation * zInflation + own * normal();
      base.assets[c] = (1 + base.assets[c]) * Math.exp(sigma[c] * z) - 1;
    }
    path.push(base);
  }
  return (year) => path[year - years.first]!;
}

/** Standard normal numbers from a seeded generator (sfc32 with Box-Muller), because Math.random has no seed. */
export function normals(seed: number, run: number): () => number {
  let a = seed | 0;
  let b = run | 0;
  let c = 0x9e3779b9 | 0;
  let counter = 1;
  const next = () => {
    const t = (((a + b) | 0) + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 2 ** 32;
  };
  // Mix the seed so that neighbouring runs are independent.
  for (let i = 0; i < 15; i++) next();
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const value = spare;
      spare = null;
      return value;
    }
    const radius = Math.sqrt(-2 * Math.log(1 - next()));
    const angle = 2 * Math.PI * next();
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
}
