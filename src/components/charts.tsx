"use client";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { money, shortDate, longDate } from "@/lib/format";

/* Single-hue charts in the accent color; text in text tokens; recessive grid. */
const AXIS = { fontSize: 11, fill: "var(--text-3)" };
const compact = (n: number) =>
  Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(Math.abs(n) >= 10000 ? 0 : 1)}k` : `$${Math.round(n)}`;

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; swatch?: string }[] }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-medium text-ink">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-ink-2">
          {r.swatch && <span className="inline-block h-2 w-2 rounded-full" style={{ background: r.swatch }} />}
          <span>{r.label}</span>
          <span className="ml-auto pl-3 font-medium text-ink tabular-nums">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function ValueChart({ data }: { data: { asOf: string; totalValue: number; totalCost: number | null }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="valFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis dataKey="asOf" tickFormatter={shortDate} tick={AXIS} axisLine={false} tickLine={false} minTickGap={40} />
        <YAxis tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={52} domain={["auto", "auto"]} />
        <Tooltip
          cursor={{ stroke: "var(--text-3)", strokeDasharray: "3 3" }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <TipBox title={longDate(String(payload[0].payload.asOf))} rows={[{ label: "Inventory value", value: money(payload[0].payload.totalValue), swatch: "var(--accent)" }]} />
            ) : null
          }
        />
        <Area type="monotone" dataKey="totalValue" stroke="var(--accent)" strokeWidth={2} fill="url(#valFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Horizontal bars, one series (value by game / grade). Direct-labelled values; no legend needed. */
export function ShareBars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.label} className="group" title={`${d.label}: ${money(d.value)}`}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-ink-2">{d.label}</span>
            <span className="font-medium tabular-nums">{money(d.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div className="h-2 rounded-full bg-accent transition-opacity group-hover:opacity-80" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Sold comps over time as dots, with reference lines for the other sources. */
export function CompsChart({
  points,
  refs,
}: {
  points: { d: string; p: number; n: number }[];
  refs: { label: string; value: number; color: string }[];
}) {
  const data = points.map((x) => ({ t: new Date(x.d + "T12:00:00").getTime(), p: x.p, n: x.n, d: x.d }));
  return (
    <div>
      <ResponsiveContainer width="100%" height={220}>
        <ScatterChart margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(v) => shortDate(new Date(v))} tick={AXIS} axisLine={false} tickLine={false} minTickGap={40} />
          <YAxis dataKey="p" tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={52} domain={["auto", "auto"]} />
          <ZAxis dataKey="n" range={[64, 64]} />
          {refs.map((r) => (
            <ReferenceLine key={r.label} y={r.value} stroke={r.color} strokeDasharray="4 4" strokeWidth={1.5} />
          ))}
          <Tooltip
            cursor={false}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TipBox
                  title={longDate(String(payload[0].payload.d))}
                  rows={[
                    { label: "Price", value: money(payload[0].payload.p), swatch: "var(--accent)" },
                    { label: "Sales that day", value: String(payload[0].payload.n) },
                  ]}
                />
              ) : null
            }
          />
          <Scatter data={data} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
        </ScatterChart>
      </ResponsiveContainer>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" /> Komp sold comps
        </span>
        {refs.map((r) => (
          <span key={r.label} className="flex items-center gap-1.5">
            <svg width="16" height="4" aria-hidden>
              <line x1="0" y1="2" x2="16" y2="2" stroke={r.color} strokeWidth="2" strokeDasharray="4 3" />
            </svg>
            {r.label} {money(r.value)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Monthly revenue & profit - two series side by side, with a legend. */
export function SalesChart({ data, showProfit }: { data: { month: string; revenue: number; profit: number }[]; showProfit: boolean }) {
  return (
    <div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="month" tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={52} />
          <ReferenceLine y={0} stroke="var(--border)" />
          <Tooltip
            cursor={{ fill: "var(--surface-2)" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={String(label)}
                  rows={payload.map((p) => ({ label: p.dataKey === "revenue" ? "Revenue" : "Profit", value: money(Number(p.value)), swatch: String(p.color) }))}
                />
              ) : null
            }
          />
          <Bar dataKey="revenue" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          {showProfit && <Bar dataKey="profit" fill="#f47230" radius={[4, 4, 0, 0]} maxBarSize={28} />}
        </BarChart>
      </ResponsiveContainer>
      {showProfit && (
        <div className="mt-2 flex gap-4 text-xs text-ink-2">
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-accent" /> Revenue</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "#f47230" }} /> Profit</span>
        </div>
      )}
    </div>
  );
}
