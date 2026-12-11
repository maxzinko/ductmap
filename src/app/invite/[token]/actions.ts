"use server";

import { headers } from "next/headers";
import * as z from "zod";
import { getAuth } from "@/lib/server/auth";

const input = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "This invite link isn’t complete."), name: z.string().trim().max(80, "Keep your name under 80 characters.") });

/**
 * "Join the team" on /invite/[token]: accepts the invite and signs the person in (Better Auth's `acceptInvite`
 * endpoint in src/lib/server/auth.ts sets the session cookie). The page then goes to the admin.
 */
export async function acceptInvite(token: string, name: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = input.safeParse({ token, name });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try {
    const auth = await getAuth();
    await auth.api.acceptInvite({ body: { token: parsed.data.token, name: parsed.data.name || undefined }, headers: await headers() });
    return { ok: true };
  } catch (error) {
    const message = (error as { body?: { message?: string } }).body?.message;
    if (message) return { ok: false, error: message };
    console.error("[ductmap] Accepting an invite failed:", error);
    return { ok: false, error: "Something went wrong. Try the link again in a moment." };
  }
}
