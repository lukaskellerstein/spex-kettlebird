import type { ReactNode } from "react";
import Link from "next/link";
import { requireOwner } from "@/modules/backoffice/guard";
import { signOut } from "../login/actions";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const email = await requireOwner();
  return (
    <>
      <nav className="bar">
        <strong>Kettlebird back office</strong>
        <Link href="/admin">Products</Link>
        <Link href="/admin/orders">Orders</Link>
        <span className="spacer" />
        <span className="muted">{email}</span>
        <form action={signOut}><button className="secondary" type="submit">Sign out</button></form>
      </nav>
      <main>{children}</main>
    </>
  );
}
