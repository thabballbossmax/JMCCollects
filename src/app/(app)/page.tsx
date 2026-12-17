import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getInventory, getSales, getSnapshots, saleProfit, totals, gradeLabel } from "@/lib/queries";
import { daysAgo, money, pct, shortDate } from "@/lib/format";
import { Change, Empty, PageHeader, Stat, CardThumb, GradeBadge } from "@/components/ui";
import { ShareBars, ValueChart } from "@/components/charts";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const [rows, snaps, sales] = await Promise.all([getInventory(user.orgId), getSnapshots(user.orgId), getSales(user.orgId)]);
  const tot = totals(rows);

  if (!rows.length) {
    return (
      <>
        <PageHeader title="Overview" />
        <Empty title="No inventory yet">
          Add your Collectr showcase link in <Link className="text-accent-ink underline" href="/settings">Settings</Link> and run a sync to import your cards.
        </Empty>
      </>
    );
  }

  const since30 = daysAgo(30);
  const recent = sales.filter((s) => s.sale.soldAt >= since30);
  const revenue30 = recent.reduce((a, s) => a + s.sale.salePrice, 0);
  const profit30 = recent.reduce((a, s) => a + (saleProfit(s.sale) ?? 0), 0);

  const byGame = new Map<string, number>();
  for (const r of rows) {
    const g = r.game.replace("Dragon Ball Super Fusion World", "DBS Fusion World").replace(/^Dragon Ball Super$/, "DBS Masters");
    const k = `${g} · ${r.kind === "graded" ? "Slabs" : "Raw"}`;
    byGame.set(k, (byGame.get(k) ?? 0) + (r.unitValue ?? 0) * r.quantity);
  }
  const movers = rows
    .map((r) => ({ r, d: ((r.unitValue ?? 0) - (r.prevUnitValue ?? r.unitValue ?? 0)) * r.quantity }))
    .filter((m) => Math.abs(m.d) >= 1)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 6);

  return (
    <>
      {sp.error === "forbidden" && <p className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">You don&apos;t have access to that page.</p>}
      <PageHeader title="Overview" subtitle={`${tot.units} cards in stock across ${rows.length} lines`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Inventory value" value={money(tot.value)} sub={<><Change value={tot.change} base={tot.prev} /> <span className="text-ink-3">vs 7 days ago</span></>} />
        <Stat label="Slabs" value={money(tot.graded)} sub={`${pct(tot.graded / (tot.value || 1))} of value`} />
        <Stat label="Raw singles" value={money(tot.raw)} sub={`${pct(tot.raw / (tot.value || 1))} of value`} />
        {user.canSeeCost ? (
          tot.cost > 0 ? (
            <Stat
              label="Unrealized profit"
              value={money(tot.unrealized, { sign: true })}
              tone={tot.unrealized >= 0 ? "good" : "bad"}
              sub={tot.uncosted ? <Link href="/inventory?cost=missing" className="text-warn hover:underline">{tot.uncosted} cards missing cost</Link> : `on ${money(tot.cost)} cost basis`}
            />
          ) : (
            <Stat label="Unrealized profit" value="—" sub={<Link href="/inventory?cost=missing" className="text-accent-ink hover:underline">Add cost basis to see profit</Link>} />
          )
        ) : (
          <Stat label="Sales, last 30 days" value={money(revenue30)} sub={`${recent.length} sales`} />
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="card p-4 lg:col-span-2">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Inventory value</h2>
            <span className="text-xs text-ink-3">Updated daily</span>
          </div>
          {snaps.length >= 2 ? (
            <ValueChart data={snaps.map((s) => ({ asOf: s.asOf, totalValue: s.totalValue, totalCost: s.totalCost }))} />
          ) : (
            <div className="flex h-[240px] flex-col items-center justify-center text-center text-sm text-ink-2">
              <div className="text-3xl font-semibold text-ink">{money(tot.value)}</div>
              <div className="mt-2 max-w-xs">The chart fills in as the daily price update runs. First snapshot: {snaps[0] ? shortDate(snaps[0].asOf) : "today"}.</div>
            </div>
          )}
        </section>
        <section className="card p-4">
          <h2 className="mb-3 text-sm font-semibold">Where the value is</h2>
          <ShareBars data={[...byGame].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)} />
          {user.canSeeCost && (
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
              <div>
                <div className="text-xs text-ink-3">Sales, 30 days</div>
                <div className="font-semibold">{money(revenue30)}</div>
              </div>
              <div>
                <div className="text-xs text-ink-3">Realized profit, 30 days</div>
                <div className={`font-semibold ${profit30 > 0 ? "text-good" : profit30 < 0 ? "text-bad" : ""}`}>{money(profit30, { sign: true })}</div>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-baseline justify-between px-4 pt-4 pb-2">
            <h2 className="text-sm font-semibold">Top holdings</h2>
            <Link href="/inventory" className="text-xs text-accent-ink hover:underline">All inventory →</Link>
          </div>
          <table className="data">
            <tbody>
              {rows.slice(0, 8).map((r) => (
                <tr key={r.id}>
                  <td className="w-10"><CardThumb src={r.imageUrl} alt={r.name} size={28} /></td>
                  <td>
                    <Link href={`/inventory/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                    <div className="text-xs text-ink-3">{r.setName}</div>
                  </td>
                  <td><GradeBadge {...r} /></td>
                  <td className="num font-medium">{money((r.unitValue ?? 0) * r.quantity)}{r.quantity > 1 && <div className="text-xs font-normal text-ink-3">{r.quantity} × {money(r.unitValue)}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card overflow-hidden">
          <div className="px-4 pt-4 pb-2">
            <h2 className="text-sm font-semibold">Biggest moves, 7 days</h2>
          </div>
          {movers.length ? (
            <table className="data">
              <tbody>
                {movers.map(({ r, d }) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/inventory/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                      <div className="text-xs text-ink-3">{gradeLabel(r)} · {r.setName}</div>
                    </td>
                    <td className="num">{money(r.unitValue)}</td>
                    <td className="num"><Change value={d} base={(r.prevUnitValue ?? 0) * r.quantity} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-4 pb-6 pt-2 text-sm text-ink-2">Price changes show up here after a few days of daily updates.</p>
          )}
        </section>
      </div>
    </>
  );
}
