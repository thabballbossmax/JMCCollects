import { BROWSER_UA, getJson } from "./http";

const API = "https://api-v2.getcollectr.com";
const ANON = "00000000-0000-0000-0000-000000000000";
const HEADERS = {
  origin: "https://app.getcollectr.com",
  referer: "https://app.getcollectr.com/",
  "x-collectr-username": ANON,
  "accept-language": "en-US,en;q=0.9",
  "sec-fetch-site": "same-site",
  "sec-fetch-mode": "cors",
  "sec-fetch-dest": "empty",
};

export type CollectrProduct = {
  product_id: string;
  catalog_category_name: string;
  catalog_group: string;
  catalog_group_id: string;
  product_name: string;
  image_url: string | null;
  card_number: string | null;
  rarity: string | null;
  quantity: string;
  grade_id: string | null;
  grade_company: string | null;
  market_price: string;
  price_override: string | null;
  card_condition: string | null;
  product_sub_type: string | null;
  is_card: boolean;
  web_slug_category: string;
};

type ShowcasePage = {
  user: string;
  handle: string;
  collections: { id: string; name: string; default: boolean }[];
  products: CollectrProduct[];
};

export type GradeScale = { id: string; company_symbol: string; grade_value: string; label: string; grade_name: string };

export async function getGradeScales(): Promise<Map<string, GradeScale>> {
  const res = await getJson<{ data: GradeScale[] }>(`${API}/data/grading-scales`, { headers: HEADERS });
  return new Map(res.data.map((g) => [String(g.id), g]));
}

/**
 * Showcase owner + collection list. The API only answers with a collection id, so read the
 * list from the public showcase page (works with the @handle or the profile UUID).
 */
export async function getShowcaseInfo(handleOrId: string) {
  const h = handleOrId.replace(/^@/, "");
  const path = /^[0-9a-f-]{36}$/i.test(h) ? h : `@${encodeURIComponent(h)}`;
  const res = await fetch(`https://app.getcollectr.com/showcase/profile/${path}`, {
    headers: { "user-agent": BROWSER_UA, "accept-language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Collectr showcase page returned HTTP ${res.status}`);
  const html = (await res.text()).replace(/\\"/g, '"');
  const cm = html.match(/"collections":(\[[^\]]*\])/);
  if (!cm) {
    // Profile-UUID links render a shell that points at the @handle page; follow it once.
    const handleLink = html.match(/showcase\/profile\/@([A-Za-z0-9_.-]+)/)?.[1];
    if (handleLink && path !== `@${handleLink}`) return getShowcaseInfo(handleLink);
    throw new Error("Could not read this Collectr showcase. Is it public?");
  }
  const collections = JSON.parse(cm[1]) as { id: string; name: string; default: boolean }[];
  const handle = html.match(/"handle":"([^"]+)"/)?.[1] ?? h;
  const user = html.match(/"user":"([^"]*)"/)?.[1] ?? handle;
  return { user, handle, collections };
}

/** All products in one showcase collection (Collectr pages 30 at a time). */
export async function getCollectionProducts(handle: string, collectionId: string): Promise<CollectrProduct[]> {
  const h = handle.replace(/^@/, "");
  const all: CollectrProduct[] = [];
  const limit = 30; // Collectr rejects any other page size
  for (let offset = 0; offset < 20000; offset += limit) {
    const page = await getJson<ShowcasePage>(
      `${API}/data/showcase/@${encodeURIComponent(h)}?offset=${offset}&limit=${limit}&id=${collectionId}&filters=&unstackedView=true&username=${ANON}`,
      { headers: HEADERS },
    );
    all.push(...page.products);
    if (page.products.length < limit) break;
  }
  return all;
}

/** Accepts "mj1104", "@mj1104", a profile UUID or a full showcase URL. */
export function parseCollectrHandle(input: string): string | null {
  const s = input.trim();
  const m = s.match(/showcase\/profile\/@?([^/?#]+)/);
  const h = (m ? m[1] : s).replace(/^@/, "");
  return h ? decodeURIComponent(h) : null;
}

export async function resolveHandle(input: string): Promise<string> {
  const h = parseCollectrHandle(input);
  if (!h) throw new Error("Enter your Collectr showcase link or @handle");
  return (await getShowcaseInfo(h)).handle;
}
