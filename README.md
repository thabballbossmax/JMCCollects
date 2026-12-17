# SlabDesk: inventory and P&L for TCG vendors

A web dashboard for a Pokémon and Dragon Ball card business. It imports inventory from a Collectr
showcase, prices every PSA slab and raw single once a day, and tracks cost basis, sales and profit.
Staff get their own logins.

## How prices are worked out

**PSA slabs.** Each card and grade is matched by name, number, set, language and printing
(holo vs. reverse holo, alt art, and so on). No cert numbers are needed.

| Source | Used for |
| --- | --- |
| **Komp** (komptcg.com) | The main value: Komp's value from its sold comps over the last 90 days (12 months if there were no sales in 90 days) |
| **Alt** (public Alt Value) | Cross-check |
| **Card Ladder** | Cross-check (needs your login, see below) |
| **Collectr** | Last-resort fallback, and a sanity check for cards with very few sales |

Rules, in order:
1. If Komp has a value and at least one of Alt or Card Ladder is within 25% of it, use Komp.
2. If every other source disagrees with Komp by more than 25%, flag the card *Sources disagree*.
   If Komp also has fewer than 3 sales, use the median of the other sources.
3. If Komp has fewer than 3 sales, no other source has a value, and Komp is more than 25% from
   Collectr, use Collectr and flag the card.
4. If Komp has no match, use the median of Alt and Card Ladder.
5. If no graded source has data, use Collectr's price and flag *No graded comps*.

**Raw singles** (assumed Near Mint unless you set a condition). They are priced from TCGplayer, English
printings only: the average of TCGplayer's **market price** and the **median of recent NM sales** when
there are at least 3 sales. If the two are more than 20% apart, the card is flagged. Market prices come
from tcgcsv.com, which mirrors TCGplayer's own price data once a day. In testing it matched TCGplayer's
live market price to within about 1%.

Anything flagged lands in **Needs review**. On a card's page you can see every source, open the
listing on Komp or Alt, pick a different match if one is wrong, or set a manual value.

## Collectr sync

- Imports every collection on the showcase you pick in **Settings**, or only the ones you tick.
- Quantity changes in Collectr are applied as *changes*. A sale recorded here is never undone by the
  next import.
- A card removed from Collectr is not deleted. It shows in **Needs review** so you can record the
  sale or remove it.

## Running it

You need a Postgres database and somewhere to host the web app. The daily price update runs as a
free GitHub Action.

### 1. Database

Create a free Postgres database on [Neon](https://neon.tech) or [Supabase](https://supabase.com) and
copy its connection string (`postgres://…`). On Supabase, use the *transaction pooler* string.

### 2. Web app

Deploy this repository to [Vercel](https://vercel.com) (or Render or Railway). Note that Vercel's free
Hobby plan is for non-commercial use, so a business should use a paid plan.

Set these environment variables:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | the connection string from step 1 |
| `ALLOW_SIGNUP` | `true` while you create your account, then `false` (staff join by invite link) |

Then create the tables once from your computer:

```bash
npm ci
```

```bash
DATABASE_URL="postgres://…" npm run db:migrate
```

Open the site, sign up, and paste your Collectr showcase link in **Settings**. Press **Sync now**
for the first import.

### 3. Daily update (GitHub Actions)

In the GitHub repository, open **Settings → Secrets and variables → Actions** and add:

| Secret | Required |
| --- | --- |
| `DATABASE_URL` | yes |
| `CARDLADDER_EMAIL` / `CARDLADDER_PASSWORD` | optional, for Card Ladder prices |

`.github/workflows/daily-sync.yml` runs every day at 21:17 UTC, just after TCGplayer's daily price
refresh. To run it by hand, open **Actions → Daily price update → Run workflow**.

## Team

- **Owner** can do everything, including changing members' roles and turning off their access (which also logs them out).
- **Manager** can do everything except change members: settings, sync, invites, price matches,
  manual values, deleting lines and undoing sales.
- **Staff** can view inventory, record sales and edit stock, location, notes and asking price. Cost
  basis and profit are hidden from staff unless an owner or manager turns that off in Settings.

Invite people from **Settings → Team**. Each invite link works once and expires after 7 days.

## Local development

```bash
cp .env.example .env.local
```

```bash
npm install && npm run db:migrate && npm run dev
```

```bash
npm run sync
```

`npm run sync -- --prices` skips the Collectr import. `npm run sync -- --org <id>` syncs one business.

## Notes

- Card Ladder requires a login and has bot protection. Its cross-check is not active yet, and the
  dashboard shows "Not connected yet" until it is.
- Prices come from public pages and APIs of third-party sites. Those can change without notice, and
  each site has its own terms of use. Check them before offering this to other businesses as a paid
  product.
