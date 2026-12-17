import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { AuthForm, Field } from "@/components/auth-form";
import { login } from "../actions";

export const metadata = { title: "Log in" };

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  return (
    <div className="card p-6">
      <h1 className="mb-4 text-base font-semibold">Log in</h1>
      <AuthForm action={login} submit="Log in">
        <Field label="Email" name="email" type="email" />
        <Field label="Password" name="password" type="password" />
      </AuthForm>
      <p className="mt-4 text-center text-sm text-ink-2">
        New here? <Link className="text-accent-ink hover:underline" href="/signup">Create an account</Link>
      </p>
    </div>
  );
}
