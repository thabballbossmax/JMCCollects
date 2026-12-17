"use client";
import { useActionState, useState, useTransition } from "react";
import type { OrgSettings, Role } from "@/db/schema";
import { createInvite, syncNow, updateMember, updateSettings, type ActionResult } from "../actions";

function Msg({ state }: { state: ActionResult }) {
  if (!state) return null;
  return state.error ? (
    <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">{state.error}</p>
  ) : state.message ? (
    <p className="rounded-lg bg-good-soft px-3 py-2 text-sm text-good" role="status">✓ {state.message}</p>
  ) : null;
}

export function SettingsForm({
  name,
  settings,
  collections,
  collectrError,
}: {
  name: string;
  settings: OrgSettings;
  collections: { id: string; name: string }[];
  collectrError: string | null;
}) {
  const [state, action, pending] = useActionState(updateSettings, undefined);
  const chosen = settings.collectrCollections ?? [];
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="label">Business name</span>
        <input className="input" name="name" defaultValue={name} required />
      </label>
      <label className="block">
        <span className="label">Collectr showcase link</span>
        <input className="input" name="collectr" defaultValue={settings.collectrHandle ?? ""} placeholder="https://app.getcollectr.com/showcase/profile/…" />
        <span className="mt-1 block text-xs text-ink-3">Your showcase must be public. Cards, grades and quantities are imported from it daily.</span>
        {collectrError && <span className="mt-1 block text-xs text-bad">{collectrError}</span>}
      </label>
      {collections.length > 0 && (
        <fieldset>
          <span className="label">Collections to import</span>
          <input type="hidden" name="collectionsShown" value="1" />
          <div className="flex flex-wrap gap-2">
            {collections.map((c) => (
              <label key={c.id} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm">
                <input type="checkbox" name="collections" value={c.id} defaultChecked={!chosen.length || chosen.includes(c.id)} />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className="label">Flag slab when Komp differs by more than</span>
          <div className="flex items-center gap-1.5">
            <input className="input w-20" name="slabTolerancePct" type="number" min={5} max={100} defaultValue={settings.slabTolerancePct ?? 25} /> %
          </div>
          <span className="mt-1 block text-xs text-ink-3">vs Alt / Card Ladder</span>
        </label>
        <label>
          <span className="label">Flag raw card when recent sales differ by more than</span>
          <div className="flex items-center gap-1.5">
            <input className="input w-20" name="rawTolerancePct" type="number" min={5} max={100} defaultValue={settings.rawTolerancePct ?? 20} /> %
          </div>
          <span className="mt-1 block text-xs text-ink-3">vs TCGplayer market</span>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="hideCostFromStaff" defaultChecked={settings.hideCostFromStaff ?? true} />
        Hide cost basis and profit from staff accounts
      </label>
      <Msg state={state} />
      <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
    </form>
  );
}

export function SyncButton() {
  const [state, setState] = useState<ActionResult>();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <button className="btn" disabled={pending} onClick={() => start(async () => setState(await syncNow()))}>
        {pending ? "Syncing… (about a minute)" : "Sync now"}
      </button>
      {state?.message && !pending && <span className="max-w-xs text-right text-xs text-ink-2">{state.message}</span>}
    </div>
  );
}

export function InviteForm({ canInviteManager }: { canInviteManager: boolean }) {
  const [state, action, pending] = useActionState(createInvite, undefined);
  const link = state && "link" in state && state.link ? `${typeof window !== "undefined" ? window.location.origin : ""}${state.link}` : null;
  return (
    <form action={action} className="space-y-2">
      <span className="label">Invite someone</span>
      <div className="flex gap-2">
        <input className="input" name="email" type="email" placeholder="staff@email.com" required />
        <select className="input w-auto" name="role" defaultValue="staff">
          <option value="staff">Staff</option>
          {canInviteManager && <option value="manager">Manager</option>}
        </select>
        <button className="btn" disabled={pending}>Invite</button>
      </div>
      <p className="text-xs text-ink-3">Staff can view inventory and record sales. Managers can also edit prices, settings and the team.</p>
      <Msg state={state} />
      {link && <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />}
    </form>
  );
}

export function MemberRow({
  member,
  isMe,
  canEdit,
}: {
  member: { id: string; name: string; email: string; role: Role; active: boolean };
  isMe: boolean;
  canEdit: boolean;
}) {
  const [pending, start] = useTransition();
  const submit = (k: string, v: string) =>
    start(async () => {
      const f = new FormData();
      f.set(k, v);
      await updateMember(member.id, f);
    });
  return (
    <li className={`flex items-center gap-3 py-2 text-sm ${member.active ? "" : "opacity-50"}`}>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{member.name}{isMe && <span className="text-ink-3"> (you)</span>}</div>
        <div className="truncate text-xs text-ink-3">{member.email}</div>
      </div>
      {canEdit && !isMe && member.role !== "owner" ? (
        <>
          <select className="input w-auto" defaultValue={member.role} disabled={pending} onChange={(e) => submit("role", e.target.value)}>
            <option value="staff">Staff</option>
            <option value="manager">Manager</option>
          </select>
          <button className="text-xs text-ink-2 hover:text-bad" disabled={pending} onClick={() => submit("active", String(!member.active))}>
            {member.active ? "Deactivate" : "Reactivate"}
          </button>
        </>
      ) : (
        <span className="text-xs capitalize text-ink-2">{member.role}</span>
      )}
    </li>
  );
}
