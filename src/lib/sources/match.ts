/** What we know about a card when looking it up on an outside price source. */
export type CardIdentity = {
  name: string;
  number: string | null;
  setName: string;
  game: string;
  language: "EN" | "JP";
  /** Collectr/TCGplayer printing: "Holofoil", "Reverse Holofoil", "1st Edition Holofoil", "Normal", "Foil" */
  variant?: string | null;
};

/**
 * +1 when the label agrees with the wanted printing, -8 when it is clearly another printing
 * (reverse holo vs holo are different cards with very different prices), 0 when unknown.
 */
export function printingScore(label: string, variant: string | null | undefined): number {
  if (!variant) return 0;
  const l = label.toLowerCase();
  const labelRev = /rev(erse)?[ -]?(foil|holo)|revfoil|reverse/.test(l);
  const wantRev = /reverse/i.test(variant);
  if (wantRev) return labelRev ? 2 : /holo/.test(l) ? -8 : -1;
  if (labelRev) return -8;
  const want1st = /1st/i.test(variant);
  const label1st = /1st|first/.test(l);
  if (want1st !== label1st && /1st|first|unlimited/.test(l)) return -3;
  return 0;
}

const STOP = new Set([
  "the", "of", "and", "a", "jp", "alternate", "full", "art", "secret", "holo", "rare", "promo",
  "delta", "species", "special", "illustration", "super", "anniversary", "set", "1st", "2nd", "edition",
]);

/** "Lugia V (Alternate Full Art)" -> ["lugia", "v"]; "Son Goku - FB01-139 (Super Alternate Art)" -> ["son","goku"] */
export function nameTokens(name: string): string[] {
  return name
    .replace(/\(.*?\)/g, " ")
    .replace(/\b[A-Z]{2}\d{2}-\d{3}\b/gi, " ") // DBS card codes in the name
    .replace(/[:\-–—&,.'’]/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
}

export function setTokens(setName: string): string[] {
  return setName
    .replace(/\(.*?\)/g, " ")
    .replace(/^(sv|swsh|sm|xy|me)\d*[a-z]?:\s*/i, "")
    .toLowerCase()
    .split(/[\s:&-]+/)
    .filter((w) => w && !STOP.has(w) && !["pokemon", "promos", "promo", "black", "star"].includes(w));
}

/** "215/236" -> "215", "SM241" -> "SM241", "DPBP#295" -> "295", "GG30/GG70" -> "GG30", "FB01-139" -> "FB01-139" */
export function cardNumberCore(n: string | null): string | null {
  if (!n) return null;
  let s = n.trim();
  if (s.includes("#")) s = s.split("#").pop()!;
  s = s.split("/")[0];
  return s || null;
}

const FOREIGN = /german|french|italian|spanish|portugu|korean|chinese|thai|indonesian|dutch|polish|russian|-it\b|-de\b|-fr\b|-es\b/;
export const isForeignLabel = (s: string) => FOREIGN.test(s.toLowerCase());

export const isJapaneseCard = (name: string, setName: string, productId: string) =>
  /\(JP\)|japanese|\bjpn?\b/i.test(name + " " + setName) || Number(productId) >= 10_000_000;
