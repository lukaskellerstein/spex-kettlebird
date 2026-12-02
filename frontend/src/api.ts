export type Kind = "green" | "black" | "oolong" | "herbal" | "teapot" | "cup";
export type Variant = { id: number; size_g: number | null; price: number; in_stock?: boolean; stock?: number };
export type Product = {
  id: number;
  kind: Kind;
  name: string;
  description: string;
  photo_url: string | null;
  variants: Variant[];
  hidden?: boolean;
};
export type QuoteLine = {
  variant_id: number;
  quantity: number;
  problem: "gone" | "sold_out" | "not_enough" | null;
  available?: number | null;
  product_id?: number;
  name?: string;
  size_g?: number | null;
  unit_price?: number;
  line_total?: number;
  photo_url?: string | null;
};
export type Quote = { lines: QuoteLine[]; subtotal: number; shipping: number; total: number };
export type OrderItem = { product_name: string; size_g: number | null; unit_price: number; quantity: number };
export type OrderStatus = "pending_payment" | "paid" | "shipped" | "cancelled";
export type PublicOrder = {
  number: number;
  status: OrderStatus;
  items: OrderItem[];
  shipping: number;
  total: number;
  payment_url: string | null;
};
export type AdminOrder = {
  id: number;
  status: OrderStatus;
  name: string;
  email: string;
  street: string;
  city: string;
  postcode: string;
  shipping: number;
  total: number;
  created_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  items: OrderItem[];
};

export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public fields: string[] = [],
  ) {
    super(code);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "X-Kettlebird": "1" };
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("offline", 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(data?.error ?? "server", response.status, data?.fields);
  }
  return data as T;
}
