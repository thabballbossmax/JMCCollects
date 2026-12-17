import type { ValuationFlag } from "@/db/schema";

/*
 * Pricing rules
 *
 * SLABS: Komp is the primary price. Alt and Card Ladder are cross-checks.
 *   - Komp present: use Komp.
 *       If Alt/Card Ladder all disagree with Komp by more than the tolerance -> flag "komp_outlier".
 *       If that happens AND Komp is based on fewer than 3 sales -> use the median of the others instead.
 *       Fewer than 3 Komp sales in 90 days -> flag "low_sales".
 *   - No Komp: median of Alt/Card Ladder, flag "no_komp".
 *   - Nothing: Collectr's price, flag "no_slab_data".
 *
 * RAW (Near Mint unless told otherwise): blend TCGplayer market price with recent NM sales.
 *   - Market + at least 3 recent sales: average of market and median recent sale.
 *     Flag "raw_divergence" when they differ by more than the tolerance.
 *   - Only market: market.  Only sales: median sale.  Neither: Collectr's price ("no_raw_data").
 */

export type Valuation = { value: number | null; method: string; flags: ValuationFlag[] };

export type SlabInputs = {
  komp?: { value: number | null; sales90: number; stale?: boolean } | null;
  alt?: number | null;
  cardladder?: number | null;
  collectr?: number | null;
};

const pos = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
const med = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round = (x: number) => Math.round(x * 100) / 100;

export function valueSlab(i: SlabInputs, tolerancePct = 25): Valuation {
  const tol = tolerancePct / 100;
  const others: { name: string; v: number }[] = [];
  if (pos(i.alt)) others.push({ name: "Alt", v: i.alt });
  if (pos(i.cardladder)) others.push({ name: "Card Ladder", v: i.cardladder });
  const komp = i.komp && pos(i.komp.value) ? i.komp : null;

  if (komp) {
    const flags: ValuationFlag[] = [];
    const k = komp.value!;
    const fewSales = komp.sales90 < 3;
    if (fewSales) flags.push("low_sales");
    const outlier = others.length > 0 && others.every((o) => Math.abs(k - o.v) / o.v > tol);
    if (outlier) {
      flags.push("komp_outlier");
      if (fewSales) {
        return {
          value: round(med(others.map((o) => o.v))),
          method: `Median of ${others.map((o) => o.name).join(" & ")} (Komp off by >${tolerancePct}% on ${komp.sales90} sale${komp.sales90 === 1 ? "" : "s"})`,
          flags,
        };
      }
    }
    // Thin Komp data and nothing to cross-check against: sanity-check against Collectr.
    if (fewSales && !others.length && pos(i.collectr) && Math.abs(k - i.collectr) / i.collectr > tol) {
      return {
        value: round(i.collectr),
        method: `Collectr (Komp's ${komp.sales90} sale${komp.sales90 === 1 ? "" : "s"} at $${Math.round(k)} looked off)`,
        flags: [...flags, "komp_outlier", "fallback_collectr"],
      };
    }
    return { value: round(k), method: komp.stale ? "Komp (last 12 months)" : "Komp", flags };
  }
  if (others.length) {
    return { value: round(med(others.map((o) => o.v))), method: `No Komp data - median of ${others.map((o) => o.name).join(" & ")}`, flags: ["no_komp"] };
  }
  if (pos(i.collectr)) return { value: round(i.collectr), method: "Collectr (no slab comps found)", flags: ["no_slab_data", "fallback_collectr"] };
  return { value: null, method: "No price found", flags: ["no_slab_data"] };
}

export type RawInputs = {
  market?: number | null;
  recentMedian?: number | null;
  recentCount?: number;
  collectr?: number | null;
};

export function valueRaw(i: RawInputs, tolerancePct = 20): Valuation {
  const tol = tolerancePct / 100;
  const n = i.recentCount ?? 0;
  const market = pos(i.market) ? i.market : null;
  const recent = pos(i.recentMedian) ? i.recentMedian : null;
  if (market && recent && n >= 3) {
    const flags: ValuationFlag[] = Math.abs(recent - market) / market > tol ? ["raw_divergence"] : [];
    return { value: round((market + recent) / 2), method: `Avg of TCGplayer market & median of ${n} recent NM sales`, flags };
  }
  if (market) return { value: round(market), method: "TCGplayer market price", flags: [] };
  if (recent) return { value: round(recent), method: `Median of ${n} recent NM sale${n === 1 ? "" : "s"}`, flags: [] };
  if (pos(i.collectr)) return { value: round(i.collectr), method: "Collectr (no TCGplayer data)", flags: ["no_raw_data", "fallback_collectr"] };
  return { value: null, method: "No price found", flags: ["no_raw_data"] };
}

export const FLAG_LABELS: Record<ValuationFlag, string> = {
  no_komp: "Not found on Komp",
  komp_outlier: "Komp disagrees with Alt/Card Ladder",
  low_sales: "Few recent sales",
  no_slab_data: "No graded comps found",
  raw_divergence: "Recent sales far from market",
  no_raw_data: "No TCGplayer price",
  fallback_collectr: "Using Collectr's price",
};

/** Flags that mean a person should look at the card */
export const REVIEW_FLAGS: ValuationFlag[] = ["komp_outlier", "no_komp", "no_slab_data", "raw_divergence", "no_raw_data"];
