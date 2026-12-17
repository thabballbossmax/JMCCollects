import "server-only";
import { and, desc, eq, sql as dsql } from "drizzle-orm";
import { db, t } from "@/db";
import type { ValuationFlag } from "@/db/schema";

export type InventoryRow = {
  id: string;
  cardId: string;
  name: string;
  setName: string;
  number: string | null;
  game: string;
  variant: string | null;
  language: string;
  imageUrl: string | null;
  kind: "raw" | "graded";
  grader: string | null;
  grade: string | null;
  condition: string;
  gradeKey: string;
  quantity: number;
  unitCost: number | null;
  priceOverride: number | null;
  listedPrice: number | null;
  status: string;
  collection: string | null;
  location: string | null;
  /** value per unit used by the dashboard */
  unitValue: number | null;
  /** value per unit ~7 days ago (or the oldest we have) */
  prevUnitValue: number | null;
  method: string | null;
  flags: ValuationFlag[];
  collectrPrice: number | null;
  valuedAt: string | null;
};

/** Every inventory line of an org with its latest valuation and the one from ~7 days earlier. */
export async function getInventory(orgId: string, opts: { status?: string } = {}): Promise<InventoryRow[]> {
  const status = opts.status ?? "in_stock";
  const rows = await db.execute<InventoryRow>(dsql`
    with latest as (
      select distinct on (card_id, grade_key) card_id, grade_key, value, method, flags, as_of
      from valuations order by card_id, grade_key, as_of desc
    )
    select i.id, i.card_id as "cardId", c.name, c.set_name as "setName", c.number, c.game, c.variant, c.language,
      c.image_url as "imageUrl", i.kind, i.grader, i.grade, i.condition, i.grade_key as "gradeKey", i.quantity,
      i.unit_cost::float as "unitCost", i.price_override::float as "priceOverride", i.listed_price::float as "listedPrice",
      i.status, i.collectr_collection as collection, i.location,
      coalesce(i.price_override, l.value, i.collectr_price)::float as "unitValue",
      coalesce(i.price_override, p7.value, p0.value, i.collectr_price)::float as "prevUnitValue",
      case when i.price_override is not null then 'Manual price' else l.method end as method,
      coalesce(l.flags, '[]'::jsonb) as flags,
      i.collectr_price::float as "collectrPrice",
      l.as_of::text as "valuedAt"
    from items i
    join cards c on c.id = i.card_id
    left join latest l on l.card_id = i.card_id and l.grade_key = i.grade_key
    left join lateral (
      select value from valuations v where v.card_id = i.card_id and v.grade_key = i.grade_key and v.as_of <= l.as_of - 7
      order by v.as_of desc limit 1) p7 on true
    left join lateral (
      select value from valuations v where v.card_id = i.card_id and v.grade_key = i.grade_key
      order by v.as_of asc limit 1) p0 on true
    where i.org_id = ${orgId} and (${status} = 'all' or i.status = ${status})
    order by coalesce(i.price_override, l.value, i.collectr_price, 0) * i.quantity desc
  `);
  return [...rows];
}

export function totals(rows: InventoryRow[]) {
  let value = 0,
    prev = 0,
    cost = 0,
    costedValue = 0,
    units = 0,
    uncosted = 0,
    raw = 0,
    graded = 0;
  for (const r of rows) {
    const v = (r.unitValue ?? 0) * r.quantity;
    value += v;
    prev += (r.prevUnitValue ?? r.unitValue ?? 0) * r.quantity;
    units += r.quantity;
    if (r.kind === "raw") raw += v;
    else graded += v;
    if (r.unitCost != null) {
      cost += r.unitCost * r.quantity;
      costedValue += v;
    } else uncosted += r.quantity;
  }
  return { value, prev, change: value - prev, cost, costedValue, unrealized: costedValue - cost, units, uncosted, raw, graded };
}

export async function getSnapshots(orgId: string, days = 365) {
  return db
    .select()
    .from(t.portfolioSnapshots)
    .where(and(eq(t.portfolioSnapshots.orgId, orgId), dsql`${t.portfolioSnapshots.asOf} >= current_date - ${days}::int`))
    .orderBy(t.portfolioSnapshots.asOf);
}

export async function getSales(orgId: string) {
  return db
    .select({ sale: t.sales, recorder: t.users.name })
    .from(t.sales)
    .leftJoin(t.users, eq(t.users.id, t.sales.recordedBy))
    .where(eq(t.sales.orgId, orgId))
    .orderBy(desc(t.sales.soldAt), desc(t.sales.createdAt));
}

export const saleProfit = (s: typeof t.sales.$inferSelect) =>
  s.costBasis == null ? null : s.salePrice - s.fees - s.shippingCost - s.costBasis;

export async function getLastSync(orgId: string) {
  const [r] = await db
    .select()
    .from(t.syncRuns)
    .where(dsql`${t.syncRuns.orgId} = ${orgId} or ${t.syncRuns.orgId} is null`)
    .orderBy(desc(t.syncRuns.startedAt))
    .limit(1);
  return r ?? null;
}

export const gradeLabel = (r: { kind: string; grader: string | null; grade: string | null; condition: string }) =>
  r.kind === "graded" ? `${r.grader} ${r.grade}` : `Raw ${r.condition}`;
