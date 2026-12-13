"use client";

import { useEffect } from "react";

// Closes a dialog on Escape - the expected keyboard behaviour behind aria-modal.
export function useEscapeKey(onClose: () => void) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}
