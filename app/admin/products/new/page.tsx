import { requireOwner } from "@/modules/backoffice/guard";
import { listKinds } from "@/modules/catalog/catalog";
import { getDb } from "@/modules/platform/db";
import { addProduct } from "../../actions";
import { ProductForm } from "../ProductForm";

export const dynamic = "force-dynamic";

export default async function NewProduct({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireOwner();
  const { error } = await searchParams;
  const kinds = await listKinds(await getDb());
  return (
    <>
      <h1>Add a product</h1>
      {error && <p className="error">{error}</p>}
      <ProductForm action={addProduct} kinds={kinds} withStock />
    </>
  );
}
