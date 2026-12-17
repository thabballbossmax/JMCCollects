import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getReview } from "@/lib/review";
import { money } from "@/lib/format";
import { CardThumb, Empty, FlagBadge, GradeBadge, PageHeader } from "@/components/ui";
import { REVIEW_FLAGS } from "@/lib/pricing";

export const metadata = { title: "Needs review" };

export default async function ReviewPage() {
  const user = await requireUser();
  const r = await getReview(user.orgId);
  const nothing = !r.flagged.length && !r.removed.length && !r.uncosted;
  return (
    <>
      <PageHeader title="Needs review" subtitle="Prices the sources disagree on, cards that left Collectr, and missing cost basis." />
      {nothing && <Empty title="All clear">Nothing needs your attention right now.</Empty>}

      {r.removed.length > 0 && (
        <section className="card mb-4 overflow-hidden">
          <div className="px-4 pt-4 pb-2">
            <h2 className="text-sm font-semibold">No longer in Collectr ({r.removed.length})</h2>
            <p className="mt-0.5 text-xs text-ink-2">These were removed from your showcase. If you sold them, record the sale so your P&amp;L is right.</p>
          </div>
          <table className="data">
            <tbody>
              {r.removed.map((x) => (
                <tr key={x.id}>
                  <td className="w-10"><CardThumb src={x.imageUrl} alt={x.name} size={26} /></td>
                  <td><span className="font-medium">{x.name}</span><div className="text-xs text-ink-3">{x.setName}</div></td>
                  <td><GradeBadge {...x} /></td>
                  <td className="num">{money(x.unitValue)}</td>
                  <td className="text-right"><Link className="btn" href={`/inventory/${x.id}`}>Record sale / remove</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {r.flagged.length > 0 && (
        <section className="card mb-4 overflow-hidden">
          <div className="px-4 pt-4 pb-2">
            <h2 className="text-sm font-semibold">Prices to check ({r.flagged.length})</h2>
            <p className="mt-0.5 text-xs text-ink-2">Open a card to compare sources, fix the match, or set a manual value.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="data">
              <thead><tr><th>Card</th><th>Grade</th><th className="num">Using</th><th>How</th><th>Why</th></tr></thead>
              <tbody>
                {r.flagged.map((x) => (
                  <tr key={x.id}>
                    <td className="min-w-[220px]"><Link href={`/inventory/${x.id}`} className="font-medium hover:underline">{x.name}</Link><div className="text-xs text-ink-3">{x.setName}</div></td>
                    <td><GradeBadge {...x} /></td>
                    <td className="num font-medium">{money(x.unitValue)}</td>
                    <td className="text-xs text-ink-2">{x.method}</td>
                    <td><div className="flex flex-wrap gap-1">{x.flags.filter((f) => REVIEW_FLAGS.includes(f) || f === "low_sales").map((f) => <FlagBadge key={f} flag={f} />)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {user.canSeeCost && r.uncosted > 0 && (
        <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-sm font-semibold">{r.uncosted} lines have no cost basis</h2>
            <p className="mt-0.5 text-xs text-ink-2">Profit can only be calculated for cards with a cost. You can type costs straight into the inventory table.</p>
          </div>
          <Link className="btn btn-primary" href="/inventory?cost=missing">Add costs</Link>
        </section>
      )}
    </>
  );
}
