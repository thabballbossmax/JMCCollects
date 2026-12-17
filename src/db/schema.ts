import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  numeric,
  jsonb,
  boolean,
  date,
  uniqueIndex,
  index,
  serial,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Tenancy & auth                                                      */
/* ------------------------------------------------------------------ */

export type OrgSettings = {
  /** Collectr showcase handle, e.g. "mj1104" (without @) */
  collectrHandle?: string;
  /** Collectr collection ids to import. Empty/undefined = all collections. */
  collectrCollections?: string[];
  /** % a slab's Komp value may differ from Alt/Card Ladder before it is flagged */
  slabTolerancePct?: number;
  /** % a raw card's recent-sales median may differ from market before it is flagged */
  rawTolerancePct?: number;
  /** Hide cost basis and profit from staff accounts */
  hideCostFromStaff?: boolean;
};

export const orgs = pgTable("orgs", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  settings: jsonb("settings").$type<OrgSettings>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Role = "owner" | "manager" | "staff";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<Role>().notNull().default("staff"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const sessions = pgTable("sessions", {
  /** sha256 of the session token; the raw token only lives in the cookie */
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const invites = pgTable("invites", {
  id: text("id").primaryKey(), // sha256 of invite token
  orgId: uuid("org_id")
    .notNull()
    .references(() => orgs.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role").$type<Role>().notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
});

/* ------------------------------------------------------------------ */
/* Card catalog (shared by every org)                                  */
/* ------------------------------------------------------------------ */

export const cards = pgTable(
  "cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Collectr product id. For English cards this equals TCGplayer's productId. */
    collectrProductId: text("collectr_product_id").notNull(),
    tcgplayerProductId: integer("tcgplayer_product_id"),
    tcgplayerCategoryId: integer("tcgplayer_category_id"),
    tcgplayerGroupId: integer("tcgplayer_group_id"),
    game: text("game").notNull(), // "Pokemon", "Dragon Ball Super Fusion World", ...
    setName: text("set_name").notNull(),
    name: text("name").notNull(),
    number: text("number"),
    rarity: text("rarity"),
    variant: text("variant"), // Holofoil, Reverse Holofoil, Foil, ...
    language: text("language").notNull().default("EN"),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cards_collectr_idx").on(t.collectrProductId)],
);

export type MatchCandidate = { key: string; label: string; score: number; sales?: number };

/** How a card is identified on an outside price source (Komp combo key, Alt asset id, ...) */
export const cardMatches = pgTable(
  "card_matches",
  {
    id: serial("id").primaryKey(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    source: text("source").$type<"komp" | "alt" | "cardladder">().notNull(),
    externalKey: text("external_key"), // null = searched, nothing found
    label: text("label"),
    confidence: numeric("confidence", { mode: "number" }),
    matchedBy: text("matched_by").$type<"auto" | "manual">().notNull().default("auto"),
    candidates: jsonb("candidates").$type<MatchCandidate[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("card_matches_card_source_idx").on(t.cardId, t.source)],
);

/* ------------------------------------------------------------------ */
/* Prices                                                              */
/* ------------------------------------------------------------------ */

export type PriceSource =
  | "komp"
  | "alt"
  | "cardladder"
  | "tcgplayer_market"
  | "tcgplayer_sales"
  | "collectr";

/**
 * One price quote from one source for one card+grade on one day.
 * gradeKey: "RAW:NM" for raw near mint, "PSA:10" for a PSA 10 slab.
 */
export const priceQuotes = pgTable(
  "price_quotes",
  {
    id: serial("id").primaryKey(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    gradeKey: text("grade_key").notNull(),
    source: text("source").$type<PriceSource>().notNull(),
    asOf: date("as_of").notNull(),
    price: numeric("price", { mode: "number" }),
    low: numeric("low", { mode: "number" }),
    high: numeric("high", { mode: "number" }),
    sampleSize: integer("sample_size"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("price_quotes_uniq").on(t.cardId, t.gradeKey, t.source, t.asOf),
    index("price_quotes_card_idx").on(t.cardId, t.gradeKey),
  ],
);

export type ValuationFlag =
  | "no_komp"
  | "komp_outlier"
  | "low_sales"
  | "no_slab_data"
  | "raw_divergence"
  | "no_raw_data"
  | "fallback_collectr";

/** The single number the dashboard uses for a card+grade on a day, and why. */
export const valuations = pgTable(
  "valuations",
  {
    id: serial("id").primaryKey(),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    gradeKey: text("grade_key").notNull(),
    asOf: date("as_of").notNull(),
    value: numeric("value", { mode: "number" }),
    method: text("method").notNull(),
    flags: jsonb("flags").$type<ValuationFlag[]>().notNull().default([]),
  },
  (t) => [uniqueIndex("valuations_uniq").on(t.cardId, t.gradeKey, t.asOf)],
);

/* ------------------------------------------------------------------ */
/* Inventory & sales (per org)                                         */
/* ------------------------------------------------------------------ */

export type ItemStatus = "in_stock" | "sold" | "removed";

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id),
    /** "raw" or "graded" */
    kind: text("kind").$type<"raw" | "graded">().notNull(),
    grader: text("grader"), // PSA
    grade: text("grade"), // "10", "9", ...
    condition: text("condition").notNull().default("NM"),
    gradeKey: text("grade_key").notNull(),
    quantity: integer("quantity").notNull().default(1),
    /** Cost per unit. Null until someone enters it. */
    unitCost: numeric("unit_cost", { mode: "number" }),
    acquiredAt: date("acquired_at"),
    /** Manual price that overrides the computed valuation */
    priceOverride: numeric("price_override", { mode: "number" }),
    listedPrice: numeric("listed_price", { mode: "number" }),
    location: text("location"),
    notes: text("notes"),
    status: text("status").$type<ItemStatus>().notNull().default("in_stock"),
    source: text("source").$type<"collectr" | "manual">().notNull().default("manual"),
    collectrCollection: text("collectr_collection"),
    /** collection|product|grade - unique per org for Collectr-synced rows */
    collectrKey: text("collectr_key"),
    /** Quantity Collectr reported at the last sync; Collectr changes are applied as deltas */
    lastCollectrQty: integer("last_collectr_qty"),
    /** Collectr's own market price at the last sync (for comparison) */
    collectrPrice: numeric("collectr_price", { mode: "number" }),
    lastSeenInCollectr: timestamp("last_seen_in_collectr", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("items_collectr_key_idx").on(t.orgId, t.collectrKey),
    index("items_org_idx").on(t.orgId, t.status),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => items.id, { onDelete: "set null" }),
    cardId: uuid("card_id").references(() => cards.id),
    title: text("title").notNull(),
    gradeLabel: text("grade_label").notNull(),
    quantity: integer("quantity").notNull().default(1),
    /** Total sale price for all units */
    salePrice: numeric("sale_price", { mode: "number" }).notNull(),
    fees: numeric("fees", { mode: "number" }).notNull().default(0),
    shippingCost: numeric("shipping_cost", { mode: "number" }).notNull().default(0),
    /** Total cost basis of the units sold, captured at the time of sale */
    costBasis: numeric("cost_basis", { mode: "number" }),
    /** Market value at the time of sale, for "sold vs market" reporting */
    marketValueAtSale: numeric("market_value_at_sale", { mode: "number" }),
    channel: text("channel").notNull().default("In person"),
    buyer: text("buyer"),
    notes: text("notes"),
    soldAt: date("sold_at").notNull(),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sales_org_idx").on(t.orgId, t.soldAt)],
);

/** Daily totals per org, for the value-over-time chart */
export const portfolioSnapshots = pgTable(
  "portfolio_snapshots",
  {
    id: serial("id").primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    asOf: date("as_of").notNull(),
    totalValue: numeric("total_value", { mode: "number" }).notNull(),
    rawValue: numeric("raw_value", { mode: "number" }).notNull(),
    gradedValue: numeric("graded_value", { mode: "number" }).notNull(),
    totalCost: numeric("total_cost", { mode: "number" }),
    itemCount: integer("item_count").notNull(),
  },
  (t) => [uniqueIndex("portfolio_snapshots_uniq").on(t.orgId, t.asOf)],
);

export const syncRuns = pgTable("sync_runs", {
  id: serial("id").primaryKey(),
  orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").$type<"running" | "ok" | "partial" | "failed">().notNull().default("running"),
  stats: jsonb("stats").$type<Record<string, number | string>>().notNull().default({}),
  log: text("log").notNull().default(""),
});
