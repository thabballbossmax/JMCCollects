"use client";
import { useTransition } from "react";
import { deleteSale } from "../actions";

export function DeleteSaleButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      className="text-xs text-ink-3 hover:text-bad"
      disabled={pending}
      onClick={() => confirm("Undo this sale? The cards go back into inventory.") && start(() => deleteSale(id))}
    >
      {pending ? "…" : "Undo"}
    </button>
  );
}
