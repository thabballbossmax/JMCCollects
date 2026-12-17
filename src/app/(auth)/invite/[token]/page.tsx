import { and, eq, gt, isNull } from "drizzle-orm";
import { db, t } from "@/db";
import { sha256 } from "@/lib/auth";
import { AuthForm, Field } from "@/components/auth-form";
import { acceptInvite } from "../../actions";

export const metadata = { title: "Join your team" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [inv] = await db
    .select({ email: t.invites.email, role: t.invites.role, org: t.orgs.name })
    .from(t.invites)
    .innerJoin(t.orgs, eq(t.orgs.id, t.invites.orgId))
    .where(and(eq(t.invites.id, sha256(token)), isNull(t.invites.acceptedAt), gt(t.invites.expiresAt, new Date())));
  if (!inv) {
    return <div className="card p-6 text-sm">This invite link is invalid or has expired. Ask for a new one.</div>;
  }
  return (
    <div className="card p-6">
      <h1 className="text-base font-semibold">Join {inv.org}</h1>
      <p className="mb-4 mt-1 text-sm text-ink-2">
        You&apos;re invited as <b>{inv.role}</b> with {inv.email}.
      </p>
      <AuthForm action={acceptInvite.bind(null, token)} submit="Join team">
        <Field label="Your name" name="name" />
        <Field label="Choose a password" name="password" type="password" hint="At least 8 characters" />
      </AuthForm>
    </div>
  );
}
