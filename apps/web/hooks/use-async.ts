"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AsyncState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
  setData: (updater: T | ((prev: T | null) => T | null)) => void;
}

/** Small data-fetching helper with loading/error/reload and safe unmount handling. */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const mounted = useRef(true);
  const dataRef = useRef<T | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    // Only the first load shows a loading state: reloads keep the old data on
    // screen and swap it in place when (and only if) it changed.
    if (dataRef.current === null) setLoading(true);
    setError(null);
    loader()
      .then((res) => {
        if (!(active && mounted.current)) return;
        const previous = dataRef.current;
        if (previous === null || JSON.stringify(previous) !== JSON.stringify(res)) {
          dataRef.current = res;
          setDataState(res);
        }
      })
      .catch((err: Error) => {
        if (active && mounted.current) setError(err);
      })
      .finally(() => {
        if (active && mounted.current) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  const setData = useCallback((updater: T | ((prev: T | null) => T | null)) => {
    setDataState((prev) => {
      const next = typeof updater === "function" ? (updater as (p: T | null) => T | null)(prev) : updater;
      dataRef.current = next;
      return next;
    });
  }, []);

  return { data, error, loading, reload, setData };
}
