"use client";

import { ArrowRight, Bus, Tags, Users } from "lucide-react";
import Link from "next/link";
import { useAsync } from "@/hooks/use-async";
import { api } from "@/lib/api";
import { Alert, Card, CardBody, ScreenHeader, Skeleton, Stat } from "@/components/ui";

export default function AdminOverviewPage() {
  const { data, loading, error } = useAsync(async () => {
    const res = await api.admin.stats();
    return res.stats;
  }, []);

  return (
    <div className="space-y-6">
      <ScreenHeader title="Admin overview" subtitle="Platform configuration and health." />

      {error && <Alert tone="danger">{error.message}</Alert>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {loading
          ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
          : (
            <>
              <Stat label="Users" value={data?.users ?? 0} hint={`${data?.students ?? 0} students`} />
              <Stat label="Tickets issued" value={data?.tickets ?? 0} hint={`${data?.redeemed ?? 0} redeemed`} />
              <Stat label="Successful payments" value={data?.payments ?? 0} />
              <Stat label="Stations" value={data?.stations ?? 0} />
              <Stat label="Vehicles" value={data?.vehicles ?? 0} />
              <Stat label="Deployments" value={data?.deployments ?? 0} />
            </>
          )}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <QuickLink href="/admin/users" icon={Users} title="User management" body="Review accounts and assign roles." />
        <QuickLink href="/admin/catalog" icon={Tags} title="Stations & prices" body="Manage stations, routes and ticket prices." />
        <QuickLink href="/admin/vehicles" icon={Bus} title="Fleet records" body="Register buses and set home stations." />
      </div>

      <Card>
        <CardBody className="space-y-1 text-sm text-ink-muted">
          <p className="font-semibold text-ink">Demonstration data</p>
          <p>
            Seeded buses, stations and ticket prices are demonstration values. Update them here before
            any real deployment. OAU Seat is not officially endorsed by the university.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

function QuickLink({
  href,
  icon: Icon,
  title,
  body
}: {
  href: string;
  icon: typeof Users;
  title: string;
  body: string;
}) {
  return (
    <Link href={href}>
      <Card className="h-full transition-colors hover:bg-surface-muted">
        <CardBody className="space-y-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-secondary">
            <Icon className="h-4 w-4" />
          </span>
          <p className="flex items-center gap-1 text-sm font-semibold">
            {title} <ArrowRight className="h-3.5 w-3.5" />
          </p>
          <p className="text-xs text-ink-muted">{body}</p>
        </CardBody>
      </Card>
    </Link>
  );
}
