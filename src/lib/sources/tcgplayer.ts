import { getJson, median, sleep } from "./http";

/* tcgcsv.com republishes TCGplayer's own catalog & market prices once a day (~20:00 UTC). */
type TcgcsvPrice = {
  productId: number;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
  marketPrice: number | null;
  directLowPrice: number | null;
  subTypeName: string;
};

const groupCache = new Map<string, Promise<TcgcsvPrice[] | null>>();

async function groupPrices(categoryId: number, groupId: number) {
  const key = `${categoryId}/${groupId}`;
  if (!groupCache.has(key)) {
    groupCache.set(
      key,
      getJson<{ results: TcgcsvPrice[] }>(`https://tcgcsv.com/tcgplayer/${categoryId}/${groupId}/prices`, {
        headers: { "user-agent": "tcg-dashboard/1.0" },
        retries: 2,
      })
        .then((r) => r.results)
        .catch(() => null),
    );
  }
  return groupCache.get(key)!;
}

export type RawMarket = { market: number | null; low: number | null; mid: number | null; source: "tcgcsv" | "tcgplayer" };

function variantMatches(subType: string, variant: string | null) {
  if (!variant) return true;
  return subType.toLowerCase() === variant.toLowerCase();
}

/** TCGplayer market price for one product + printing (Holofoil, Reverse Holofoil, Normal, Foil...). */
export async function getMarketPrice(opts: {
  productId: number;
  categoryId: number | null;
  groupId: number | null;
  variant: string | null;
}): Promise<RawMarket | null> {
  if (opts.categoryId && opts.groupId) {
    const prices = await groupPrices(opts.categoryId, opts.groupId);
    const rows = prices?.filter((p) => p.productId === opts.productId) ?? [];
    const row = rows.find((p) => variantMatches(p.subTypeName, opts.variant)) ?? (rows.length === 1 ? rows[0] : undefined);
    if (row && row.marketPrice != null) {
      return { market: row.marketPrice, low: row.lowPrice, mid: row.midPrice, source: "tcgcsv" };
    }
  }
  // Fallback: TCGplayer's own price points endpoint (covers products tcgcsv doesn't list)
  try {
    const pts = await getJson<{ printingType: string; marketPrice: number | null; listedMedianPrice: number | null }[]>(
      `https://mpapi.tcgplayer.com/v2/product/${opts.productId}/pricepoints`,
      { retries: 2 },
    );
    const wantFoil = opts.variant ? !/^normal$/i.test(opts.variant) : null;
    const row =
      pts.find((p) => p.marketPrice != null && (wantFoil == null || (p.printingType === "Foil") === wantFoil)) ??
      pts.find((p) => p.marketPrice != null);
    if (row) return { market: row.marketPrice, low: null, mid: row.listedMedianPrice, source: "tcgplayer" };
  } catch {
    /* product unknown to TCGplayer */
  }
  return null;
}

export type RecentSale = { price: number; shipping: number; date: string; variant: string; condition: string };

/** Most recent Near Mint, English sales on TCGplayer for a product (TCGplayer returns 5 per page). */
export async function getRecentSales(productId: number, variant: string | null, pages = 2): Promise<RecentSale[]> {
  type Row = { condition: string; variant: string; language: string; purchasePrice: number; shippingPrice: number; orderDate: string };
  const rows: Row[] = [];
  for (let page = 0; page < pages; page++) {
    const res = await getJson<{ data: Row[]; nextPage: string }>(`https://mpapi.tcgplayer.com/v2/product/${productId}/latestsales`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.tcgplayer.com", referer: "https://www.tcgplayer.com/" },
      body: JSON.stringify({ conditions: [1], languages: [1], variants: [], listingType: "All", limit: 25, offset: rows.length }),
      retries: 2,
    });
    await sleep(150);
    rows.push(...(res?.data ?? []));
    if (!res?.data?.length || !res.nextPage) break;
  }
  return rows
    .filter((s) => /near mint/i.test(s.condition) && (!variant || s.variant.toLowerCase() === variant.toLowerCase()))
    .map((s) => ({ price: s.purchasePrice, shipping: s.shippingPrice, date: s.orderDate, variant: s.variant, condition: s.condition }));
}

/** Median of the last N NM sales in the last `days` days. */
export function summarizeSales(sales: RecentSale[], days = 30, take = 10) {
  const cutoff = Date.now() - days * 864e5;
  const recent = sales.filter((s) => new Date(s.date).getTime() >= cutoff).slice(0, take);
  return {
    median: median(recent.map((s) => s.price)),
    count: recent.length,
    low: recent.length ? Math.min(...recent.map((s) => s.price)) : null,
    high: recent.length ? Math.max(...recent.map((s) => s.price)) : null,
    lastSale: sales[0] ?? null,
  };
}
