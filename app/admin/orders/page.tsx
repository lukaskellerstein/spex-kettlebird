import { requireOwner } from "@/modules/backoffice/guard";

export default async function OrdersPage() {
  await requireOwner();
  return <h1>Orders</h1>;
}
