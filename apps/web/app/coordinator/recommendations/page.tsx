"use client";

import { Activity, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import type { CoordinationRecommendation } from "@/lib/types";
import {
  RecommendationCard,
  RecommendationDetailSheet,
  TYPE_LABELS
} from "@/features/coordination/recommendations";
import { Alert, Button, EmptyState, ScreenHeader, Select, Skeleton } from "@/components/ui";

const PAGE_SIZE = 20;

export default function CoordinatorRecommendationsPage() {
  const [status, setStatus] = useState("OPEN");
  const [priority, setPriority] = useState("");
  const [type, setType] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<CoordinationRecommendation | null>(null);

  const { data, loading, error, reload } = useAsync(
    () =>
      api.coordination.recommendations({
        status,
        priority: priority || undefined,
        type: type || undefined,
        limit: visible,
        offset: 0
      }),
    [status, priority, type, visible]
  );

  function changeFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setVisible(PAGE_SIZE);
  }

  const recs = data?.recommendations ?? [];

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Recommendations"
        subtitle="Evidence-backed operational suggestions. ROVA recommends; you decide."
        action={
          <button
            onClick={reload}
            aria-label="Refresh recommendations"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-ink-muted hover:bg-surface-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        }
      />

      <div className="grid gap-2 sm:grid-cols-3">
        <Select label="Status" name="status" value={status} onChange={(e) => changeFilter(setStatus, e.target.value)}>
          <option value="OPEN">Open</option>
          <option value="ALL">All history</option>
          <option value="DISMISSED">Dismissed</option>
          <option value="RESOLVED">Resolved</option>
          <option value="EXPIRED">Expired</option>
        </Select>
        <Select label="Priority" name="priority" value={priority} onChange={(e) => changeFilter(setPriority, e.target.value)}>
          <option value="">Any priority</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </Select>
        <Select label="Type" name="type" value={type} onChange={(e) => changeFilter(setType, e.target.value)}>
          <option value="">Any type</option>
          {Object.entries(TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      {error && (
        <Alert tone="danger" title="Couldn't load recommendations">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading && !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[16px]" />
          ))}
        </div>
      ) : recs.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No recommendations match"
          description={
            status === "OPEN"
              ? "Nothing needs attention right now. The engine re-evaluates from live queue, fleet and provider data."
              : "No history for this filter yet."
          }
          action={
            <Link href="/coordinator" className="text-xs font-bold text-primary underline">
              Back to overview
            </Link>
          }
        />
      ) : (
        <>
          <p className="text-xs text-ink-muted">
            {data?.total ?? 0} total · showing {recs.length}
          </p>
          <div className="space-y-2">
            {recs.map((rec) => (
              <RecommendationCard key={rec.id} rec={rec} onOpen={() => setSelected(rec)} />
            ))}
          </div>
          {data?.hasMore && (
            <Button variant="secondary" fullWidth onClick={() => setVisible((v) => Math.min(100, v + PAGE_SIZE))}>
              Load more
            </Button>
          )}
        </>
      )}

      {selected && (
        <RecommendationDetailSheet
          id={selected.id}
          initial={selected}
          onClose={() => setSelected(null)}
          onChanged={reload}
        />
      )}
    </div>
  );
}
