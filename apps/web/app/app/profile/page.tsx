"use client";

import { LogOut, ShieldAlert, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/features/auth/auth-context";
import { formatDateTime } from "@/lib/format";
import { Button, Card, CardBody, Divider, ScreenHeader } from "@/components/ui";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-4">
      <ScreenHeader title="Profile" subtitle="Your account details." />

      <Card>
        <CardBody className="flex items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-lg font-bold text-white">
            {initials}
          </span>
          <div>
            <p className="text-lg font-bold tracking-tight">{user.name}</p>
            <p className="text-sm text-ink-muted">{user.email}</p>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-3">
          <Row label="Role" value={<span className="capitalize">{user.role.toLowerCase()}</span>} />
          <Divider />
          <Row label="Matric number" value={user.studentId || "—"} />
          <Divider />
          <Row label="Member since" value={formatDateTime(user.createdAt)} />
        </CardBody>
      </Card>

      <Card>
        <CardBody className="flex items-start gap-3">
          <Smartphone className="mt-0.5 h-5 w-5 text-ink-muted" />
          <div>
            <p className="text-sm font-semibold">Install OAU Seat</p>
            <p className="text-xs text-ink-muted">
              Add this app to your home screen from your browser menu for a native-like experience.
            </p>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 text-ink-muted" />
          <div>
            <p className="text-sm font-semibold">Independent demonstration build</p>
            <p className="text-xs text-ink-muted">
              OAU Seat is not officially endorsed by Obafemi Awolowo University or its transport
              operators. Demonstration data is labelled as such.
            </p>
          </div>
        </CardBody>
      </Card>

      <Button
        variant="secondary"
        fullWidth
        onClick={() => {
          logout();
          router.replace("/login");
        }}
      >
        <LogOut className="h-4 w-4" /> Log out
      </Button>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
