import { useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import { ApiError } from "../api";
import { useLoad } from "../hooks";

/** Like useLoad, but an expired sign-in brings back the sign-in form. */
export function useAdminLoad<T>(path: string) {
  const result = useLoad<T>(path);
  const expired = useExpired();
  const signedOut = result.error instanceof ApiError && result.error.status === 401;
  useEffect(() => {
    if (signedOut) expired();
  }, [signedOut, expired]);
  return result;
}

export const useExpired = () => useOutletContext<{ expired: () => void }>().expired;
