"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { OperatorAssignment } from "@/lib/types";

export interface OperatorSelection {
  vehicleId: string;
  stationId: string;
  vehicleLabel: string;
  stationName: string;
}

const KEY = "oau-seat-operator-selection";

function readLocal(): OperatorSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OperatorSelection;
    if (parsed?.vehicleId && parsed?.stationId) return parsed;
  } catch {
    /* corrupt cache: ignore */
  }
  return null;
}

function writeLocal(sel: OperatorSelection | null) {
  if (typeof window === "undefined") return;
  if (sel) window.localStorage.setItem(KEY, JSON.stringify(sel));
  else window.localStorage.removeItem(KEY);
}

function fromAssignment(a: OperatorAssignment): OperatorSelection {
  return {
    vehicleId: a.vehicleId,
    stationId: a.stationId,
    vehicleLabel: a.vehicleLabel,
    stationName: a.stationName
  };
}

// Kept for callers that only want the cached value synchronously.
export function readSelection(): OperatorSelection | null {
  return readLocal();
}

/**
 * The operator's bus/station check-in. The server is authoritative (a
 * coordinator can see who mans which bus); localStorage is just an instant,
 * offline-friendly cache so the scanner opens without waiting on the network.
 */
export function useOperatorSelection() {
  const [selection, setSelection] = useState<OperatorSelection | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSelection(readLocal());
    setReady(true);

    let active = true;
    api.operator
      .getAssignment()
      .then(({ assignment }) => {
        if (!active) return;
        if (assignment) {
          const mapped = fromAssignment(assignment);
          setSelection(mapped);
          writeLocal(mapped);
        } else {
          // No server-side assignment: drop any stale cached one.
          setSelection(null);
          writeLocal(null);
        }
      })
      .catch(() => {
        /* offline: keep the cached value */
      });
    return () => {
      active = false;
    };
  }, []);

  const save = useCallback(async (sel: OperatorSelection) => {
    setSelection(sel);
    writeLocal(sel);
    try {
      await api.operator.assign({ vehicleId: sel.vehicleId, stationId: sel.stationId });
    } catch {
      /* offline: the local cache still lets the scanner work */
    }
  }, []);

  const clear = useCallback(async () => {
    setSelection(null);
    writeLocal(null);
    try {
      await api.operator.clearAssignment();
    } catch {
      /* offline: cleared locally; server clears on next successful call */
    }
  }, []);

  return { selection, ready, save, clear };
}
