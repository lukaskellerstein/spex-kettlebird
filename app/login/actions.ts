"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, consumeLoginToken, createSession, requestLoginLink } from "@/modules/backoffice/auth";
import { getDb } from "@/modules/platform/db";

export async function requestLink(form: FormData) {
  const email = String(form.get("email") ?? "");
  await requestLoginLink(await getDb(), email);
  redirect("/login?sent=1"); // same answer for owners and strangers
}

export async function confirmSignIn(form: FormData) {
  const email = await consumeLoginToken(await getDb(), String(form.get("token") ?? ""));
  if (!email) redirect("/login?error=1");
  const s = createSession(email);
  (await cookies()).set(SESSION_COOKIE, s.value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: s.maxAge,
  });
  redirect("/admin");
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
