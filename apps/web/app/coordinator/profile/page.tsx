"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/features/auth/auth-context";
import { Button, Card, CardBody, ScreenHeader } from "@/components/ui";

export default function CoordinatorProfilePage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  if (!user) return null;
  return (
    <div className="max-w-xl space-y-4">
      <ScreenHeader title="Profile" subtitle="Coordinator account." />
      <Card>
        <CardBody className="space-y-2">
          <p className="text-lg font-bold">{user.name}</p>
          <p className="text-sm text-ink-muted">{user.email}</p>
          <p className="text-sm capitalize text-ink-muted">Role: {user.role.toLowerCase()}</p>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="space-y-2">
          <p className="text-sm font-semibold">Operational authority</p>
          <p className="text-sm text-ink-muted">
            Coordinators approve, dispatch and complete bus transfers. The allocation engine only
            recommends; it never dispatches buses on its own.
          </p>
        </CardBody>
      </Card>
      <Button
        variant="secondary"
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
