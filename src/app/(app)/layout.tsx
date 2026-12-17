import { requireUser } from "@/lib/auth";
import { reviewCount } from "@/lib/review";
import { getLastSync } from "@/lib/queries";
import { timeAgo } from "@/lib/format";
import { Nav } from "@/components/nav";
import { logout } from "../(auth)/actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const [count, sync] = await Promise.all([reviewCount(user.orgId), getLastSync(user.orgId)]);
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="shrink-0 bg-[var(--sidebar)] md:w-60">
        <div className="flex flex-col gap-4 p-3 md:sticky md:top-0 md:h-screen md:p-4">
        <div className="flex items-center gap-2 px-1 md:px-2 md:pt-1">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
            <rect x="6" y="3" width="20" height="26" rx="3" fill="var(--accent)" />
            <rect x="9" y="6" width="14" height="5" rx="1" fill="#fff" opacity=".9" />
            <rect x="9" y="13" width="14" height="13" rx="1.5" fill="#fff" opacity=".35" />
          </svg>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{user.orgName}</div>
            <div className="text-[11px] text-[var(--sidebar-text)] opacity-70">SlabDesk</div>
          </div>
        </div>
        <Nav reviewCount={count} />
        <div className="mt-auto hidden space-y-3 px-2 text-xs text-[var(--sidebar-text)] md:block">
          <div className="opacity-70">
            Prices updated {timeAgo(sync?.finishedAt ?? null)}
            {sync?.status && sync.status !== "ok" && sync.status !== "running" && <span> · {sync.status}</span>}
          </div>
          <div className="flex items-center justify-between border-t border-white/10 pt-3">
            <div className="min-w-0">
              <div className="truncate text-white">{user.name}</div>
              <div className="capitalize opacity-70">{user.role}</div>
            </div>
            <form action={logout}>
              <button className="rounded-md px-2 py-1 hover:bg-white/10">Log out</button>
            </form>
          </div>
        </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
    </div>
  );
}
