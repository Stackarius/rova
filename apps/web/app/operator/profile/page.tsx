"use client";

import { Bus, LogOut, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/features/auth/auth-context";
import { useOperatorSelection } from "@/features/operator/selection";
import { Button, Card, CardBody, Divider, ScreenHeader } from "@/components/ui";

export default function OperatorProfilePage() {
  const { user, logout } = useAuth();
  const { selection, clear } = useOperatorSelection();
  const router = useRouter();
  if (!user) return null;

  return (
    <div className="space-y-4">
      <ScreenHeader title="Operator profile" subtitle="Assignment and account." />

      <Card>
        <CardBody className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-sm font-bold text-white">
              {user.name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <p className="text-base font-bold">{user.name}</p>
              <p className="text-sm text-ink-muted">{user.email}</p>
            </div>
          </div>
          <Divider />
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-muted">Role</span>
            <span className="font-medium capitalize">{user.role.toLowerCase()}</span>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-3">
          <p className="text-sm font-semibold">Current assignment</p>
          {selection ? (
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2">
                <Bus className="h-4 w-4 text-ink-muted" /> {selection.vehicleLabel}
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-ink-muted" /> {selection.stationName}
              </p>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => {
                  clear();
                  router.push("/operator");
                }}
              >
                Change assignment
              </Button>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No bus or station selected.</p>
          )}
        </CardBody>
      </Card>

      <p className="rounded-xl border border-line bg-surface-muted p-3 text-[11px] text-ink-muted">
        Your assignment is saved to your operator account, so it follows you across devices. A
        coordinator can see which bus and station you are manning.
      </p>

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
