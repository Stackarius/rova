"use client";

import { Lock, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useEscapeKey } from "@/hooks/use-escape-key";

// PasscodeSheet authorizes one money action. If the account has no passcode
// yet, it asks for the account password and a new passcode, sets it, then runs
// the action with it. onSubmit must throw on failure so the sheet can show why.
export function PasscodeSheet({
  open,
  title = "Confirm with passcode",
  description,
  onSubmit,
  onClose
}: {
  open: boolean;
  title?: string;
  description?: string;
  onSubmit: (passcode: string) => Promise<void>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"loading" | "enter" | "create">("loading");
  const [passcode, setPasscode] = useState("");
  const [newPasscode, setNewPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEscapeKey(onClose);

  useEffect(() => {
    if (!open) return;
    setMode("loading");
    setPasscode("");
    setNewPasscode("");
    setConfirmPasscode("");
    setPassword("");
    setError("");
    let cancelled = false;
    api.auth
      .passcodeStatus()
      .then((res) => {
        if (!cancelled) setMode(res.set ? "enter" : "create");
      })
      .catch(() => {
        if (!cancelled) setMode("enter");
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function submit() {
    setError("");
    setBusy(true);
    try {
      let code = passcode;
      if (mode === "create") {
        if (newPasscode !== confirmPasscode) {
          setError("Passcodes do not match.");
          return;
        }
        await api.auth.setPasscode({ newPasscode, password });
        // The passcode now exists: a retry after a failed action must only
        // re-run the action, not try to set the passcode again.
        setMode("enter");
        setPasscode(newPasscode);
        code = newPasscode;
      }
      await onSubmit(code);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not confirm. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  const canSubmit =
    !busy &&
    (mode === "enter" ? passcode.length >= 4 : password.length > 0 && newPasscode.length >= 4 && newPasscode === confirmPasscode);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#202923]/50 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-[28px] bg-white px-5 pb-[calc(var(--safe-bottom)+20px)] pt-3 sm:rounded-[28px] sm:pb-5">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9E3D8]" />
        <div className="mt-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-[#EAF2ED] text-[#176B52]">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold tracking-[-0.02em] text-[#202923]">{title}</h2>
              {description && <p className="mt-0.5 text-xs leading-relaxed text-[#647067]">{description}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E9EDE5] text-[#647067]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === "loading" ? (
          <p className="mt-6 text-sm text-[#647067]">Checking your passcode…</p>
        ) : mode === "enter" ? (
          <label className="mt-5 block">
            <span className="mb-1.5 block text-xs font-semibold text-[#202923]">Transaction passcode</span>
            <input
              autoFocus
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={passcode}
              onChange={(event) => setPasscode(event.target.value.replace(/\D/g, ""))}
              onKeyDown={(event) => {
                if (event.key === "Enter" && canSubmit) submit();
              }}
              placeholder="••••"
              className="h-14 w-full rounded-[14px] border border-[#D9E3D8] bg-[#F4F2E9] px-4 text-center text-2xl font-bold tracking-[0.4em] text-[#202923] outline-none focus:border-[#176B52]"
            />
          </label>
        ) : (
          <div className="mt-5 space-y-3">
            <p className="rounded-[12px] bg-[#FFF3D9] px-3 py-2 text-[11px] leading-relaxed text-[#7A4A08]">
              You have no transaction passcode yet. Create a 4-6 digit passcode to authorize wallet funding and
              ticket purchases.
            </p>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[#202923]">Account password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your sign-in password"
                className="h-12 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-4 text-sm text-[#202923] outline-none focus:border-[#176B52]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-[#202923]">New passcode</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPasscode}
                  onChange={(event) => setNewPasscode(event.target.value.replace(/\D/g, ""))}
                  placeholder="4-6 digits"
                  className="h-12 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-4 text-sm tracking-[0.2em] text-[#202923] outline-none focus:border-[#176B52]"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-[#202923]">Confirm</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPasscode}
                  onChange={(event) => setConfirmPasscode(event.target.value.replace(/\D/g, ""))}
                  placeholder="Repeat it"
                  className="h-12 w-full rounded-[12px] border border-[#D9E3D8] bg-white px-4 text-sm tracking-[0.2em] text-[#202923] outline-none focus:border-[#176B52]"
                />
              </label>
            </div>
          </div>
        )}

        {error && <p className="mt-3 text-xs font-medium text-[#C43D3D]">{error}</p>}

        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#176B52] text-sm font-bold text-white disabled:bg-[#647067]"
        >
          <ShieldCheck className="h-4 w-4" />
          {busy ? "Confirming…" : mode === "create" ? "Set passcode and continue" : "Confirm"}
        </button>
      </div>
    </div>
  );
}
