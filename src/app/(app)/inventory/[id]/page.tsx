import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, t } from "@/db";
import type { PriceSource } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getInventory, saleProfit } from "@/lib/queries";
import { money, longDate, shortDate } from "@/lib/format";
import { altAssetUrl } from "@/lib/sources/alt";
import { kompSearchUrl } from "@/lib/sources/komp";
import { cardNumberCore, nameTokens } from "@/lib/sources/match";
import { Badge, CardThumb, FlagBadge, GradeBadge, PageHeader } from "@/components/ui";
import { CompsChart } from "@/components/charts";
import { ItemForm, MatchPicker, SaleForm, DeleteItemButton } from "./forms";

export default async function ItemPage({ params }: PageProps<"/inventory/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const all = await getInventory(user.orgId, { status: "all" });
  const row = all.find((r) => r.id === id);
  if (!row) notFound();
  const [item] = await db.select().from(t.items).where(eq(t.items.id, id));
  const [card] = await db.select().from(t.cards).where(eq(t.cards.id, row.cardId));

  const quotes = await db
    .select()
    .from(t.priceQuotes)
    .where(and(eq(t.priceQuotes.cardId, row.cardId), eq(t.priceQuotes.gradeKey, row.gradeKey)))
    .orderBy(desc(t.priceQuotes.asOf));
  const latest = new Map<PriceSource, (typeof quotes)[number]>();
  for (const q of quotes) if (!latest.has(q.source)) latest.set(q.source, q);
  const matches = await db.select().from(t.cardMatches).where(eq(t.cardMatches.cardId, row.cardId));
  const history = await db
    .select()
    .from(t.valuations)
    .where(and(eq(t.valuations.cardId, row.cardId), eq(t.valuations.gradeKey, row.gradeKey)))
    .orderBy(desc(t.valuations.asOf))
    .limit(30);
  const itemSales = await db.select().from(t.sales).where(eq(t.sales.itemId, id)).orderBy(desc(t.sales.soldAt));

  const komp = latest.get("komp");
  const alt = latest.get("alt");
  const cl = latest.get("cardladder");
  const mkt = latest.get("tcgplayer_market");
  const tsales = latest.get("tcgplayer_sales");
  const collectr = latest.get("collectr");
  const kompPoints = (komp?.details.points as { d: string; p: number; n: number }[] | undefined) ?? [];
  const q = `${nameTokens(card.name).join(" ")} ${cardNumberCore(card.number) ?? ""}`;
  const canManage = user.role !== "staff";

  type SourceRow = { name: string; value: number | null | undefined; detail: string; href?: string };
  const sources: SourceRow[] =
    row.kind === "graded"
      ? [
          {
            name: "Komp",
            value: komp?.price,
            detail: komp?.price
              ? `${komp.sampleSize} sales in ${komp.details.windowDays === 365 ? "12 months" : "90 days"} · ${komp.details.sales30 ?? 0} in last 30`
              : komp?.details.comboKey
                ? "Matched, but no sales at this grade"
                : "Card not found on Komp",
            href: kompSearchUrl(`${q} psa ${row.grade}`),
          },
          {
            name: "Alt",
            value: alt?.price,
            detail: alt?.price ? `Alt Value · range ${money(alt.low)}–${money(alt.high)}` : alt ? "No Alt Value at this grade" : "Card not found on Alt",
            href: alt?.details.assetId ? altAssetUrl(String(alt.details.assetId)) : undefined,
          },
          { name: "Card Ladder", value: cl?.price, detail: cl ? `${cl.sampleSize ?? "?"} sales` : "Not connected yet" },
          { name: "Collectr", value: collectr?.price, detail: "Collectr's market price (reference only)" },
        ]
      : [
          {
            name: "TCGplayer market",
            value: mkt?.price,
            detail: mkt?.price ? `Near Mint ${card.variant ?? ""}` : "No TCGplayer market price",
            href: card.tcgplayerProductId ? `https://www.tcgplayer.com/product/${card.tcgplayerProductId}` : undefined,
          },
          {
            name: "TCGplayer recent sales",
            value: tsales?.price,
            detail: tsales?.sampleSize ? `Median of last ${tsales.sampleSize} NM sales (${money(tsales.low)}–${money(tsales.high)})` : "No recent NM sales",
          },
          { name: "Collectr", value: collectr?.price, detail: "Collectr's market price (reference only)" },
        ];

  const recentSales = (tsales?.details.sales as { price: number; date: string; shipping: number }[] | undefined) ?? [];

  return (
    <>
      <div className="mb-3 text-sm">
        <Link href="/inventory" className="text-ink-2 hover:text-ink">← Inventory</Link>
      </div>
      <div className="mb-6 flex flex-wrap items-start gap-5">
        <CardThumb src={card.imageUrl} alt={card.name} size={96} />
        <div className="min-w-0 flex-1">
          <PageHeader
            title={card.name}
            subtitle={
              <span className="flex flex-wrap items-center gap-2">
                <GradeBadge {...row} />
                <span>{card.setName}{card.number ? ` · #${card.number}` : ""} · {card.game}{card.variant ? ` · ${card.variant}` : ""}</span>
                {row.status !== "in_stock" && <Badge tone={row.status === "sold" ? "good" : "warn"}>{row.status === "sold" ? "Sold out" : "Not in Collectr"}</Badge>}
              </span>
            }
          />
          <div className="-mt-3 flex flex-wrap gap-6">
            <div>
              <div className="text-xs text-ink-3">Value each</div>
              <div className="text-2xl font-semibold">{money(row.unitValue)}</div>
            </div>
            <div>
              <div className="text-xs text-ink-3">Quantity</div>
              <div className="text-2xl font-semibold">{row.quantity}</div>
            </div>
            {user.canSeeCost && row.quantity > 0 && row.unitCost != null && (() => {
              const p = ((row.unitValue ?? 0) - row.unitCost) * row.quantity;
              return (
                <div>
                  <div className="text-xs text-ink-3">Profit if sold at value</div>
                  <div className={`text-2xl font-semibold ${p > 0 ? "text-good" : p < 0 ? "text-bad" : ""}`}>{money(p, { sign: p !== 0 })}</div>
                </div>
              );
            })()}
            {user.canSeeCost && row.quantity === 0 && itemSales.length > 0 && (() => {
              const known = itemSales.map(saleProfit).filter((x): x is number => x != null);
              if (!known.length) return null;
              const p = known.reduce((a, b) => a + b, 0);
              return (
                <div>
                  <div className="text-xs text-ink-3">Realized profit</div>
                  <div className={`text-2xl font-semibold ${p > 0 ? "text-good" : p < 0 ? "text-bad" : ""}`}>{money(p, { sign: p !== 0 })}</div>
                </div>
              );
            })()}
            <div className="self-end pb-1 text-sm text-ink-2">
              {row.method}
              {row.valuedAt && <span className="text-ink-3"> · {longDate(row.valuedAt)}</span>}
            </div>
          </div>
          {row.flags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">{row.flags.map((f) => <FlagBadge key={f} flag={f} />)}</div>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card overflow-hidden">
            <h2 className="px-4 pt-4 pb-2 text-sm font-semibold">Prices by source</h2>
            <table className="data">
              <tbody>
                {sources.map((s) => (
                  <tr key={s.name}>
                    <td className="w-44 font-medium">{s.name}</td>
                    <td className="num w-28 font-semibold">{money(s.value)}</td>
                    <td className="text-ink-2">{s.detail}</td>
                    <td className="w-16 text-right">
                      {s.href && <a href={s.href} target="_blank" rel="noreferrer" className="text-xs text-accent-ink hover:underline">Open ↗</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {row.kind === "graded" && kompPoints.length > 0 && (
            <section className="card p-4">
              <h2 className="mb-3 text-sm font-semibold">Komp sold comps · {row.grader} {row.grade}</h2>
              <CompsChart
                points={kompPoints}
                refs={[
                  ...(alt?.price ? [{ label: "Alt", value: alt.price, color: "#f47230" }] : []),
                  ...(collectr?.price ? [{ label: "Collectr", value: collectr.price, color: "var(--text-3)" }] : []),
                ]}
              />
            </section>
          )}

          {row.kind === "raw" && recentSales.length > 0 && (
            <section className="card overflow-hidden">
              <h2 className="px-4 pt-4 pb-2 text-sm font-semibold">Recent TCGplayer sales · Near Mint</h2>
              <table className="data">
                <thead><tr><th>Date</th><th className="num">Price</th><th className="num">Shipping</th></tr></thead>
                <tbody>
                  {recentSales.map((s, i) => (
                    <tr key={i}><td>{longDate(s.date)}</td><td className="num">{money(s.price, { cents: true })}</td><td className="num text-ink-3">{money(s.shipping, { cents: true })}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {row.kind === "graded" && canManage && (
            <section className="card p-4">
              <h2 className="text-sm font-semibold">Card matching</h2>
              <p className="mb-3 mt-1 text-xs text-ink-2">If a source picked the wrong card, choose the right one. Prices refresh right away.</p>
              <div className="grid gap-4 md:grid-cols-2">
                {(["komp", "alt"] as const).map((src) => {
                  const m = matches.find((x) => x.source === src);
                  return (
                    <MatchPicker
                      key={src}
                      cardId={card.id}
                      source={src}
                      current={m?.externalKey ?? null}
                      manual={m?.matchedBy === "manual"}
                      candidates={m?.candidates ?? []}
                    />
                  );
                })}
              </div>
            </section>
          )}

          {history.length > 1 && (
            <section className="card overflow-hidden">
              <h2 className="px-4 pt-4 pb-2 text-sm font-semibold">Value history</h2>
              <table className="data">
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}><td className="w-32">{shortDate(h.asOf)}</td><td className="num w-28">{money(h.value)}</td><td className="text-ink-2">{h.method}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>

        <div className="space-y-4">
          {item.quantity > 0 ? (
            <section className="card p-4">
              <h2 className="mb-3 text-sm font-semibold">Record a sale</h2>
              <SaleForm itemId={id} maxQty={item.quantity} suggested={row.listedPrice ?? row.unitValue} />
            </section>
          ) : (
            <section className="card p-4 text-sm">
              <h2 className="mb-1 font-semibold">Sold out</h2>
              <p className="text-muted">
                {itemSales.length ? `Last sold ${longDate(itemSales[0].soldAt)}. ` : ""}
                Syncing won&apos;t add it back unless you add more copies in Collectr. To restock, change &ldquo;In stock&rdquo; below. To undo a sale, go to{" "}
                <Link href="/sales" className="text-accent-ink hover:underline">Sales</Link>.
              </p>
            </section>
          )}
          <section className="card p-4">
            <h2 className="mb-3 text-sm font-semibold">Details</h2>
            <ItemForm
              itemId={id}
              canSeeCost={user.canSeeCost}
              canOverride={canManage}
              values={{
                quantity: item.quantity,
                unitCost: item.unitCost,
                acquiredAt: item.acquiredAt,
                priceOverride: item.priceOverride,
                listedPrice: item.listedPrice,
                location: item.location,
                notes: item.notes,
              }}
            />
            {item.collectrCollection && <p className="mt-3 text-xs text-ink-3">Imported from Collectr · {item.collectrCollection}</p>}
            {canManage && <DeleteItemButton itemId={id} />}
          </section>
          {itemSales.length > 0 && (
            <section className="card overflow-hidden">
              <h2 className="px-4 pt-4 pb-2 text-sm font-semibold">Sales of this card</h2>
              <table className="data">
                <tbody>
                  {itemSales.map((s) => {
                    const p = saleProfit(s);
                    return (
                      <tr key={s.id}>
                        <td>{shortDate(s.soldAt)}<div className="text-xs text-ink-3">{s.quantity} × · {s.channel}</div></td>
                        <td className="num">{money(s.salePrice)}{user.canSeeCost && p != null && <div className={`text-xs ${p >= 0 ? "text-good" : "text-bad"}`}>{money(p, { sign: true })}</div>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
