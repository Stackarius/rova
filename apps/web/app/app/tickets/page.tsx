"use client";

import { Ticket as TicketIcon } from "lucide-react";
import Link from "next/link";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { formatDateTime, formatNaira } from "@/lib/format";
import { ticketStatus } from "@/lib/status";
import { Alert, Badge, Button, Card, CardBody, EmptyState, ScreenHeader, Skeleton } from "@/components/ui";

export default function TicketsPage() {
  const { data, loading, error, reload } = useAsync(async () => {
    const res = await api.tickets.list(100);
    return res.tickets;
  }, []);

  return (
    <div>
      <ScreenHeader
        title="Tickets"
        subtitle="Your purchase and redemption history."
        action={
          <Link href="/app/buy">
            <Button size="sm">Buy</Button>
          </Link>
        }
      />

      {error && (
        <Alert tone="danger" title="Couldn’t load tickets">
          {error.message}{" "}
          <button onClick={reload} className="font-semibold underline">
            Retry
          </button>
        </Alert>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : data && data.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={TicketIcon}
              title="No tickets yet"
              description="Your digital tickets will appear here after purchase."
              action={
                <Link href="/app/buy">
                  <Button size="sm">Buy your first ticket</Button>
                </Link>
              }
            />
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-3">
          {data?.map((t) => {
            const s = ticketStatus(t.status);
            return (
              <Link key={t.id} href={`/app/ticket/${t.id}`} className="block">
                <Card className="transition-colors hover:bg-surface-muted">
                  <CardBody className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-base font-semibold text-ink">{t.ticketType || "Campus shuttle"}</p>
                        <p className="font-mono text-xs text-ink-muted">{t.ticketCode}</p>
                      </div>
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold">{formatNaira(t.priceKobo)}</span>
                      <span className="text-xs text-ink-muted">{formatDateTime(t.issuedAt)}</span>
                    </div>
                  </CardBody>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
