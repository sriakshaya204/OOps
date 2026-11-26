import { AlertTriangle, ArrowRight, Bike, Car, Clock, IndianRupee, Layers, Truck } from 'lucide-react';
import type { DashboardSummary, ParkingSession, VehicleType } from '@/src/types/parking';
import { formatCurrency, formatDurationMinutes, formatRemaining, formatTimeOnly } from '@/src/lib/format';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Skeleton } from '@/src/components/ui/skeleton';

interface DashboardPageProps {
  data: DashboardSummary | null;
  loading: boolean;
  onNavigate: (page: 'entry' | 'exit' | 'slots' | 'active', prefillQuery?: string) => void;
}

const VEHICLE_COLORS: Record<VehicleType, { stroke: string; bar: string; label: string }> = {
  'Two-Wheeler': { stroke: '#0ea5e9', bar: 'bg-sky-500', label: 'Two-Wheelers' },
  Car: { stroke: '#2563eb', bar: 'bg-blue-600', label: 'Cars' },
  'Heavy Vehicle': { stroke: '#d97706', bar: 'bg-amber-600', label: 'Heavy Vehicles' },
};

export function DashboardPage({ data, loading, onNavigate }: DashboardPageProps) {
  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const occupancyPct =
    data.totalSlots > 0 ? Math.round((data.occupiedSlots / data.totalSlots) * 100) : 0;

  // Donut chart geometry
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const totalOccupiedForDonut = Math.max(
    1,
    data.byVehicleType.reduce((sum, v) => sum + v.activeCount, 0)
  );
  let cumulativeOffset = 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Facility Occupancy</span>
              <Layers className="h-4 w-4" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">{occupancyPct}%</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {data.occupiedSlots} / {data.totalSlots} slots
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              {data.availableSlots} available · {data.reservedSlots} reserved · {data.maintenanceSlots} maintenance
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Today&apos;s Revenue</span>
              <IndianRupee className="h-4 w-4" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">
                {formatCurrency(data.todayRevenue)}
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              {data.todayCompletedCount} completed checkouts today
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Vehicles Currently Parked</span>
              <Car className="h-4 w-4" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums">{data.activeVehiclesCount}</span>
              <span className="text-xs text-muted-foreground">active sessions</span>
            </div>
            <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
              {data.byVehicleType.map((item) => (
                <span key={item.vehicleType}>
                  {item.vehicleType === 'Two-Wheeler'
                    ? '2W'
                    : item.vehicleType === 'Heavy Vehicle'
                    ? 'HV'
                    : 'Car'}
                  : {item.activeCount}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Attention Queue</span>
              <Clock className="h-4 w-4" />
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  data.overstayCount > 0 ? 'text-red-600 dark:text-red-400' : ''
                }`}
              >
                {data.overstayCount}
              </span>
              <span className="text-xs text-muted-foreground">
                overstays · {data.expiringSoonCount} expiring &le;45m
              </span>
            </div>
            <div className="mt-2">
              <button
                type="button"
                onClick={() => onNavigate('active')}
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                View active queue <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row: Vehicle Type Donut + Zone Occupancy Progress Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Occupancy by Vehicle Type</CardTitle>
            <CardDescription>
              Active parked fleet mix compared against primary slot capacity
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative h-40 w-40 shrink-0">
              <svg viewBox="0 0 144 144" className="h-full w-full -rotate-90">
                <circle
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="18"
                  className="text-muted"
                />
                {data.byVehicleType.map((item) => {
                  const pct = item.activeCount / totalOccupiedForDonut;
                  const dashLength = pct * circumference;
                  const offset = cumulativeOffset;
                  cumulativeOffset += dashLength;
                  if (item.activeCount === 0) return null;
                  return (
                    <circle
                      key={item.vehicleType}
                      cx="72"
                      cy="72"
                      r={radius}
                      fill="none"
                      stroke={VEHICLE_COLORS[item.vehicleType].stroke}
                      strokeWidth="18"
                      strokeDasharray={`${dashLength} ${circumference - dashLength}`}
                      strokeDashoffset={-offset}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-bold tabular-nums">{data.activeVehiclesCount}</span>
                <span className="text-xs text-muted-foreground">Parked</span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-4">
              {data.byVehicleType.map((item) => {
                const pct =
                  item.capacity > 0
                    ? Math.min(100, Math.round((item.activeCount / item.capacity) * 100))
                    : 0;
                const Icon =
                  item.vehicleType === 'Two-Wheeler'
                    ? Bike
                    : item.vehicleType === 'Car'
                    ? Car
                    : Truck;
                return (
                  <div key={item.vehicleType} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 font-medium">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                        {item.vehicleType}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {item.activeCount} parked · {item.availableForPrimary} primary free
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${VEHICLE_COLORS[item.vehicleType].bar}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Zone Capacity &amp; Availability</CardTitle>
              <CardDescription>
                Multi-level breakdown by entrance proximity
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('slots')}>
              Open Slot Map
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {data.byZone.map((z) => {
              const usedPct = z.total > 0 ? Math.round((z.occupied / z.total) * 100) : 0;
              return (
                <div key={z.zone} className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{z.zone}</span>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {z.occupied}/{z.total} occupied ({usedPct}%) · {z.available} free
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground tabular-nums">
                    <span>Small free: {z.smallAvailable}</span>
                    <span>·</span>
                    <span>Medium free: {z.mediumAvailable}</span>
                    <span>·</span>
                    <span>Large free: {z.largeAvailable}</span>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Expiring Soon & Overstays Table */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle>Overstays &amp; Slots Expiring Soon</CardTitle>
            <CardDescription>
              Vehicles past expected exit time or due within the next 45 minutes
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => onNavigate('entry')}>
              New Vehicle Entry
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {data.expiringAndOverstay.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No vehicles are currently overdue or expiring within 45 minutes.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Plate</th>
                    <th className="py-2.5 pr-4 font-medium">Ticket</th>
                    <th className="py-2.5 pr-4 font-medium">Vehicle / Slot</th>
                    <th className="py-2.5 pr-4 font-medium">Entry</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.expiringAndOverstay.map((session: ParkingSession) => (
                    <tr
                      key={session.id}
                      className={
                        session.isOverstay
                          ? 'bg-red-50/70 dark:bg-red-950/20'
                          : 'hover:bg-muted/40'
                      }
                    >
                      <td className="py-3 pr-4 font-mono font-semibold">{session.plate}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                        {session.ticketId}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        <span className="font-medium text-foreground">{session.slotNumber}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          · {session.zone} · {session.vehicleType}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs font-mono tabular-nums text-muted-foreground">
                        {formatTimeOnly(session.entryTime)} (
                        {session.expectedDurationHours
                          ? formatDurationMinutes(Math.round(session.expectedDurationHours * 60))
                          : session.passType}
                        )
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium tabular-nums">
                        {session.isOverstay ? (
                          <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Overstay ({formatRemaining(session.remainingMinutes, session.passType)})
                          </span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">
                            Expiring ({formatRemaining(session.remainingMinutes, session.passType)})
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onNavigate('exit', session.ticketId)}
                        >
                          Check Out
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
