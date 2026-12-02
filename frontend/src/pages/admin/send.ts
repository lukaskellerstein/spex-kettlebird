import { api } from "../../api";

export function sendJson<T>(method: "POST" | "PUT", path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function postJson<T>(path: string, body: unknown): Promise<T> {
  return sendJson<T>("POST", path, body);
}

export interface Entry {
  size: number | null;
  price: number | null;
  stock: number | null;
}

export interface AdminProduct {
  id: number;
  name: string;
  kind: string;
  description: string;
  hidden: boolean;
  photo_url: string;
  variants: Entry[];
}
