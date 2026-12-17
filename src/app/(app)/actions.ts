"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql as dsql } from "drizzle-orm";
import { z } from "zod";
import { db, t } from "@/db";
import type { Role } from "@/db/schema";
import { newToken, requireUser, sha256 } from "@/lib/auth";
import { getInventory } from "@/lib/queries";
import { priceAll, runSync, snapshot } from "@/lib/sync";
import { getShowcaseInfo, parseCollectrHandle } from "@/lib/sources/collectr";

export type ActionResult = { ok?: boolean; error?: string; message?: string } | undefined;

const money = z.preprocess((v) => (v === "" || v == null ? null : Number(String(v).replace(/[$,\s]/g, ""))), z.number().min(0).nullable());

async function ownItem(orgId: string, itemId: string) {
  const [item] = await db.select().from(t.items).where(and(eq(t.items.id, itemId), eq(t.items.orgId, orgId)));
  if (!item) throw new Error("Item not found");
  return item;
}

/* ---------------- Inventory ---------------- */

export async function setUnitCost(itemId: string, value: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!user.canSeeCost) return { error: "Not allowed" };
  const parsed = money.safeParse(value);
  if (!parsed.success) return { error: "Enter a number" };
  await ownItem(user.orgId, itemId);
  await db.update(t.items).set({ unitCost: parsed.data, updatedAt: new Date() }).where(eq(t.items.id, itemId));
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateItem(itemId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const item = await ownItem(user.orgId, itemId);
  const parsed = z
    .object({
      quantity: z.coerce.number({ message: "Quantity must be a whole number" }).int("Quantity must be a whole number").min(0).max(100000),
      unitCost: money.optional(),
      acquiredAt: z.string().optional(),
      priceOverride: money.optional(),
      listedPrice: money,
      location: z.string().trim().max(200),
      notes: z.string().trim().max(2000),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const set: Partial<typeof t.items.$inferInsert> = {
    ...(user.role !== "staff" ? { priceOverride: d.priceOverride } : {}),
    quantity: d.quantity,
    status: d.quantity === 0 ? (item.status === "in_stock" ? "sold" : item.status) : item.status === "sold" ? "in_stock" : item.status,
    listedPrice: d.listedPrice,
    location: d.location || null,
    notes: d.notes || null,
    updatedAt: new Date(),
  };
  if (user.canSeeCost && d.unitCost !== undefined) {
    set.unitCost = d.unitCost;
    set.acquiredAt = d.acquiredAt || null;
  }
  await db.update(t.items).set(set).where(eq(t.items.id, itemId));
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved" };
}

export async function deleteItem(itemId: string) {
  const user = await requireUser(["owner", "manager"]);
  await ownItem(user.orgId, itemId);
  await db.delete(t.items).where(eq(t.items.id, itemId));
  revalidatePath("/", "layout");
  redirect("/inventory");
}

/* ---------------- Sales ---------------- */

export async function recordSale(itemId: string, _: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const item = await ownItem(user.orgId, itemId);
  const parsed = z
    .object({
      quantity: z.coerce.number().int().min(1),
      salePrice: money.refine((v) => v != null, "Enter the sale price"),
      fees: money,
      shippingCost: money,
      channel: z.string().trim().min(1).max(60),
      buyer: z.string().trim().max(120),
      soldAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
      notes: z.string().trim().max(1000),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.quantity > item.quantity) return { error: `Only ${item.quantity} in stock` };

  const [card] = await db.select().from(t.cards).where(eq(t.cards.id, item.cardId));
  const [val] = await db
    .select({ value: t.valuations.value })
    .from(t.valuations)
    .where(and(eq(t.valuations.cardId, item.cardId), eq(t.valuations.gradeKey, item.gradeKey)))
    .orderBy(dsql`${t.valuations.asOf} desc`)
    .limit(1);
  const unitMarket = item.priceOverride ?? val?.value ?? item.collectrPrice;

  await db.transaction(async (tx) => {
    await tx.insert(t.sales).values({
      orgId: user.orgId,
      itemId: item.id,
      cardId: item.cardId,
      title: `${card.name} · ${card.setName}${card.number ? ` #${card.number}` : ""}`,
      gradeLabel: item.kind === "graded" ? `${item.grader} ${item.grade}` : `Raw ${item.condition}`,
      quantity: d.quantity,
      salePrice: d.salePrice!,
      fees: d.fees ?? 0,
      shippingCost: d.shippingCost ?? 0,
      costBasis: item.unitCost != null ? item.unitCost * d.quantity : null,
      marketValueAtSale: unitMarket != null ? unitMarket * d.quantity : null,
      channel: d.channel,
      buyer: d.buyer || null,
      notes: d.notes || null,
      soldAt: d.soldAt,
      recordedBy: user.id,
    });
    const left = item.quantity - d.quantity;
    await tx
      .update(t.items)
      .set({ quantity: left, status: left === 0 ? "sold" : item.status === "removed" ? "in_stock" : item.status, updatedAt: new Date() })
      .where(eq(t.items.id, item.id));
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Sale recorded" };
}

export async function deleteSale(saleId: string) {
  const user = await requireUser(["owner", "manager"]);
  const [sale] = await db.select().from(t.sales).where(and(eq(t.sales.id, saleId), eq(t.sales.orgId, user.orgId)));
  if (!sale) return;
  await db.transaction(async (tx) => {
    if (sale.itemId) {
      await tx
        .update(t.items)
        .set({ quantity: dsql`${t.items.quantity} + ${sale.quantity}`, status: "in_stock", updatedAt: new Date() })
        .where(eq(t.items.id, sale.itemId));
    }
    await tx.delete(t.sales).where(eq(t.sales.id, sale.id));
  });
  revalidatePath("/", "layout");
}

/* ---------------- Price matches ---------------- */

export async function setMatch(cardId: string, source: "komp" | "alt", key: string | null) {
  const user = await requireUser(["owner", "manager"]);
  const [own] = await db.select({ id: t.items.id }).from(t.items).where(and(eq(t.items.cardId, cardId), eq(t.items.orgId, user.orgId))).limit(1);
  if (!own) throw new Error("Not your card");
  const [m] = await db.select().from(t.cardMatches).where(and(eq(t.cardMatches.cardId, cardId), eq(t.cardMatches.source, source)));
  const label = m?.candidates.find((c) => c.key === key)?.label ?? key;
  const row = { cardId, source, externalKey: key, label, confidence: null, matchedBy: "manual" as const, candidates: m?.candidates ?? [], updatedAt: new Date() };
  await db.insert(t.cardMatches).values(row).onConflictDoUpdate({ target: [t.cardMatches.cardId, t.cardMatches.source], set: row });
  await priceAll(() => {}, user.orgId, [cardId]);
  await snapshot(user.orgId);
  revalidatePath("/", "layout");
}

/* ---------------- Settings ---------------- */

export async function updateSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  const user = await requireUser(["owner", "manager"]);
  const parsed = z
    .object({
      name: z.string().trim().min(2),
      collectr: z.string().trim(),
      slabTolerancePct: z.coerce.number().min(5).max(100),
      rawTolerancePct: z.coerce.number().min(5).max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  let collectrHandle: string | undefined;
  if (d.collectr) {
    const h = parseCollectrHandle(d.collectr);
    if (!h) return { error: "That doesn't look like a Collectr showcase link" };
    try {
      await getShowcaseInfo(h);
    } catch (e) {
      return { error: `Couldn't open that Collectr showcase: ${(e as Error).message}` };
    }
    collectrHandle = d.collectr;
  }
  const collections = form.getAll("collections").map(String).filter(Boolean);
  const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, user.orgId));
  const settings = {
    ...org.settings,
    collectrHandle,
    collectrCollections: form.has("collectionsShown") ? collections : org.settings.collectrCollections,
    slabTolerancePct: d.slabTolerancePct,
    rawTolerancePct: d.rawTolerancePct,
    hideCostFromStaff: form.get("hideCostFromStaff") === "on",
  };
  await db.update(t.orgs).set({ name: d.name, settings }).where(eq(t.orgs.id, user.orgId));
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved" };
}

export async function syncNow(): Promise<ActionResult> {
  const user = await requireUser(["owner", "manager"]);
  const res = await runSync({ orgId: user.orgId });
  revalidatePath("/", "layout");
  const items = (await getInventory(user.orgId)).length;
  return {
    ok: res.status !== "failed",
    message: `Sync ${res.status === "ok" ? "finished" : res.status}: ${items} lines, ${res.stats.imported ?? 0} new, ${res.stats.komp ?? 0} Komp / ${res.stats.alt ?? 0} Alt / ${res.stats.tcgplayer ?? 0} TCGplayer prices.`,
  };
}

/* ---------------- Team ---------------- */

export async function createInvite(_: ActionResult, form: FormData): Promise<ActionResult & { link?: string }> {
  const user = await requireUser(["owner", "manager"]);
  const parsed = z
    .object({ email: z.string().trim().toLowerCase().email(), role: z.enum(["manager", "staff"]) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.role === "manager" && user.role !== "owner") return { error: "Only the owner can invite managers" };
  const [exists] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, parsed.data.email));
  if (exists) return { error: "That email already has an account" };
  const token = newToken();
  await db.insert(t.invites).values({
    id: sha256(token),
    orgId: user.orgId,
    email: parsed.data.email,
    role: parsed.data.role as Role,
    createdBy: user.id,
    expiresAt: new Date(Date.now() + 7 * 864e5),
  });
  revalidatePath("/settings");
  return { ok: true, message: "Invite link created. Send it to your staff member; it works for 7 days.", link: `/invite/${token}` };
}

export async function updateMember(memberId: string, form: FormData) {
  const user = await requireUser(["owner"]);
  if (memberId === user.id) return;
  const role = form.get("role");
  const active = form.get("active");
  const set: Partial<typeof t.users.$inferInsert> = {};
  if (role === "manager" || role === "staff") set.role = role;
  if (active === "true" || active === "false") set.active = active === "true";
  await db.update(t.users).set(set).where(and(eq(t.users.id, memberId), eq(t.users.orgId, user.orgId)));
  if (set.active === false) await db.delete(t.sessions).where(eq(t.sessions.userId, memberId));
  revalidatePath("/settings");
}
