import { desc, eq, and, isNull, gt } from "drizzle-orm";
import { db, t } from "@/db";
import { requireUser } from "@/lib/auth";
import { getShowcaseInfo, parseCollectrHandle } from "@/lib/sources/collectr";
import { longDate, timeAgo } from "@/lib/format";
import { Badge, PageHeader } from "@/components/ui";
import { InviteForm, MemberRow, SettingsForm, SyncButton } from "./forms";

export const metadata = { title: "Settings" };

// "Sync now" runs the full import + pricing in this request; allow up to 5 minutes on Vercel.
export const maxDuration = 300;

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const user = await requireUser(["owner", "manager"]);
  const sp = await searchParams;
  const [org] = await db.select().from(t.orgs).where(eq(t.orgs.id, user.orgId));
  const members = await db.select().from(t.users).where(eq(t.users.orgId, user.orgId)).orderBy(t.users.createdAt);
  const invites = await db
    .select()
    .from(t.invites)
    .where(and(eq(t.invites.orgId, user.orgId), isNull(t.invites.acceptedAt), gt(t.invites.expiresAt, new Date())));
  const runs = await db.select().from(t.syncRuns).where(eq(t.syncRuns.orgId, user.orgId)).orderBy(desc(t.syncRuns.startedAt)).limit(5);
  const globalRuns = await db.select().from(t.syncRuns).where(isNull(t.syncRuns.orgId)).orderBy(desc(t.syncRuns.startedAt)).limit(5);
  const allRuns = [...runs, ...globalRuns].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime()).slice(0, 6);

  let collections: { id: string; name: string }[] = [];
  let collectrError: string | null = null;
  const h = org.settings.collectrHandle ? parseCollectrHandle(org.settings.collectrHandle) : null;
  if (h) {
    try {
      collections = (await getShowcaseInfo(h)).collections;
    } catch (e) {
      collectrError = (e as Error).message;
    }
  }

  return (
    <>
      <PageHeader title="Settings" />
      {sp.welcome && (
        <div className="mb-4 rounded-lg bg-accent-soft px-4 py-3 text-sm text-accent-ink">
          Welcome! Add your Collectr showcase link below, save, then press <b>Sync now</b> to import your cards and prices.
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-sm font-semibold">Business & pricing</h2>
          <SettingsForm
            name={org.name}
            settings={org.settings}
            collections={collections}
            collectrError={collectrError}
          />
        </section>

        <div className="space-y-4">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Daily price update</h2>
              <SyncButton />
            </div>
            <p className="mb-3 text-xs text-ink-2">
              Runs automatically every morning: imports your Collectr showcase, then prices slabs (Komp first, checked against Alt and Card Ladder) and raw cards (TCGplayer market + recent sales).
            </p>
            <ul className="divide-y divide-line text-sm">
              {allRuns.map((r) => (
                <li key={r.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer items-center gap-2">
                      <Badge tone={r.status === "ok" ? "good" : r.status === "running" ? "accent" : r.status === "partial" ? "warn" : "bad"}>{r.status}</Badge>
                      <span>{longDate(r.startedAt)}</span>
                      <span className="text-ink-3">{timeAgo(r.startedAt)}</span>
                      <span className="ml-auto text-xs text-ink-3">{r.stats.komp ?? 0} Komp · {r.stats.alt ?? 0} Alt · {r.stats.tcgplayer ?? 0} TCGplayer</span>
                    </summary>
                    <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-surface-2 p-2 text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2">{r.log || "(no log)"}</pre>
                  </details>
                </li>
              ))}
              {!allRuns.length && <li className="py-2 text-ink-3">No syncs yet.</li>}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold">Team</h2>
            <ul className="mb-4 divide-y divide-line">
              {members.map((m) => (
                <MemberRow key={m.id} member={{ id: m.id, name: m.name, email: m.email, role: m.role, active: m.active }} isMe={m.id === user.id} canEdit={user.role === "owner"} />
              ))}
              {invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-ink-2">{i.email}</span>
                  <span className="text-xs text-ink-3">invited as {i.role} · expires {longDate(i.expiresAt)}</span>
                </li>
              ))}
            </ul>
            <InviteForm canInviteManager={user.role === "owner"} />
          </section>
        </div>
      </div>
    </>
  );
}
