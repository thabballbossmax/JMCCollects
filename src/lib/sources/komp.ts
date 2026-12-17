import type { MatchCandidate } from "@/db/schema";
import { getJson } from "./http";
import { cardNumberCore, isForeignLabel, nameTokens, printingScore, setTokens, type CardIdentity } from "./match";

/* Komp TCG (komptcg.com): verified sold comps for graded cards; "Komp Value" per card+grade. */

const SB = "https://csmoekhvptevicvpndrp.supabase.co";
const SB_READ = "https://csmoekhvptevicvpndrp-rr-us-east-2-riowu.supabase.co";
const APP = "https://app.komptcg.com";
const KEY = "sb_publishable_QqbXqhpQJX4FnVTGB-bSVQ_j-pV9FeI";

let session: Promise<string> | null = null;

/** Komp's web app signs every visitor in anonymously; do the same once per run. */
function token() {
  session ??= getJson<{ access_token: string }>(`${SB}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify({ data: {} }),
  }).then((r) => r.access_token);
  return session;
}

async function headers() {
  return {
    apikey: KEY,
    authorization: `Bearer ${await token()}`,
    "content-type": "application/json",
    origin: APP,
    referer: `${APP}/`,
    "x-client-info": "supabase-js-web/2.81.1",
  };
}

export type KompSale = {
  title: string;
  grade: string;
  grader: string;
  source: string;
  subject: string | null;
  brand: string | null;
  variety: string | null;
  number: string | null;
  combo_key: string;
  canonical_combo_key: string | null;
  sell_price: number;
  sell_date: string;
  sale_type: string | null;
  url: string | null;
};

export async function searchSales(query: string, limit = 60): Promise<KompSale[]> {
  const url = `${SB_READ}/rest/v1/rpc/search_sales?p_query=${encodeURIComponent(query)}&p_limit=${limit}&p_tag_tiers=true`;
  const res = await getJson<{ rows: KompSale[] }>(url, { headers: await headers() });
  return res?.rows ?? [];
}

/** Komp normalizes labels: lowercase, strip punctuation, collapse repeated characters ("2005" -> "205"). */
export const kompNorm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9#&]/g, "")
    .replace(/(.)\1+/g, "$1");

/** Find Komp's PSA combo key for a card. */
export async function matchCard(card: CardIdentity): Promise<{ best: MatchCandidate | null; candidates: MatchCandidate[] }> {
  const num = cardNumberCore(card.number);
  const name = nameTokens(card.name);
  const queries = [
    [name.join(" "), num, card.setName.replace(/\(.*?\)/g, "")].filter(Boolean).join(" "),
    [name.join(" "), num].filter(Boolean).join(" "),
    // PSA slabs of newer games are rare in the feed; asking for PSA surfaces them
    [name.join(" "), num, "psa"].filter(Boolean).join(" "),
  ];

  const scored = new Map<string, MatchCandidate & { rows: KompSale[] }>();
  for (const q of queries) {
    const rows = (await searchSales(q)).filter((r) => r.grader === "psa");
    const groups = new Map<string, KompSale[]>();
    for (const r of rows) {
      const k = r.canonical_combo_key || r.combo_key;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    for (const [key, rs] of groups) {
      if (scored.has(key)) continue;
      scored.set(key, { ...scoreKey(key, rs, card), rows: rs });
    }
    const top = [...scored.values()].sort((a, b) => b.score - a.score)[0];
    if (top && top.score >= 6) break; // good enough, skip the broader query
  }

  const candidates = [...scored.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ key, label, score, sales }) => ({ key, label, score: Math.round(score * 10) / 10, sales }));
  const best = candidates[0] && candidates[0].score >= 5 ? candidates[0] : null;
  return { best, candidates };
}

function scoreKey(key: string, rows: KompSale[], card: CardIdentity): MatchCandidate {
  const parts = key.split("|"); // year+brand | subject | variety | #number
  const keyNum = (parts[3] ?? "").replace(/^#/, "");
  const want = kompNorm(cardNumberCore(card.number) ?? "");
  let score = 0;

  // Card number (the strongest signal). Komp collapses repeats, so compare normalized forms.
  if (want && keyNum) {
    const wantNoLead = kompNorm(want.replace(/^0+/, ""));
    const haveNoLead = kompNorm(keyNum).replace(/^0+/, "");
    if (wantNoLead === haveNoLead) score += 6;
    else if (haveNoLead.endsWith(wantNoLead) || wantNoLead.endsWith(haveNoLead)) score += 3;
    else score -= 8;
  } else if (want) score -= 2;

  // Name tokens must appear in the subject part
  const subject = kompNorm(parts[1] ?? "");
  const toks = nameTokens(card.name).map(kompNorm).filter((x) => x.length > 1);
  if (toks.length) score += (3 * toks.filter((x) => subject.includes(x) || kompNorm(key).includes(x)).length) / toks.length;

  // Set tokens anywhere in the key
  const st = setTokens(card.setName).map(kompNorm).filter((x) => x.length > 2);
  if (st.length) score += (2 * st.filter((x) => kompNorm(key).includes(x)).length) / st.length;

  // Language
  const jp = /jp|japan|jpn/.test(key);
  if (card.language === "JP") score += jp ? 2 : -4;
  else {
    if (isForeignLabel(key)) score -= 6;
    if (jp) score -= 5;
  }

  // Alternate-art vs regular printing (matters for Dragon Ball, where both share a number)
  const wantsAlt = /alternate|alt art|parallel|super alternate|special/i.test(card.name);
  const keyAlt = /alt|paral|sp|special|serial/.test(parts[2] ?? "");
  if (/dragon ball/i.test(card.game)) score += wantsAlt === keyAlt ? 1.5 : -3;

  score += printingScore(key, card.variant);
  score += Math.min(2, Math.log10(rows.length + 1));
  const sample = rows[0];
  const label = [sample?.brand, sample?.subject, sample?.variety, sample?.number].filter(Boolean).join(" · ") || key;
  return { key, label, score, sales: rows.length };
}

export type KompValue = {
  comboKey: string;
  grade: string;
  value: number | null;
  previous: number | null;
  sales90: number;
  sales30: number;
  points: { d: string; n: number; p: number }[];
};

/** Komp value + 90-day history for many (comboKey, grade) pairs. */
export async function getValues(reqs: { comboKey: string; grade: string }[], days = 90): Promise<KompValue[]> {
  const out: KompValue[] = [];
  for (let i = 0; i < reqs.length; i += 20) {
    const batch = reqs.slice(i, i + 20);
    const res = await getJson<{
      results: {
        combo_key: string;
        grade: string;
        total_sales: number;
        current_price: number | null;
        previous_price: number | null;
        plot_points: { d: string; n: number; p: number }[];
      }[];
    }>(`${APP}/api/fn/get-card-price-history`, {
      method: "POST",
      headers: await headers(),
      body: JSON.stringify({ requests: batch.map((r) => ({ combo_key: r.comboKey, grade: r.grade, days })) }),
    });
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    for (const r of res?.results ?? []) {
      out.push({
        comboKey: r.combo_key,
        grade: String(r.grade),
        value: r.current_price ?? null,
        previous: r.previous_price ?? null,
        sales90: r.total_sales ?? 0,
        sales30: (r.plot_points ?? []).filter((p) => p.d >= cutoff).reduce((a, p) => a + (p.n ?? 0), 0),
        points: r.plot_points ?? [],
      });
    }
  }
  return out;
}

export const kompSearchUrl = (q: string) => `https://app.komptcg.com/sales?q=${encodeURIComponent(q)}`;
