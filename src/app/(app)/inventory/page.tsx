import { requireUser } from "@/lib/auth";
import { getInventory, totals } from "@/lib/queries";
import { money } from "@/lib/format";
import { Empty, PageHeader } from "@/components/ui";
import { InventoryTable } from "./table";

export const metadata = { title: "Inventory" };

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const user = await requireUser();
  const sp = await searchParams;
  const status = sp.status === "sold" ? "sold" : "in_stock";
  const rows = await getInventory(user.orgId, { status });
  const tot = totals(rows);
  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle={`${tot.units} cards · ${money(tot.value)}${user.canSeeCost && tot.cost ? ` · cost ${money(tot.cost)}` : ""}`}
        actions={
          <a className="btn" href={`/inventory/export?status=${status}`}>
            Export CSV
          </a>
        }
      />
      {rows.length ? (
        <InventoryTable
          rows={rows}
          canSeeCost={user.canSeeCost}
          initial={{ cost: sp.cost === "missing" ? "missing" : "", flagged: sp.flagged === "1", status }}
        />
      ) : (
        <Empty title={status === "sold" ? "Nothing sold yet" : "No inventory yet"}>Cards are imported from your Collectr showcase by the daily sync.</Empty>
      )}
    </>
  );
}
