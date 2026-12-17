/**
 * Daily job: import from Collectr, fetch prices from Komp / Alt / Card Ladder / TCGplayer,
 * compute valuations and a portfolio snapshot.
 *
 *   npm run sync                 # every org
 *   npm run sync -- --org <id>   # one org
 *   npm run sync -- --prices     # skip the Collectr import
 */
import { runSync } from "@/lib/sync";
import { sql } from "@/db";

async function main() {
  const args = process.argv.slice(2);
  const orgIdx = args.indexOf("--org");
  const res = await runSync({ orgId: orgIdx >= 0 ? args[orgIdx + 1] : undefined, skipImport: args.includes("--prices") });
  console.log(`\nSync finished: ${res.status}`, res.stats);
  await sql.end();
  process.exit(res.status === "failed" ? 1 : 0);
}
main();
