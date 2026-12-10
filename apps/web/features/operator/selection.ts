"use client";

import { useCallback, useEffect, useState } from "react";

export interface OperatorSelection {
  vehicleId: string;
  stationId: string;
  vehicleLabel: string;
  stationName: string;
}

const KEY = "oau-seat-operator-selection";

export function readSelection(): OperatorSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OperatorSelection;
    if (parsed?.vehicleId && parsed?.stationId) return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

export function useOperatorSelection() {
  const [selection, setSelection] = useState<OperatorSelection | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSelection(readSelection());
    setReady(true);
  }, []);

  const save = useCallback((sel: OperatorSelection) => {
    setSelection(sel);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(KEY, JSON.stringify(sel));
    }
  }, []);

  const clear = useCallback(() => {
    setSelection(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(KEY);
  }, []);

  return { selection, ready, save, clear };
}
