"use client";

import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { Alert, Card, CardBody, ScreenHeader, Skeleton } from "@/components/ui";

export default function AdminAuditPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.admin.auditLogs(200);
    return res.auditLogs;
  }, []);

  return (
    <div className="space-y-4">
      <ScreenHeader title="Audit log" subtitle="Sensitive actions across the platform." />

      {error && (
        <Alert tone="danger" title="Couldn’t load audit log">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : data && data.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white p-6 text-sm text-ink-muted">
          No audit entries yet.
        </div>
      ) : (
        <div className="space-y-2">
          {data?.map((a) => (
            <Card key={a.id}>
              <CardBody className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-xs font-semibold text-ink">{a.action}</p>
                  <span className="text-[11px] text-ink-muted">{formatDateTime(a.createdAt)}</span>
                </div>
                <p className="text-xs text-ink-muted">
                  {a.actorName} · {a.entityType} {a.entityId ? `#${a.entityId.slice(0, 8)}` : ""}
                </p>
                {Object.keys(a.metadata || {}).length > 0 && (
                  <pre className="overflow-x-auto rounded-lg bg-surface-muted p-2 text-[10px] text-ink-muted">
                    {JSON.stringify(a.metadata)}
                  </pre>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
