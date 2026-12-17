"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { InventoryRow } from "@/lib/queries";
import { REVIEW_FLAGS } from "@/lib/pricing";
import { money } from "@/lib/format";
import { CardThumb, Change, FlagBadge, GradeBadge } from "@/components/ui";
import { setUnitCost } from "../actions";

type SortKey = "value" | "name" | "change" | "profit" | "unit";

export function InventoryTable({
  rows,
  canSeeCost,
  initial,
}: {
  rows: InventoryRow[];
  canSeeCost: boolean;
  initial: { cost: string; flagged: boolean; status: string };
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"" | "graded" | "raw">("");
  const [game, setGame] = useState("");
  const [collection, setCollection] = useState("");
  const [cost, setCost] = useState(initial.cost);
  const [flagged, setFlagged] = useState(initial.flagged);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "value", dir: -1 });

  const games = useMemo(() => [...new Set(rows.map((r) => r.game))].sort(), [rows]);
  const collections = useMemo(() => [...new Set(rows.map((r) => r.collection).filter(Boolean) as string[])].sort(), [rows]);

  const view = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter(
      (r) =>
        (!needle || `${r.name} ${r.setName} ${r.number ?? ""} ${r.grader ?? ""} ${r.grade ?? ""} ${r.location ?? ""}`.toLowerCase().includes(needle)) &&
        (!kind || r.kind === kind) &&
        (!game || r.game === game) &&
        (!collection || r.collection === collection) &&
        (!cost || (cost === "missing" ? r.unitCost == null : r.unitCost != null)) &&
        (!flagged || r.flags.some((f) => REVIEW_FLAGS.includes(f))),
    );
    const val = (r: InventoryRow): number | string => {
      switch (sort.key) {
        case "name":
          return r.name.toLowerCase();
        case "unit":
          return r.unitValue ?? 0;
        case "change":
          return ((r.unitValue ?? 0) - (r.prevUnitValue ?? r.unitValue ?? 0)) * r.quantity;
        case "profit":
          return r.unitCost == null ? -Infinity : ((r.unitValue ?? 0) - r.unitCost) * r.quantity;
        default:
          return (r.unitValue ?? 0) * r.quantity;
      }
    };
    return out.sort((a, b) => {
      const x = val(a),
        y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, q, kind, game, collection, cost, flagged, sort]);

  const sum = view.reduce((a, r) => a + (r.unitValue ?? 0) * r.quantity, 0);
  const th = (key: SortKey, label: string, cls = "") => (
    <th className={cls}>
      <button
        className="inline-flex items-center gap-1 uppercase hover:text-ink"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "name" ? 1 : -1 }))}
      >
        {label}
        {sort.key === key && <span aria-hidden>{sort.dir === 1 ? "↑" : "↓"}</span>}
      </button>
    </th>
  );

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <input className="input min-w-48 max-w-xs flex-1" placeholder="Search name, set, number, location…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as "" | "graded" | "raw")}>
          <option value="">Slabs & raw</option>
          <option value="graded">Slabs</option>
          <option value="raw">Raw</option>
        </select>
        <select className="input w-auto max-w-44" value={game} onChange={(e) => setGame(e.target.value)}>
          <option value="">All games</option>
          {games.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        {collections.length > 1 && (
          <select className="input w-auto max-w-44" value={collection} onChange={(e) => setCollection(e.target.value)}>
            <option value="">All collections</option>
            {collections.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        {canSeeCost && (
          <select className="input w-auto" value={cost} onChange={(e) => setCost(e.target.value)}>
            <option value="">Any cost</option>
            <option value="missing">Missing cost</option>
            <option value="set">Has cost</option>
          </select>
        )}
        <label className="flex items-center gap-1.5 text-sm text-ink-2">
          <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} /> Needs review
        </label>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-ink-2">
            {view.length} lines · <b className="text-ink">{money(sum)}</b>
          </span>
          <select className="input w-auto" value={initial.status} onChange={(e) => router.push(`/inventory?status=${e.target.value}`)}>
            <option value="in_stock">In stock</option>
            <option value="sold">Sold out</option>
          </select>
        </div>
      </div>
      <div className="max-h-[calc(100vh-220px)] overflow-auto">
        <table className="data">
          <thead>
            <tr>
              {th("name", "Card")}
              <th>Grade</th>
              <th className="num">Qty</th>
              {th("unit", "Unit value", "num")}
              {th("value", "Total", "num")}
              {th("change", "7d", "num")}
              {canSeeCost && <th className="num">Unit cost</th>}
              {canSeeCost && th("profit", "Profit", "num")}
              <th>Pricing</th>
            </tr>
          </thead>
          <tbody>
            {view.map((r) => {
              const total = (r.unitValue ?? 0) * r.quantity;
              const profit = r.unitCost == null ? null : total - r.unitCost * r.quantity;
              return (
                <tr key={r.id}>
                  <td className="min-w-[260px]">
                    <div className="flex items-center gap-3">
                      <CardThumb src={r.imageUrl} alt={r.name} size={30} />
                      <div className="min-w-0">
                        <Link href={`/inventory/${r.id}`} className="font-medium hover:underline">
                          {r.name}
                        </Link>
                        <div className="truncate text-xs text-ink-3">
                          {r.setName}
                          {r.number ? ` · #${r.number}` : ""}
                          {r.location ? ` · ${r.location}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td><GradeBadge {...r} /></td>
                  <td className="num">{r.quantity}</td>
                  <td className="num">{money(r.unitValue)}</td>
                  <td className="num font-medium">{money(total)}</td>
                  <td className="num">
                    <Change value={((r.unitValue ?? 0) - (r.prevUnitValue ?? r.unitValue ?? 0)) * r.quantity} />
                  </td>
                  {canSeeCost && (
                    <td className="num">
                      <CostCell id={r.id} value={r.unitCost} />
                    </td>
                  )}
                  {canSeeCost && (
                    <td className={`num ${profit == null ? "text-ink-3" : profit >= 0 ? "text-good" : "text-bad"}`}>
                      {profit == null ? "—" : money(profit, { sign: true })}
                    </td>
                  )}
                  <td className="max-w-[240px]">
                    <div className="flex flex-wrap gap-1">
                      {r.flags.filter((f) => REVIEW_FLAGS.includes(f) || f === "low_sales").map((f) => (
                        <FlagBadge key={f} flag={f} />
                      ))}
                      {!r.flags.length && <span className="text-xs text-ink-3">{r.method}</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Type a cost and press Enter / leave the field to save. */
function CostCell({ id, value }: { id: string; value: number | null }) {
  const [v, setV] = useState(value == null ? "" : String(value));
  const [saved, setSaved] = useState(value == null ? "" : String(value));
  const [pending, start] = useTransition();
  const [err, setErr] = useState(false);
  const save = () => {
    if (v === saved) return;
    start(async () => {
      const r = await setUnitCost(id, v);
      setErr(!!r?.error);
      if (!r?.error) setSaved(v);
    });
  };
  return (
    <input
      aria-label="Unit cost"
      className={`input !py-1 w-24 text-right ${err ? "border-bad" : ""} ${pending ? "opacity-60" : ""}`}
      placeholder="$ —"
      inputMode="decimal"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
