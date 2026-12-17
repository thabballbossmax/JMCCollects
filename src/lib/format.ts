const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** $1,234 for big numbers, $12.34 for small ones */
export function money(n: number | null | undefined, opts: { cents?: boolean; sign?: boolean } = {}) {
  if (n == null || !Number.isFinite(n)) return "—";
  const f = opts.cents ?? Math.abs(n) < 1000 ? usd2 : usd0;
  const s = f.format(Math.abs(n));
  if (n < 0) return `−${s}`;
  return opts.sign && n > 0 ? `+${s}` : s;
}

export function pct(n: number | null | undefined, opts: { sign?: boolean } = {}) {
  if (n == null || !Number.isFinite(n)) return "—";
  const s = `${Math.abs(n * 100).toFixed(Math.abs(n) < 0.1 ? 1 : 0)}%`;
  if (n < 0) return `−${s}`;
  return opts.sign && n > 0 ? `+${s}` : s;
}

export const shortDate = (d: string | Date) =>
  new Date(typeof d === "string" && d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const longDate = (d: string | Date) =>
  new Date(typeof d === "string" && d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function timeAgo(d: Date | string | null) {
  if (!d) return "never";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 1.5) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** Date n days ago as YYYY-MM-DD. */
export const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
