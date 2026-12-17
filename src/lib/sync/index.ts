import { and, eq, inArray, isNotNull, sql as dsql } from "drizzle-orm";
import { db, t } from "@/db";
import type { MatchCandidate, PriceSource } from "@/db/schema";
import * as collectr from "@/lib/sources/collectr";
import * as komp from "@/lib/sources/komp";
import * as alt from "@/lib/sources/alt";
import * as tcgplayer from "@/lib/sources/tcgplayer";
import * as cardladder from "@/lib/sources/cardladder";
import { isJapaneseCard, type CardIdentity } from "@/lib/sources/match";
import { mapLimit } from "@/lib/sources/http";
import { valueRaw, valueSlab } from "@/lib/pricing";

export const today = () => new Date().toISOString().slice(0, 10);

type Logger = (msg: string) => void;

/* ------------------------------------------------------------------ */
/* 1. Collectr import                                                  */
/* ------------------------------------------------------------------ */

export async function importCollectr(orgId: string, log: Logger) {
  const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, orgId));
  const handleInput = org?.settings.collectrHandle;
  if (!handleInput) {
    log("No Collectr showcase set for this org - skipping import.");
    return { imported: 0, removed: 0 };
  }
  const handle = await collectr.resolveHandle(handleInput);
  const info = await collectr.getShowcaseInfo(handle);
  const grades = await collectr.getGradeScales();
  const wanted = org.settings.collectrCollections?.length
    ? info.collections.filter((c) => org.settings.collectrCollections!.includes(c.id))
    : info.collections;
  log(`Collectr @${handle}: ${wanted.map((c) => c.name).join(", ")}`);

  const now = new Date();
  const seen = new Set<string>();
  let imported = 0;

  for (const coll of wanted) {
    const products = (await collectr.getCollectionProducts(handle, coll.id)).filter((p) => p.is_card !== false);
    log(`  ${coll.name}: ${products.length} lines`);
    for (const p of products) {
      const card = await upsertCard(p);
      const g = p.grade_id ? grades.get(String(p.grade_id)) : undefined;
      const graded = !!g;
      const grader = g?.company_symbol ?? null;
      const grade = g ? String(Number(g.grade_value)) : null;
      const condition = p.card_condition || "NM";
      const gradeKey = graded ? `${grader}:${grade}` : `RAW:${condition}`;
      const qty = Number(p.quantity) || 1;
      const collectrKey = `${coll.id}|${p.product_id}|${graded ? `g${p.grade_id}` : condition}`;
      seen.add(collectrKey);
      const price = Number(p.price_override ?? p.market_price) || null;

      const [existing] = await db
        .select()
        .from(t.items)
        .where(and(eq(t.items.orgId, orgId), eq(t.items.collectrKey, collectrKey)));
      if (!existing) {
        await db.insert(t.items).values({
          orgId,
          cardId: card.id,
          kind: graded ? "graded" : "raw",
          grader,
          grade,
          condition,
          gradeKey,
          quantity: qty,
          lastCollectrQty: qty,
          source: "collectr",
          collectrCollection: coll.name,
          collectrKey,
          collectrPrice: price,
          lastSeenInCollectr: now,
        });
        imported++;
      } else {
        // Apply Collectr's quantity change as a delta so sales recorded here aren't undone.
        const delta = qty - (existing.lastCollectrQty ?? existing.quantity);
        const quantity = Math.max(0, existing.quantity + delta);
        await db
          .update(t.items)
          .set({
            quantity,
            lastCollectrQty: qty,
            collectrCollection: coll.name,
            collectrPrice: price,
            lastSeenInCollectr: now,
            status: quantity > 0 ? "in_stock" : existing.status === "removed" ? "in_stock" : existing.status,
            updatedAt: now,
          })
          .where(eq(t.items.id, existing.id));
      }
    }
  }

  // Lines that disappeared from Collectr: keep them, mark "removed" so someone can record the sale.
  const stale = await db
    .select({ id: t.items.id, key: t.items.collectrKey })
    .from(t.items)
    .where(and(eq(t.items.orgId, orgId), eq(t.items.source, "collectr"), eq(t.items.status, "in_stock"), isNotNull(t.items.collectrKey)));
  const gone = stale.filter((s) => !seen.has(s.key!) && wanted.some((c) => s.key!.startsWith(c.id + "|")));
  if (gone.length) {
    await db.update(t.items).set({ status: "removed", updatedAt: now }).where(inArray(t.items.id, gone.map((g) => g.id)));
  }
  log(`  ${imported} new lines, ${gone.length} no longer in Collectr`);
  return { imported, removed: gone.length };
}

async function upsertCard(p: collectr.CollectrProduct) {
  const jp = isJapaneseCard(p.product_name, p.catalog_group, p.product_id);
  const pid = Number(p.product_id);
  const values = {
    collectrProductId: p.product_id,
    tcgplayerProductId: !jp && pid < 10_000_000 ? pid : null,
    tcgplayerCategoryId: Number(p.web_slug_category) || null,
    tcgplayerGroupId: Number(p.catalog_group_id) < 1_000_000 ? Number(p.catalog_group_id) : null,
    game: p.catalog_category_name,
    setName: p.catalog_group,
    name: p.product_name.trim(),
    number: p.card_number,
    rarity: p.rarity,
    variant: p.product_sub_type,
    language: jp ? "JP" : "EN",
    imageUrl: p.image_url?.replace(/width=\d+/, "width=400") ?? null,
  };
  const [row] = await db
    .insert(t.cards)
    .values(values)
    .onConflictDoUpdate({ target: t.cards.collectrProductId, set: { ...values } })
    .returning();
  return row;
}

/* ------------------------------------------------------------------ */
/* 2. Prices                                                           */
/* ------------------------------------------------------------------ */

type Card = typeof t.cards.$inferSelect;

const identity = (c: Card): CardIdentity => ({
  name: c.name,
  number: c.number,
  setName: c.setName,
  game: c.game,
  language: c.language === "JP" ? "JP" : "EN",
  variant: c.variant,
});

async function saveQuote(q: {
  cardId: string;
  gradeKey: string;
  source: PriceSource;
  price: number | null;
  low?: number | null;
  high?: number | null;
  sampleSize?: number | null;
  details?: Record<string, unknown>;
}) {
  const row = { ...q, asOf: today(), details: q.details ?? {}, fetchedAt: new Date() };
  await db
    .insert(t.priceQuotes)
    .values(row)
    .onConflictDoUpdate({
      target: [t.priceQuotes.cardId, t.priceQuotes.gradeKey, t.priceQuotes.source, t.priceQuotes.asOf],
      set: { price: row.price, low: row.low, high: row.high, sampleSize: row.sampleSize, details: row.details, fetchedAt: row.fetchedAt },
    });
}

const MATCH_TTL_DAYS = 14;

/** Cached match lookup: re-search when there is no match yet and the last search is older than the TTL. */
async function getMatch(
  card: Card,
  source: "komp" | "alt",
  find: (c: CardIdentity) => Promise<{ best: MatchCandidate | null; candidates: MatchCandidate[] }>,
) {
  const [m] = await db.select().from(t.cardMatches).where(and(eq(t.cardMatches.cardId, card.id), eq(t.cardMatches.source, source)));
  const fresh = m && (m.externalKey || Date.now() - m.updatedAt.getTime() < MATCH_TTL_DAYS * 864e5);
  if (m && (m.matchedBy === "manual" || fresh)) return m.externalKey;
  const r = await find(identity(card));
  const row = {
    cardId: card.id,
    source,
    externalKey: r.best?.key ?? null,
    label: r.best?.label ?? null,
    confidence: r.best?.score ?? null,
    matchedBy: "auto" as const,
    candidates: r.candidates,
    updatedAt: new Date(),
  };
  await db.insert(t.cardMatches).values(row).onConflictDoUpdate({ target: [t.cardMatches.cardId, t.cardMatches.source], set: row });
  return row.externalKey;
}

type Pair = { card: Card; gradeKey: string; collectrPrice: number | null };

/** Price every card+grade that some org currently holds (or only one org's, if given). */
export async function priceAll(log: Logger, orgId?: string, cardIds?: string[]) {
  const where = and(
    inArray(t.items.status, ["in_stock", "removed"]),
    orgId ? eq(t.items.orgId, orgId) : undefined,
    cardIds?.length ? inArray(t.items.cardId, cardIds) : undefined,
  );
  const rows = await db
    .select({ card: t.cards, gradeKey: t.items.gradeKey, collectrPrice: t.items.collectrPrice })
    .from(t.items)
    .innerJoin(t.cards, eq(t.cards.id, t.items.cardId))
    .where(where);
  const pairs = new Map<string, Pair>();
  for (const r of rows) pairs.set(`${r.card.id}|${r.gradeKey}`, r);
  const all = [...pairs.values()];
  const slabs = all.filter((p) => !p.gradeKey.startsWith("RAW:"));
  const raws = all.filter((p) => p.gradeKey.startsWith("RAW:"));
  log(`Pricing ${slabs.length} slab grades and ${raws.length} raw cards`);

  const orgSettings = orgId ? (await db.select().from(t.orgs).where(eq(t.orgs.id, orgId)))[0]?.settings : undefined;
  const stats = { slabs: slabs.length, raws: raws.length, komp: 0, alt: 0, cardladder: 0, tcgplayer: 0, errors: 0 };

  /* ---- Slabs ---- */
  const kompKeys = new Map<string, string | null>();
  await mapLimit(slabs, 3, async (p) => {
    try {
      kompKeys.set(p.card.id, await getMatch(p.card, "komp", komp.matchCard));
    } catch (e) {
      stats.errors++;
      log(`  Komp match failed for ${p.card.name}: ${String(e).slice(0, 120)}`);
    }
  });
  const kreqs = slabs
    .filter((p) => kompKeys.get(p.card.id))
    .map((p) => ({ comboKey: kompKeys.get(p.card.id)!, grade: p.gradeKey.split(":")[1] }));
  const kvals = new Map<string, komp.KompValue & { stale?: boolean }>();
  try {
    for (const v of await komp.getValues(kreqs, 90)) kvals.set(`${v.comboKey}|${v.grade}`, v);
    // Rarely-sold cards: look back 12 months
    const missing = kreqs.filter((r) => !kvals.get(`${r.comboKey}|${r.grade}`)?.value);
    if (missing.length) for (const v of await komp.getValues(missing, 365)) if (v.value) kvals.set(`${v.comboKey}|${v.grade}`, { ...v, stale: true });
  } catch (e) {
    stats.errors++;
    log(`  Komp prices failed: ${String(e).slice(0, 200)}`);
  }

  const cl = await cardladder.createClient(log);

  await mapLimit(slabs, 3, async (p) => {
    const [grader, grade] = p.gradeKey.split(":");
    try {
      const key = kompKeys.get(p.card.id);
      const kv = key ? kvals.get(`${key}|${grade}`) : undefined;
      if (kv?.value) stats.komp++;
      await saveQuote({
        cardId: p.card.id,
        gradeKey: p.gradeKey,
        source: "komp",
        price: kv?.value ?? null,
        sampleSize: kv?.sales90 ?? 0,
        details: kv
          ? { comboKey: kv.comboKey, sales30: kv.sales30, previous: kv.previous, windowDays: kv.stale ? 365 : 90, points: kv.points.slice(-120) }
          : { comboKey: key ?? null },
      });

      let altValue: number | null = null;
      const altId = await getMatch(p.card, "alt", alt.matchCard).catch(() => null);
      if (altId) {
        const av = await alt.getValue(altId, grader, grade).catch(() => null);
        altValue = av?.value ?? null;
        if (altValue) stats.alt++;
        await saveQuote({ cardId: p.card.id, gradeKey: p.gradeKey, source: "alt", price: altValue, low: av?.low, high: av?.high, details: { assetId: altId, confidence: av?.confidence ?? null } });
      }

      let clValue: number | null = null;
      if (cl) {
        const r = await cl.value(identity(p.card), grader, grade).catch((e) => {
          log(`  Card Ladder failed for ${p.card.name}: ${String(e).slice(0, 100)}`);
          return null;
        });
        clValue = r?.value ?? null;
        if (clValue) stats.cardladder++;
        if (r) await saveQuote({ cardId: p.card.id, gradeKey: p.gradeKey, source: "cardladder", price: clValue, sampleSize: r.sales ?? null, details: r.details ?? {} });
      }

      if (p.collectrPrice) await saveQuote({ cardId: p.card.id, gradeKey: p.gradeKey, source: "collectr", price: p.collectrPrice });

      const v = valueSlab(
        { komp: kv ? { value: kv.value, sales90: kv.sales90, stale: kv.stale } : null, alt: altValue, cardladder: clValue, collectr: p.collectrPrice },
        orgSettings?.slabTolerancePct ?? 25,
      );
      await saveValuation(p.card.id, p.gradeKey, v);
    } catch (e) {
      stats.errors++;
      log(`  Slab pricing failed for ${p.card.name} ${p.gradeKey}: ${String(e).slice(0, 160)}`);
    }
  });
  await cl?.close();

  /* ---- Raw ---- */
  await mapLimit(raws, 4, async (p) => {
    try {
      let market: tcgplayer.RawMarket | null = null;
      let summary: ReturnType<typeof tcgplayer.summarizeSales> | null = null;
      if (p.card.tcgplayerProductId) {
        market = await tcgplayer.getMarketPrice({
          productId: p.card.tcgplayerProductId,
          categoryId: p.card.tcgplayerCategoryId,
          groupId: p.card.tcgplayerGroupId,
          variant: p.card.variant,
        });
        const sales = await tcgplayer.getRecentSales(p.card.tcgplayerProductId, p.card.variant).catch(() => []);
        summary = tcgplayer.summarizeSales(sales);
        if (market?.market) stats.tcgplayer++;
        await saveQuote({ cardId: p.card.id, gradeKey: p.gradeKey, source: "tcgplayer_market", price: market?.market ?? null, low: market?.low, details: { via: market?.source ?? null, mid: market?.mid ?? null } });
        await saveQuote({
          cardId: p.card.id,
          gradeKey: p.gradeKey,
          source: "tcgplayer_sales",
          price: summary.median,
          low: summary.low,
          high: summary.high,
          sampleSize: summary.count,
          details: { sales: sales.slice(0, 10) },
        });
      }
      if (p.collectrPrice) await saveQuote({ cardId: p.card.id, gradeKey: p.gradeKey, source: "collectr", price: p.collectrPrice });
      const v = valueRaw(
        { market: market?.market, recentMedian: summary?.median, recentCount: summary?.count ?? 0, collectr: p.collectrPrice },
        orgSettings?.rawTolerancePct ?? 20,
      );
      await saveValuation(p.card.id, p.gradeKey, v);
    } catch (e) {
      stats.errors++;
      log(`  Raw pricing failed for ${p.card.name}: ${String(e).slice(0, 160)}`);
    }
  });

  return stats;
}

async function saveValuation(cardId: string, gradeKey: string, v: ReturnType<typeof valueSlab>) {
  const row = { cardId, gradeKey, asOf: today(), value: v.value, method: v.method, flags: v.flags };
  await db
    .insert(t.valuations)
    .values(row)
    .onConflictDoUpdate({ target: [t.valuations.cardId, t.valuations.gradeKey, t.valuations.asOf], set: { value: row.value, method: row.method, flags: row.flags } });
}

/* ------------------------------------------------------------------ */
/* 3. Daily snapshot                                                   */
/* ------------------------------------------------------------------ */

export async function snapshot(orgId: string) {
  const [r] = await db.execute<{ total: number; raw: number; graded: number; cost: number | null; n: number }>(dsql`
    with latest as (
      select distinct on (card_id, grade_key) card_id, grade_key, value
      from valuations order by card_id, grade_key, as_of desc
    )
    select
      coalesce(sum(coalesce(i.price_override, l.value, i.collectr_price, 0) * i.quantity), 0)::float as total,
      coalesce(sum(case when i.kind = 'raw' then coalesce(i.price_override, l.value, i.collectr_price, 0) * i.quantity end), 0)::float as raw,
      coalesce(sum(case when i.kind = 'graded' then coalesce(i.price_override, l.value, i.collectr_price, 0) * i.quantity end), 0)::float as graded,
      sum(i.unit_cost * i.quantity)::float as cost,
      coalesce(sum(i.quantity), 0)::int as n
    from items i left join latest l on l.card_id = i.card_id and l.grade_key = i.grade_key
    where i.org_id = ${orgId} and i.status = 'in_stock'
  `);
  const row = { orgId, asOf: today(), totalValue: r.total, rawValue: r.raw, gradedValue: r.graded, totalCost: r.cost, itemCount: r.n };
  await db
    .insert(t.portfolioSnapshots)
    .values(row)
    .onConflictDoUpdate({ target: [t.portfolioSnapshots.orgId, t.portfolioSnapshots.asOf], set: row });
  return row;
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                       */
/* ------------------------------------------------------------------ */

export async function runSync(opts: { orgId?: string; skipImport?: boolean } = {}) {
  const lines: string[] = [];
  const log: Logger = (m) => {
    const line = `${new Date().toISOString().slice(11, 19)} ${m}`;
    lines.push(line);
    console.log(line);
  };
  const [run] = await db.insert(t.syncRuns).values({ orgId: opts.orgId ?? null }).returning();
  const orgs = opts.orgId ? await db.select().from(t.orgs).where(eq(t.orgs.id, opts.orgId)) : await db.select().from(t.orgs);
  let status: "ok" | "partial" | "failed" = "ok";
  const stats: Record<string, number | string> = {};
  try {
    if (!opts.skipImport) {
      for (const org of orgs) {
        try {
          const r = await importCollectr(org.id, log);
          stats.imported = Number(stats.imported ?? 0) + r.imported;
          stats.removed = Number(stats.removed ?? 0) + r.removed;
        } catch (e) {
          status = "partial";
          log(`Collectr import failed for ${org.name}: ${String(e).slice(0, 300)}`);
        }
      }
    }
    Object.assign(stats, await priceAll(log, opts.orgId));
    if (Number(stats.errors) > 0) status = "partial";
    for (const org of orgs) {
      const s = await snapshot(org.id);
      log(`${org.name}: ${s.itemCount} cards worth $${Math.round(s.totalValue).toLocaleString("en-US")}`);
    }
  } catch (e) {
    status = "failed";
    log(`Sync failed: ${String(e)}`);
  }
  await db.update(t.syncRuns).set({ finishedAt: new Date(), status, stats, log: lines.join("\n") }).where(eq(t.syncRuns.id, run.id));
  return { status, stats };
}
