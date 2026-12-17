"use client";
import { useActionState, useState, useTransition } from "react";
import type { MatchCandidate } from "@/db/schema";
import { deleteItem, recordSale, setMatch, updateItem, type ActionResult } from "../../actions";

function Msg({ state }: { state: ActionResult }) {
  if (!state) return null;
  return state.error ? (
    <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">{state.error}</p>
  ) : state.message ? (
    <p className="rounded-lg bg-good-soft px-3 py-2 text-sm text-good" role="status">✓ {state.message}</p>
  ) : null;
}

const num = (v: number | null | undefined) => (v == null ? "" : String(v));

export function ItemForm({
  itemId,
  canSeeCost,
  canOverride,
  values,
}: {
  itemId: string;
  canSeeCost: boolean;
  canOverride: boolean;
  values: { quantity: number; unitCost: number | null; acquiredAt: string | null; priceOverride: number | null; listedPrice: number | null; location: string | null; notes: string | null };
}) {
  const [state, action, pending] = useActionState(updateItem.bind(null, itemId), undefined);
  return (
    <form action={action} className="space-y-3">
      {canSeeCost && (
        <div className="grid grid-cols-2 gap-2">
          <label><span className="label">Cost each ($)</span><input className="input" name="unitCost" inputMode="decimal" defaultValue={num(values.unitCost)} placeholder="What you paid" /></label>
          <label><span className="label">Bought on</span><input className="input" type="date" name="acquiredAt" defaultValue={values.acquiredAt ?? ""} /></label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label><span className="label">In stock</span><input className="input" name="quantity" type="number" min={0} step={1} defaultValue={values.quantity} /></label>
        <label><span className="label">Asking price ($)</span><input className="input" name="listedPrice" inputMode="decimal" defaultValue={num(values.listedPrice)} /></label>
      </div>
      {canOverride && (
        <label className="block"><span className="label">Manual value ($)</span><input className="input" name="priceOverride" inputMode="decimal" defaultValue={num(values.priceOverride)} placeholder="Auto: priced from Komp / TCGplayer" /></label>
      )}
      <label className="block"><span className="label">Location</span><input className="input" name="location" defaultValue={values.location ?? ""} placeholder="e.g. Case 2, binder B" /></label>
      <label className="block"><span className="label">Notes</span><textarea className="input min-h-16" name="notes" defaultValue={values.notes ?? ""} /></label>
      <Msg state={state} />
      <button className="btn w-full" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
    </form>
  );
}

const CHANNELS = ["In person", "Card show", "eBay", "TCGplayer", "Whatnot", "Instagram", "Facebook", "Trade", "Other"];

export function SaleForm({ itemId, maxQty, suggested }: { itemId: string; maxQty: number; suggested: number | null }) {
  const [state, action, pending] = useActionState(recordSale.bind(null, itemId), undefined);
  const [today] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  return (
    <form action={action} className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <label><span className="label">Qty</span><input className="input" name="quantity" type="number" min={1} max={maxQty} defaultValue={1} /></label>
        <label className="col-span-2"><span className="label">Sold for, total ($)</span><input className="input" name="salePrice" inputMode="decimal" required placeholder={suggested ? suggested.toFixed(2) : ""} /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label><span className="label">Fees ($)</span><input className="input" name="fees" inputMode="decimal" placeholder="0" /></label>
        <label><span className="label">Shipping you paid ($)</span><input className="input" name="shippingCost" inputMode="decimal" placeholder="0" /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label><span className="label">Where</span><select className="input" name="channel" defaultValue="In person">{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label><span className="label">Date</span><input className="input" type="date" name="soldAt" defaultValue={today} /></label>
      </div>
      <label className="block"><span className="label">Buyer (optional)</span><input className="input" name="buyer" /></label>
      <input type="hidden" name="notes" value="" />
      <Msg state={state} />
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Record sale"}</button>
    </form>
  );
}

export function MatchPicker({
  cardId,
  source,
  current,
  manual,
  candidates,
}: {
  cardId: string;
  source: "komp" | "alt";
  current: string | null;
  manual: boolean;
  candidates: MatchCandidate[];
}) {
  const [value, setValue] = useState(current ?? "");
  const [pending, start] = useTransition();
  const name = source === "komp" ? "Komp" : "Alt";
  const options = [...candidates];
  if (current && !options.some((c) => c.key === current)) options.unshift({ key: current, label: current, score: 0 });
  return (
    <div>
      <div className="label">
        {name} {manual && <span className="text-accent-ink">· set by hand</span>}
      </div>
      <select className="input" value={value} onChange={(e) => setValue(e.target.value)} disabled={pending}>
        <option value="">Not on {name} / ignore</option>
        {options.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
            {c.sales ? ` (${c.sales} sales)` : ""}
          </option>
        ))}
      </select>
      {value !== (current ?? "") && (
        <button className="btn mt-2 w-full" disabled={pending} onClick={() => start(() => setMatch(cardId, source, value || null))}>
          {pending ? "Updating prices…" : `Use this ${name} match`}
        </button>
      )}
    </div>
  );
}

export function DeleteItemButton({ itemId }: { itemId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      className="mt-3 text-xs text-bad hover:underline"
      disabled={pending}
      onClick={() => {
        if (confirm("Delete this line from inventory? Sales already recorded are kept.")) start(() => deleteItem(itemId));
      }}
    >
      {pending ? "Deleting…" : "Delete from inventory"}
    </button>
  );
}
