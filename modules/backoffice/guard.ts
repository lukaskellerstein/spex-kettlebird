import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, ownerFromSession } from "./auth";

/** Every back-office page and action calls this first (AD-5). Redirects to sign-in otherwise. */
export async function requireOwner(): Promise<string> {
  const jar = await cookies();
  const email = ownerFromSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) redirect("/login");
  return email;
}
