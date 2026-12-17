import { getUser } from "@/lib/auth";
import { getSales, saleProfit } from "@/lib/queries";

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET() {
  const user = await getUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const rows = await getSales(user.orgId);
  const head = ["Date", "Card", "Grade", "Channel", "Buyer", "Quantity", "Sale price", "Fees", "Shipping", "Market value at sale", "Recorded by"];
  if (user.canSeeCost) head.push("Cost basis", "Profit");
  const lines = [head.join(",")];
  for (const { sale: s, recorder } of rows) {
    const l = [s.soldAt, s.title, s.gradeLabel, s.channel, s.buyer, s.quantity, s.salePrice, s.fees, s.shippingCost, s.marketValueAtSale?.toFixed(2), recorder];
    if (user.canSeeCost) l.push(s.costBasis, saleProfit(s)?.toFixed(2));
    lines.push(l.map(esc).join(","));
  }
  return new Response(lines.join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="sales-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
