import Link from "next/link";
import { AuthForm, Field } from "@/components/auth-form";
import { signup } from "../actions";

export const metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <div className="card p-6">
      <h1 className="text-base font-semibold">Create your vendor account</h1>
      <p className="mb-4 mt-1 text-sm text-ink-2">You&apos;ll be the owner. Invite staff from Settings afterwards.</p>
      <AuthForm action={signup} submit="Create account">
        <Field label="Business name" name="business" placeholder="e.g. Max's Card Shop" />
        <Field label="Your name" name="name" />
        <Field label="Email" name="email" type="email" />
        <Field label="Password" name="password" type="password" hint="At least 8 characters" />
        <Field
          label="Collectr showcase link (optional)"
          name="collectr"
          required={false}
          placeholder="https://app.getcollectr.com/showcase/profile/…"
          hint="Your inventory is imported from here every day."
        />
      </AuthForm>
      <p className="mt-4 text-center text-sm text-ink-2">
        Already have an account? <Link className="text-accent-ink hover:underline" href="/login">Log in</Link>
      </p>
    </div>
  );
}
