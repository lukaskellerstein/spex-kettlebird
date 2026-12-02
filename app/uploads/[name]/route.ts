import { MIME_BY_EXT, readPhoto } from "@/modules/platform/storage";

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const bytes = await readPhoto(name);
  if (!bytes) return new Response("Not found", { status: 404 });
  const ext = name.split(".").pop() as string;
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": MIME_BY_EXT[ext], "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
