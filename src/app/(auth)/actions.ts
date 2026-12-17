"use server";
import { redirect } from "next/navigation";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, t } from "@/db";
import { createSession, destroySession, hashPassword, sha256, verifyPassword } from "@/lib/auth";
import { parseCollectrHandle } from "@/lib/sources/collectr";

export type FormState = { error?: string } | undefined;

const email = z.string().trim().toLowerCase().email("Enter a valid email");
const password = z.string().min(8, "Password must be at least 8 characters");

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ email, password: z.string().min(1) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const [user] = await db.select().from(t.users).where(eq(t.users.email, parsed.data.email));
  if (!user || !user.active || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    return { error: "Wrong email or password" };
  }
  await createSession(user.id);
  redirect("/");
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  if (process.env.ALLOW_SIGNUP === "false") return { error: "Sign-ups are closed. Ask the account owner for an invite." };
  const parsed = z
    .object({
      business: z.string().trim().min(2, "Enter your business name"),
      name: z.string().trim().min(1, "Enter your name"),
      email,
      password,
      collectr: z.string().trim().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const [exists] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, d.email));
  if (exists) return { error: "An account with that email already exists" };
  const handle = d.collectr ? parseCollectrHandle(d.collectr) : null;
  const [org] = await db.insert(t.orgs).values({ name: d.business, settings: handle ? { collectrHandle: d.collectr } : {} }).returning();
  const [user] = await db
    .insert(t.users)
    .values({ orgId: org.id, email: d.email, name: d.name, passwordHash: await hashPassword(d.password), role: "owner" })
    .returning();
  await createSession(user.id);
  redirect("/settings?welcome=1");
}

export async function acceptInvite(token: string, _: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ name: z.string().trim().min(1, "Enter your name"), password }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const [inv] = await db
    .select()
    .from(t.invites)
    .where(and(eq(t.invites.id, sha256(token)), isNull(t.invites.acceptedAt), gt(t.invites.expiresAt, new Date())));
  if (!inv) return { error: "This invite link is invalid or has expired" };
  const [exists] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, inv.email));
  if (exists) return { error: "An account with this email already exists. Log in instead." };
  const [user] = await db
    .insert(t.users)
    .values({ orgId: inv.orgId, email: inv.email, name: parsed.data.name, passwordHash: await hashPassword(parsed.data.password), role: inv.role })
    .returning();
  await db.update(t.invites).set({ acceptedAt: new Date() }).where(eq(t.invites.id, inv.id));
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
