import { getUser } from "@/lib/auth";
import { getInventory } from "@/lib/queries";

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const status = new URL(req.url).searchParams.get("status") === "sold" ? "sold" : "in_stock";
  const rows = await getInventory(user.orgId, { status });
  const head = ["Card", "Set", "Number", "Game", "Printing", "Grade", "Quantity", "Unit value", "Total value", "Pricing method", "Flags", "Collection", "Location"];
  if (user.canSeeCost) head.push("Unit cost", "Profit");
  const lines = [head.join(",")];
  for (const r of rows) {
    const total = (r.unitValue ?? 0) * r.quantity;
    const line = [r.name, r.setName, r.number, r.game, r.variant, r.kind === "graded" ? `${r.grader} ${r.grade}` : `Raw ${r.condition}`, r.quantity, r.unitValue?.toFixed(2), total.toFixed(2), r.method, r.flags.join(" "), r.collection, r.location];
    if (user.canSeeCost) line.push(r.unitCost?.toFixed(2), r.unitCost == null ? "" : (total - r.unitCost * r.quantity).toFixed(2));
    lines.push(line.map(esc).join(","));
  }
  return new Response(lines.join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="inventory-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
