import type { AssetClass } from "../schema.ts";

/** Prevents nominal and real amounts from being mixed up by accident. */
export type NominalEuro = number & { readonly __unit?: "nominal" };
export type RealEuro = number & { readonly __unit?: "real" };

export interface YearReturns {
  inflation: number;
  /** Nominal return per asset class. */
  assets: Record<AssetClass, number>;
}

/** Fixed, historical and simulated series share the same shape. */
export type ReturnSeries = (year: number) => YearReturns;
