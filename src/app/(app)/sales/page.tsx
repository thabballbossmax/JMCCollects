import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getSales, saleProfit } from "@/lib/queries";
import { daysAgo, money, pct, shortDate } from "@/lib/format";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { SalesChart } from "@/components/charts";
import { DeleteSaleButton } from "./delete-button";

export const metadata = { title: "Sales & P&L" };

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const user = await requireUser();
  const sp = await searchParams;
  const range = typeof sp.range === "string" ? sp.range : "90";
  const all = await getSales(user.orgId);
  const since = range === "all" ? "0000" : daysAgo(Number(range));
  const sales = all.filter((s) => s.sale.soldAt >= since);

  const revenue = sales.reduce((a, s) => a + s.sale.salePrice, 0);
  const fees = sales.reduce((a, s) => a + s.sale.fees + s.sale.shippingCost, 0);
  const costed = sales.filter((s) => s.sale.costBasis != null);
  const profit = costed.reduce((a, s) => a + (saleProfit(s.sale) ?? 0), 0);
  const costedRevenue = costed.reduce((a, s) => a + s.sale.salePrice, 0);
  const withMarket = sales.filter((s) => s.sale.marketValueAtSale);
  const vsMarket = withMarket.length
    ? withMarket.reduce((a, s) => a + s.sale.salePrice, 0) / withMarket.reduce((a, s) => a + (s.sale.marketValueAtSale ?? 0), 0) - 1
    : null;

  // last 12 months
  const months: { month: string; key: string; revenue: number; profit: number }[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: d.toISOString().slice(0, 7), month: d.toLocaleDateString("en-US", { month: "short" }), revenue: 0, profit: 0 });
  }
  for (const s of all) {
    const m = months.find((x) => x.key === s.sale.soldAt.slice(0, 7));
    if (m) {
      m.revenue += s.sale.salePrice;
      m.profit += saleProfit(s.sale) ?? 0;
    }
  }

  const canDelete = user.role !== "staff";
  const ranges = [["30", "30 days"], ["90", "90 days"], ["365", "12 months"], ["all", "All time"]];

  return (
    <>
      <PageHeader
        title="Sales & P&L"
        subtitle="Record sales from a card's page. Profit uses the cost basis at the time of sale."
        actions={
          <>
            <div className="flex rounded-lg border border-line bg-surface p-0.5 text-sm">
              {ranges.map(([k, l]) => (
                <Link key={k} href={`/sales?range=${k}`} className={`rounded-md px-2.5 py-1 ${range === k ? "bg-surface-2 font-medium" : "text-ink-2 hover:text-ink"}`}>{l}</Link>
              ))}
            </div>
            <a className="btn" href="/sales/export">Export CSV</a>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue" value={money(revenue)} sub={`${sales.length} sales · ${sales.reduce((a, s) => a + s.sale.quantity, 0)} cards`} />
        {user.canSeeCost ? (
          <Stat
            label="Profit"
            value={costed.length ? money(profit, { sign: true }) : "—"}
            tone={costed.length ? (profit >= 0 ? "good" : "bad") : undefined}
            sub={costed.length ? `${pct(profit / (costedRevenue || 1))} margin${costed.length < sales.length ? ` · ${sales.length - costed.length} sales without cost` : ""}` : "Add cost basis to cards to track profit"}
          />
        ) : (
          <Stat label="Average sale" value={money(revenue / (sales.length || 1))} />
        )}
        <Stat label="Fees & shipping" value={money(fees)} sub={revenue ? `${pct(fees / revenue)} of revenue` : undefined} />
        <Stat
          label="Sold vs market value"
          value={vsMarket == null ? "—" : pct(vsMarket, { sign: true })}
          tone={vsMarket == null ? undefined : vsMarket >= 0 ? "good" : "bad"}
          sub="Sale price compared with our value that day"
        />
      </div>

      <section className="card mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold">Last 12 months</h2>
        <SalesChart data={months} showProfit={user.canSeeCost} />
      </section>

      <section className="card mt-4 overflow-hidden">
        {sales.length ? (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Card</th>
                  <th>Where</th>
                  <th className="num">Qty</th>
                  <th className="num">Sold for</th>
                  <th className="num">Fees + ship</th>
                  {user.canSeeCost && <th className="num">Cost</th>}
                  {user.canSeeCost && <th className="num">Profit</th>}
                  <th>By</th>
                  {canDelete && <th />}
                </tr>
              </thead>
              <tbody>
                {sales.map(({ sale: s, recorder }) => {
                  const p = saleProfit(s);
                  return (
                    <tr key={s.id}>
                      <td className="whitespace-nowrap">{shortDate(s.soldAt)}</td>
                      <td>
                        {s.itemId ? <Link href={`/inventory/${s.itemId}`} className="font-medium hover:underline">{s.title}</Link> : <span className="font-medium">{s.title}</span>}
                        <div className="text-xs text-ink-3">{s.gradeLabel}{s.buyer ? ` · ${s.buyer}` : ""}</div>
                      </td>
                      <td>{s.channel}</td>
                      <td className="num">{s.quantity}</td>
                      <td className="num font-medium">{money(s.salePrice)}</td>
                      <td className="num text-ink-2">{money(s.fees + s.shippingCost)}</td>
                      {user.canSeeCost && <td className="num text-ink-2">{money(s.costBasis)}</td>}
                      {user.canSeeCost && <td className={`num ${p == null ? "text-ink-3" : p >= 0 ? "text-good" : "text-bad"}`}>{p == null ? "—" : money(p, { sign: true })}</td>}
                      <td className="text-ink-2">{recorder ?? "—"}</td>
                      {canDelete && <td className="text-right"><DeleteSaleButton id={s.id} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No sales in this period">Open a card in Inventory and use “Record a sale”.</Empty>
        )}
      </section>
    </>
  );
}
