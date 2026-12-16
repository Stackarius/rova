"use client";

import {
  Bell,
  ChevronRight,
  FileText,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Shield,
  Smartphone,
  Ticket,
  User,
  Wallet
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { enablePushNotifications } from "@/features/notifications/push";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { api, ApiError } from "@/lib/api";
import { Alert, Input } from "@/components/ui";

type Panel = "personal" | "password" | "passcode" | "notifications" | "install" | "help" | "privacy" | "terms" | null;

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState<Panel>(null);
  if (!user) return null;

  const initials = user.name.split(" ").map((name) => name[0]).slice(0, 2).join("").toUpperCase();
  const toggle = (panel: Exclude<Panel, null>) => setOpen((current) => (current === panel ? null : panel));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="mt-1 text-[26px] font-bold tracking-[-0.04em] text-[#202923]">Profile & settings</h1>
      </div>

      <div className="overflow-hidden rounded-[22px] bg-[#202923] p-5 text-white">
        <div className="flex items-center gap-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[18px] bg-[#176B52] text-lg font-bold">{initials}</span>
          <div className="min-w-0">
            <p className="truncate text-lg font-bold">{user.name}</p>
            <p className="mt-1 truncate text-xs text-white/60">{user.email}</p>
            {user.studentId && <p className="mt-1 text-[10px] font-bold text-[#B8D96B]">{user.studentId}</p>}
          </div>
        </div>
        <button
          onClick={() => toggle("personal")}
          className="mt-5 flex h-11 w-full items-center justify-between rounded-full bg-white px-4 text-sm font-bold text-[#202923]"
        >
          Account details <ChevronRight className={`h-4 w-4 transition-transform ${open === "personal" ? "rotate-90" : ""}`} />
        </button>
        {open === "personal" && (
          <div className="mt-3 space-y-2 rounded-[14px] bg-white/[0.06] p-4 text-xs">
            <InfoLine label="Name" value={user.name} />
            <InfoLine label="Email" value={user.email} />
            <InfoLine label="Student ID" value={user.studentId || "Not set"} />
            <InfoLine label="Role" value={user.role} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link href="/app/tickets" className="flex items-center gap-2.5 rounded-[16px] border border-[#D9E3D8] bg-white p-3.5">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#EAF2ED] text-[#176B52]"><Ticket className="h-4 w-4" /></span>
          <span className="text-xs font-bold text-[#202923]">Tickets</span>
        </Link>
        <Link href="/app/wallet" className="flex items-center gap-2.5 rounded-[16px] border border-[#D9E3D8] bg-white p-3.5">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#EAF2ED] text-[#176B52]"><Wallet className="h-4 w-4" /></span>
          <span className="text-xs font-bold text-[#202923]">Wallet</span>
        </Link>
      </div>

      <SettingsGroup title="Account & security">
        <SettingRow icon={User} label="Personal information" open={open === "personal"} onClick={() => toggle("personal")}>
          <div className="space-y-2 px-4 pb-4 text-xs">
            <InfoLine label="Name" value={user.name} />
            <InfoLine label="Email" value={user.email} />
            <InfoLine label="Student ID" value={user.studentId || "Not set"} />
            <InfoLine label="Role" value={user.role} />
            <p className="pt-1 text-[10px] leading-relaxed text-[#647067]">
              Your student ID is set when you register and is used on tickets and queue check-ins.
            </p>
          </div>
        </SettingRow>
        <SettingRow icon={Lock} label="Change password" open={open === "password"} onClick={() => toggle("password")}>
          <ChangePasswordPanel />
        </SettingRow>
        <SettingRow icon={KeyRound} label="Transaction passcode" open={open === "passcode"} onClick={() => toggle("passcode")}>
          <TransactionPasscodePanel />
        </SettingRow>
        <SettingRow icon={Bell} label="Notification preferences" open={open === "notifications"} onClick={() => toggle("notifications")}>
          <NotificationPanel />
        </SettingRow>
        <SettingRow icon={Smartphone} label="Install app" open={open === "install"} onClick={() => toggle("install")}>
          <InstallPanel />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title="Support & legal">
        <SettingRow icon={HelpCircle} label="Help and support" open={open === "help"} onClick={() => toggle("help")}>
          <div className="space-y-2 px-4 pb-4 text-xs leading-relaxed text-[#647067]">
            <p className="font-bold text-[#202923]">Common tasks</p>
            <p><span className="font-semibold text-[#202923]">Buy a ticket:</span> Home -&gt; Buy a ticket, then pay with your wallet or card.</p>
            <p><span className="font-semibold text-[#202923]">Join a line:</span> Stations -&gt; pick a station -&gt; Join (or Start) this queue.</p>
            <p><span className="font-semibold text-[#202923]">Fund your wallet:</span> Wallet -&gt; Fund wallet.</p>
            <p><span className="font-semibold text-[#202923]">Board:</span> show your QR pass to the operator at the bus door.</p>
            <p className="pt-1">Still stuck? Reach the support desk at <span className="font-semibold text-[#202923]">support@rova.example</span>.</p>
          </div>
        </SettingRow>
        <SettingRow icon={Shield} label="Privacy policy" open={open === "privacy"} onClick={() => toggle("privacy")}>
          <div className="space-y-2 px-4 pb-4 text-xs leading-relaxed text-[#647067]">
            <p>We store your account details (name, email, student ID), your tickets, wallet ledger entries, payment references and queue check-ins so the service can work.</p>
            <p>Card and bank payments are handled by the payment provider; ROVA never stores card details. Wallet balances sit on an internal ledger and are not a regulated stored-value account.</p>
            <p>Queue positions are estimates from check-ins and reports, not physical tracking. Data is kept for the life of your account and can be removed on request.</p>
          </div>
        </SettingRow>
        <SettingRow icon={FileText} label="Terms of service" open={open === "terms"} onClick={() => toggle("terms")}>
          <div className="space-y-2 px-4 pb-4 text-xs leading-relaxed text-[#647067]">
            <p>ROVA provides digital transport for Obafemi Awolowo University campus shuttles. Tickets are digital entitlements and remain valid until used unless a validity window is configured.</p>
            <p>One boarding and one drop-off scan per ticket; sharing a QR code invalidates the journey. Queue positions are estimates and do not reserve a seat.</p>
            <p>Wallet balances are internal ledger credit and cannot be withdrawn. Use of the service is at the account holder&apos;s responsibility.</p>
          </div>
        </SettingRow>
      </SettingsGroup>

      <button
        onClick={() => {
          logout();
          router.replace("/login");
        }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#EFC2C2] bg-white text-sm font-bold text-[#C43D3D]"
      >
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </div>
  );
}

function ChangePasswordPanel() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function submit() {
    setError("");
    setDone("");
    if (next !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await api.auth.changePassword(current, next);
      setDone("Password changed. Use it the next time you sign in.");
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 px-4 pb-4">
      <Input label="Current password" name="currentPassword" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="••••••••" />
      <Input label="New password" name="newPassword" type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" />
      <Input label="Confirm new password" name="confirmPassword" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the new password" />
      {error && <p className="text-xs font-medium text-[#C43D3D]">{error}</p>}
      {done && <p className="text-xs font-medium text-[#16804A]">{done}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={busy || !current || next.length < 8 || !confirm}
        className="flex h-11 w-full items-center justify-center rounded-full bg-[#176B52] text-sm font-bold text-white disabled:bg-[#647067]"
      >
        {busy ? "Updating…" : "Update password"}
      </button>
    </div>
  );
}

function TransactionPasscodePanel() {
  const [hasPasscode, setHasPasscode] = useState<boolean | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | undefined>();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    api.auth
      .passcodeStatus()
      .then((res) => {
        setHasPasscode(res.set);
        setLockedUntil(res.lockedUntil);
      })
      .catch(() => setHasPasscode(false));
  }, []);

  async function submit() {
    setError("");
    setDone("");
    if (next !== confirm) {
      setError("Passcodes do not match.");
      return;
    }
    setBusy(true);
    try {
      await api.auth.setPasscode({
        newPasscode: next,
        currentPasscode: hasPasscode ? current : undefined,
        password: password || undefined
      });
      setDone(hasPasscode ? "Passcode changed." : "Passcode set. You will enter it for wallet funding and ticket purchases.");
      setHasPasscode(true);
      setLockedUntil(undefined);
      setCurrent("");
      setPassword("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the passcode.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 px-4 pb-4">
      <p className="text-xs leading-relaxed text-[#647067]">
        {hasPasscode === null
          ? "Checking…"
          : hasPasscode
            ? "A 4-6 digit passcode is required before funding your wallet or buying tickets."
            : "No passcode yet. Set one to authorize wallet funding and ticket purchases."}
      </p>
      {lockedUntil && new Date(lockedUntil).getTime() > Date.now() && (
        <p className="text-xs font-medium text-[#A9650B]">
          Too many wrong attempts. Try again after {new Date(lockedUntil).toLocaleTimeString()}.
        </p>
      )}
      {hasPasscode ? (
        <Input label="Current passcode" name="currentPasscode" type="password" inputMode="numeric" value={current} onChange={(e) => setCurrent(e.target.value.replace(/\D/g, ""))} placeholder="••••" />
      ) : null}
      <Input
        label={hasPasscode ? "Account password (if you forgot the passcode)" : "Account password"}
        name="accountPassword"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Your sign-in password"
      />
      <div className="grid grid-cols-2 gap-2">
        <Input label="New passcode" name="newPasscode" type="password" inputMode="numeric" value={next} onChange={(e) => setNext(e.target.value.replace(/\D/g, ""))} placeholder="4-6 digits" />
        <Input label="Confirm" name="confirmPasscode" type="password" inputMode="numeric" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} placeholder="Repeat it" />
      </div>
      {error && <p className="text-xs font-medium text-[#C43D3D]">{error}</p>}
      {done && <p className="text-xs font-medium text-[#16804A]">{done}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={busy || next.length < 4 || !confirm || (hasPasscode ? !current && !password : !password)}
        className="flex h-11 w-full items-center justify-center rounded-full bg-[#176B52] text-sm font-bold text-white disabled:bg-[#647067]"
      >
        {busy ? "Updating…" : hasPasscode ? "Change passcode" : "Set passcode"}
      </button>
    </div>
  );
}

function NotificationPanel() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await enablePushNotifications());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 px-4 pb-4">
      <p className="text-xs leading-relaxed text-[#647067]">
        In-app notifications appear on the bell on your home screen. Push notifications reach this
        device even when the app is closed.
      </p>
      <button
        type="button"
        onClick={enable}
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-sm font-bold text-[#176B52] disabled:opacity-60"
      >
        <Bell className="h-4 w-4" /> {busy ? "Enabling…" : "Enable push notifications"}
      </button>
      {message && <p className="text-[10px] leading-relaxed text-[#647067]">{message}</p>}
    </div>
  );
}

function InstallPanel() {
  const { canInstall, installed, install } = useInstallPrompt();
  const [message, setMessage] = useState("");

  return (
    <div className="space-y-3 px-4 pb-4">
      <p className="text-xs leading-relaxed text-[#647067]">
        Install ROVA on your phone for a full-screen experience, faster launches and push notifications.
        On iPhone, use Safari&apos;s share menu and choose “Add to Home Screen”.
      </p>
      <button
        type="button"
        onClick={async () => setMessage(await install())}
        disabled={installed}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#D9E3D8] text-sm font-bold text-[#176B52] disabled:opacity-60"
      >
        <Smartphone className="h-4 w-4" /> {installed ? "App installed" : canInstall ? "Install ROVA" : "How to install"}
      </button>
      {message && <p className="text-[10px] leading-relaxed text-[#647067]">{message}</p>}
    </div>
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[10px] font-bold uppercase tracking-wide text-[#647067]">{label}</span>
      <span className="max-w-[65%] break-words text-right text-xs font-semibold text-current">{value}</span>
    </div>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.16em] text-[#647067]">{title}</p>
      <div className="overflow-hidden rounded-[18px] border border-[#D9E3D8] bg-white divide-y divide-[#E9EDE5]">{children}</div>
    </section>
  );
}

function SettingRow({
  icon: Icon,
  label,
  right,
  open,
  onClick,
  children
}: {
  icon: typeof User;
  label: string;
  right?: string;
  open?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
      >
        <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[#E9EDE5] text-[#647067]"><Icon className="h-4 w-4" /></span>
        <span className="flex-1 text-sm font-bold text-[#202923]">{label}</span>
        {right && <span className="rounded-full bg-[#E8F5EC] px-2 py-1 text-[8px] font-bold uppercase text-[#16804A]">{right}</span>}
        <ChevronRight className={`h-4 w-4 text-[#647067] transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && children}
    </div>
  );
}
