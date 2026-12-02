import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

/** Loads a GET address; `reload` asks again. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: unknown }>({ path });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (error) => current && setState({ path, error }),
    );
    return () => {
      current = false;
    };
  }, [path, turn]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  // Never show the answer for a previous address.
  const fresh = state.path === path ? state : { data: undefined, error: undefined };
  return { data: fresh.data, error: fresh.error, reload };
}
