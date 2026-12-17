import type { ReactNode } from "react";
import type { ValuationFlag } from "@/db/schema";
import { FLAG_LABELS } from "@/lib/pricing";
import { money, pct } from "@/lib/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="text-xs font-medium text-ink-3">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-2">{sub}</div>}
    </div>
  );
}

/** Money change with an arrow; color is never the only signal. */
export function Change({ value, base, money: isMoney = true }: { value: number; base?: number | null; money?: boolean }) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) return <span className="text-ink-3">—</span>;
  const up = value > 0;
  const rel = base ? value / base : null;
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap ${up ? "text-good" : "text-bad"}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      {isMoney ? money(Math.abs(value)) : null}
      {rel != null && <span className="opacity-80">{isMoney ? ` (${pct(Math.abs(rel))})` : pct(Math.abs(rel))}</span>}
      <span className="sr-only">{up ? "up" : "down"}</span>
    </span>
  );
}

const FLAG_TONE: Partial<Record<ValuationFlag, "warn" | "bad">> = {
  komp_outlier: "warn",
  raw_divergence: "warn",
  low_sales: "warn",
  no_komp: "bad",
  no_slab_data: "bad",
  no_raw_data: "bad",
};

export function FlagBadge({ flag }: { flag: ValuationFlag }) {
  const tone = FLAG_TONE[flag];
  const cls = tone === "bad" ? "bg-bad-soft text-bad" : tone === "warn" ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}>
      <span aria-hidden>{tone === "bad" ? "●" : "▲"}</span>
      {FLAG_LABELS[flag]}
    </span>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: "accent" | "good" | "bad" | "warn" }) {
  const cls =
    tone === "accent"
      ? "bg-accent-soft text-accent-ink"
      : tone === "good"
        ? "bg-good-soft text-good"
        : tone === "bad"
          ? "bg-bad-soft text-bad"
          : tone === "warn"
            ? "bg-warn-soft text-warn"
            : "bg-surface-2 text-ink-2";
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${cls}`}>{children}</span>;
}

export function GradeBadge({ kind, grader, grade, condition }: { kind: string; grader: string | null; grade: string | null; condition: string }) {
  return kind === "graded" ? <Badge tone="accent">{`${grader} ${grade}`}</Badge> : <Badge>{`Raw ${condition}`}</Badge>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="text-sm font-medium">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-ink-2">{children}</div>}
    </div>
  );
}

export function CardThumb({ src, alt, size = 36 }: { src: string | null; alt: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={size} height={Math.round(size * 1.4)} loading="lazy" className="rounded-[3px] bg-surface-2 object-cover" style={{ width: size, height: Math.round(size * 1.4) }} />
  ) : (
    <div className="rounded-[3px] bg-surface-2" style={{ width: size, height: Math.round(size * 1.4) }} />
  );
}
