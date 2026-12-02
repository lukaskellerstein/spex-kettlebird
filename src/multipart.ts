export type Part = { name: string; filename?: string; data: Buffer };

/** Parse a multipart/form-data body. Returns an empty list when the body or the boundary is not valid. */
export function parseMultipart(body: Buffer, contentType: string | undefined): Part[] {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  const boundary = m?.[1] ?? m?.[2];
  if (!boundary) return [];
  const delim = Buffer.from(`--${boundary}`);
  const parts: Part[] = [];
  let pos = body.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (body.subarray(start, start + 2).toString() === "--") break;
    const next = body.indexOf(delim, start);
    if (next === -1) return parts;
    // Each part is "\r\n<headers>\r\n\r\n<data>\r\n" between two delimiters.
    const chunk = body.subarray(start + 2, next - 2);
    const split = chunk.indexOf("\r\n\r\n");
    if (split !== -1) {
      const head = chunk.subarray(0, split).toString("utf8");
      const disp = /^content-disposition:[^\r\n]*$/im.exec(head)?.[0] ?? "";
      const name = /[;\s]name="([^"]*)"/i.exec(disp)?.[1];
      const filename = /filename="([^"]*)"/i.exec(disp)?.[1];
      if (name !== undefined) parts.push({ name, filename, data: chunk.subarray(split + 4) });
    }
    pos = next;
  }
  return parts;
}
