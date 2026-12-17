import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, t } from "@/db";
import type { ValuationFlag } from "@/db/schema";
import { REVIEW_FLAGS } from "@/lib/pricing";
import { getInventory, type InventoryRow } from "@/lib/queries";

export type ReviewData = {
  flagged: InventoryRow[];
  removed: InventoryRow[];
  uncosted: number;
};

export async function getReview(orgId: string, inventory?: InventoryRow[]): Promise<ReviewData> {
  const rows = inventory ?? (await getInventory(orgId));
  const flagged = rows.filter((r) => r.priceOverride == null && r.flags.some((f: ValuationFlag) => REVIEW_FLAGS.includes(f)));
  const removed = await getInventory(orgId, { status: "removed" });
  return { flagged, removed, uncosted: rows.filter((r) => r.unitCost == null).length };
}

export async function reviewCount(orgId: string) {
  const r = await getReview(orgId);
  return r.flagged.length + r.removed.length;
}

/** Komp/Alt match info + candidates for the cards of some items */
export async function getMatches(cardIds: string[]) {
  if (!cardIds.length) return [];
  return db.select().from(t.cardMatches).where(and(inArray(t.cardMatches.cardId, cardIds), eq(t.cardMatches.cardId, t.cardMatches.cardId)));
}
