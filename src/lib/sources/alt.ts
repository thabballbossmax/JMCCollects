import type { MatchCandidate } from "@/db/schema";
import { getJson, sleep } from "./http";
import { cardNumberCore, isForeignLabel, nameTokens, printingScore, setTokens, type CardIdentity } from "./match";

/* Alt (alt.xyz): public "Alt Value" per asset + grade. */

const GQL = "https://alt-platform-server.production.internal.onlyalt.com/graphql/";
const HEADERS = { "content-type": "application/json", origin: "https://alt.xyz", referer: "https://alt.xyz/" };

async function gql<T>(op: string, query: string, variables: Record<string, unknown>): Promise<T> {
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await getJson<{ data: T; errors?: { message: string }[] }>(GQL + op, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ operationName: op, query, variables }),
    });
    if (!res.errors?.length) return res.data;
    last = res.errors[0].message;
    await sleep(1500 * (attempt + 1)); // Alt's server returns sporadic database errors; retry
  }
  throw new Error(`Alt ${op}: ${last.slice(0, 200)}`);
}

type SearchCfg = { host: string; apiKey: string; collection: string; expiresAt: number };
let cfg: Promise<SearchCfg> | null = null;

function searchConfig() {
  cfg ??= gql<{
    serviceConfig: {
      search: { assetSearch: { clientConfig: { nodes: { host: string }[]; apiKey: string }; collectionName: string; expiresAt: number } };
    };
  }>(
    "SearchServiceConfig",
    "query SearchServiceConfig { serviceConfig { search { assetSearch { clientConfig { nodes { host } apiKey } collectionName expiresAt } } } }",
    {},
  ).then((d) => {
    const a = d.serviceConfig.search.assetSearch;
    return { host: a.clientConfig.nodes[0].host, apiKey: a.clientConfig.apiKey, collection: a.collectionName, expiresAt: a.expiresAt };
  });
  return cfg;
}

type AltAsset = { id: string; name: string; brand: string; cardNumber: string; subject: string; variety: string; year: number; pop?: number };

export async function searchAssets(q: string, perPage = 20): Promise<AltAsset[]> {
  let c = await searchConfig();
  if (c.expiresAt * 1000 < Date.now() + 60_000) {
    cfg = null;
    c = await searchConfig();
  }
  const res = await getJson<{ results: { hits?: { document: AltAsset }[] }[] }>(
    `https://${c.host}/multi_search?collection=${c.collection}&x-typesense-api-key=${encodeURIComponent(c.apiKey)}`,
    {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ searches: [{ q, preset: "asset_recommended", per_page: perPage, page: 1 }] }),
    },
  );
  return res.results?.[0]?.hits?.map((h) => h.document) ?? [];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function matchCard(card: CardIdentity): Promise<{ best: MatchCandidate | null; candidates: MatchCandidate[] }> {
  const num = cardNumberCore(card.number);
  const toks = nameTokens(card.name);
  const q = [toks.join(" "), num].filter(Boolean).join(" ");
  const assets = [
    ...(await searchAssets(`${q} ${card.setName.replace(/\(.*?\)/g, "")}`)),
    ...(await searchAssets(q)),
  ];
  const seen = new Set<string>();
  const cands: MatchCandidate[] = [];
  for (const a of assets) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    let score = 0;
    const label = a.name;
    if (num) {
      const want = norm(num).replace(/^0+/, "");
      const have = norm(a.cardNumber ?? "").replace(/^0+/, "");
      score += want === have ? 6 : have.endsWith(want) || want.endsWith(have) ? 2 : -8;
    }
    const nm = norm(a.subject + " " + a.name);
    if (toks.length) score += (3 * toks.filter((x) => nm.includes(norm(x))).length) / toks.length;
    const st = setTokens(card.setName);
    if (st.length) score += (2 * st.filter((x) => norm(a.brand + a.name).includes(norm(x))).length) / st.length;
    const jp = /japanese|japan/i.test(a.brand + a.name);
    if (card.language === "JP") score += jp ? 2 : -4;
    else if (jp || isForeignLabel(a.brand + " " + a.name)) score -= 6;
    score += printingScore(a.name + " " + (a.variety ?? ""), card.variant);
    if (a.pop) score += Math.min(1, Math.log10(a.pop + 1) / 4);
    cands.push({ key: a.id, label, score: Math.round(score * 10) / 10 });
  }
  cands.sort((a, b) => b.score - a.score);
  return { best: cands[0] && cands[0].score >= 5 ? cands[0] : null, candidates: cands.slice(0, 8) };
}

const VALUE_QUERY = `query AssetDetails($id: ID!, $tsFilter: TimeSeriesFilter!) {
  asset(id: $id) { id name altValueInfo(tsFilter: $tsFilter) { currentAltValue confidenceData { currentConfidenceMetric currentErrorLowerBound currentErrorUpperBound } } }
}`;

export type AltValue = { value: number | null; low: number | null; high: number | null; confidence: number | null };

export async function getValue(assetId: string, grader: string, grade: string): Promise<AltValue> {
  const gradeNumber = Number(grade).toFixed(1);
  const d = await gql<{
    asset: {
      altValueInfo: {
        currentAltValue: number | null;
        confidenceData: { currentConfidenceMetric: number | null; currentErrorLowerBound: number | null; currentErrorUpperBound: number | null } | null;
      } | null;
    } | null;
  }>("AssetDetails", VALUE_QUERY, { id: assetId, tsFilter: { autograph: null, gradeNumber, gradingCompany: grader.toUpperCase() } });
  const v = d.asset?.altValueInfo;
  return {
    value: v?.currentAltValue ?? null,
    low: v?.confidenceData?.currentErrorLowerBound ?? null,
    high: v?.confidenceData?.currentErrorUpperBound ?? null,
    confidence: v?.confidenceData?.currentConfidenceMetric ?? null,
  };
}

export const altAssetUrl = (id: string) => `https://alt.xyz/research/${id}`;
