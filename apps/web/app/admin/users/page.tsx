"use client";

import { CalendarDays, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api, ApiError } from "@/lib/api";
import type { Role, User } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { Alert, Badge, Button, Card, CardBody, ScreenHeader, Select, Skeleton } from "@/components/ui";

const ROLES: Role[] = ["STUDENT", "OPERATOR", "COORDINATOR", "ADMIN"];
const roleTone: Record<Role, "neutral" | "success" | "warn" | "dark"> = {
  STUDENT: "neutral",
  OPERATOR: "success",
  COORDINATOR: "warn",
  ADMIN: "dark"
};

export default function AdminUsersPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.admin.users();
    return res.users;
  }, []);

  return (
    <div className="space-y-4">
      <ScreenHeader title="Users" subtitle="Assign roles. All changes are audited." />

      {error && (
        <Alert tone="danger" title="Couldn’t load users">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {data?.map((u) => (
            <UserRow key={u.id} user={u} onChanged={reload} />
          ))}
        </div>
      )}

      <p className="text-[11px] text-ink-muted">
        The last remaining admin cannot be demoted. Elevated roles cannot be self-assigned at
        registration.
      </p>
    </div>
  );
}

function UserRow({ user, onChanged }: { user: User; onChanged: () => void }) {
  const [role, setRole] = useState<Role>(user.role);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const changed = role !== user.role;

  async function onSave() {
    setSaving(true);
    setErr("");
    try {
      await api.admin.updateRole(user.id, role);
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not update role.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardBody className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">{user.name}</p>
            <p className="flex items-center gap-1 text-xs text-ink-muted">
              <Mail className="h-3 w-3" /> {user.email}
            </p>
            <p className="flex items-center gap-1 text-[11px] text-ink-muted">
              <CalendarDays className="h-3 w-3" /> Joined {formatDateTime(user.createdAt)}
            </p>
          </div>
          <Badge tone={roleTone[user.role]}>
            <ShieldCheck className="h-3 w-3" /> {user.role}
          </Badge>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Select
              label="Role"
              name={`role-${user.id}`}
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="h-10 text-sm"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </div>
          <Button size="sm" onClick={onSave} disabled={!changed} loading={saving}>
            Save
          </Button>
        </div>
        {err && <p className="text-xs text-danger">{err}</p>}
      </CardBody>
    </Card>
  );
}
