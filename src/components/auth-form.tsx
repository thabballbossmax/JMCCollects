"use client";
import { useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/(auth)/actions";

export function AuthForm({
  action,
  submit,
  children,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  submit: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-3.5">
      {children}
      {state?.error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">{state.error}</p>}
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Please wait…" : submit}
      </button>
    </form>
  );
}

export function Field({ label, name, type = "text", placeholder, defaultValue, hint, required = true }: {
  label: string; name: string; type?: string; placeholder?: string; defaultValue?: string; hint?: string; required?: boolean;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" name={name} type={type} placeholder={placeholder} defaultValue={defaultValue} required={required} />
      {hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}
