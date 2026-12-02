import { useEffect, useState } from "react";

export interface Variant {
  id: number;
  size: number | null;
  price: number;
  in_stock: boolean;
}

export interface Product {
  id: number;
  name: string;
  kind: string;
  description: string;
  photo_url: string;
  variants: Variant[];
}

export interface KindGroup {
  kind: string;
  products: Product[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : "Something went wrong";
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as T;
}

/** Loads one API answer for a page. */
export function useApi<T>(path: string): { data?: T; error?: ApiError } {
  const [state, setState] = useState<{ path: string; data?: T; error?: ApiError }>({ path });
  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (error: ApiError) => current && setState({ path, error }),
    );
    return () => {
      current = false;
    };
  }, [path]);
  return state.path === path ? state : {};
}

/** Money comes from the server as whole hellers. */
export function czk(hellers: number): string {
  return `${(hellers / 100).toFixed(hellers % 100 === 0 ? 0 : 2)} CZK`;
}
