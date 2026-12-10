"use client";

import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { Alert, Badge, ScreenHeader, Skeleton } from "@/components/ui";

export default function OperatorHistoryPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.validations.list(100);
    return res.validations;
  }, []);

  return (
    <div className="space-y-4">
      <ScreenHeader title="Validation history" subtitle="Recent boarding and drop-off scans." />

      {error && (
        <Alert tone="danger" title="Couldn’t load history">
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
        <div className="rounded-2xl border border-dashed border-line bg-surface-muted p-8 text-center text-sm text-ink-muted">
          No validations recorded yet.
        </div>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {data?.map((v) => (
            <div key={v.id} className="space-y-1 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {v.type === "BOARDING" ? "Boarding" : "Drop-off"}
                </p>
                <Badge tone={v.result === "ACCEPTED" ? "success" : "danger"}>{v.result}</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                {v.ticketCode || "Unknown ticket"} · {formatDateTime(v.createdAt)}
              </p>
              {v.reason && <p className="text-xs text-danger">{v.reason}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
