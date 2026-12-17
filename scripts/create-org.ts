/** Create a business + owner account from the command line (the web signup page does the same). */
import { db, t, sql } from "@/db";
import bcrypt from "bcryptjs";

async function main() {
  const [name, email, password, collectr] = process.argv.slice(2);
  if (!name || !email || !password) {
    console.log('Usage: npm run create-org -- "Business name" owner@email.com password [collectr-handle]');
    process.exit(1);
  }
  const [org] = await db.insert(t.orgs).values({ name, settings: collectr ? { collectrHandle: collectr } : {} }).returning();
  await db.insert(t.users).values({ orgId: org.id, email: email.toLowerCase(), name: email.split("@")[0], passwordHash: await bcrypt.hash(password, 11), role: "owner" });
  console.log(`Created org ${org.id}`);
  await sql.end();
}
main();
