import { useEffect, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import { formatDateTime, formatRemaining } from '@/src/lib/format';
import type { ParkingSession, ZoneRecord } from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { Skeleton } from '@/src/components/ui/skeleton';

interface ActiveVehiclesPageProps {
  initialOverstayOnly?: boolean;
  onNavigateToExit: (ticketId: string) => void;
}

export function ActiveVehiclesPage({
  initialOverstayOnly = false,
  onNavigateToExit,
}: ActiveVehiclesPageProps) {
  const [sessions, setSessions] = useState<ParkingSession[]>([]);
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [vehicleType, setVehicleType] = useState('All');
  const [zone, setZone] = useState('All');
  const [overstayOnly, setOverstayOnly] = useState(initialOverstayOnly);

  async function loadActive() {
    setLoading(true);
    try {
      const [activeRes, slotsRes] = await Promise.all([
        api.getActiveSessions({ search, vehicleType, zone, overstayOnly }),
        api.getSlots(),
      ]);
      setSessions(activeRes.sessions);
      setZones(slotsRes.zones);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load active vehicles');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadActive();
  }, [vehicleType, zone, overstayOnly]);

  useEffect(() => {
    setOverstayOnly(initialOverstayOnly);
  }, [initialOverstayOnly]);

  const displayed = sessions.filter((s) => {
    if (!search.trim()) return true;
    const q = search.trim().toUpperCase();
    return (
      s.plate.toUpperCase().includes(q) ||
      s.ticketId.toUpperCase().includes(q) ||
      s.slotNumber.toUpperCase().includes(q)
    );
  });

  return (
    <Card>
      <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <CardTitle>Active Parked Vehicles</CardTitle>
          <CardDescription>
            Live occupancy roster with remaining stay countdown and overstay alerts
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search plate, ticket, slot..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          <Select value={vehicleType} onValueChange={setVehicleType}>
            <SelectTrigger className="w-36 h-9 text-xs">
              <SelectValue placeholder="Vehicle Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Types</SelectItem>
              <SelectItem value="Two-Wheeler">Two-Wheeler</SelectItem>
              <SelectItem value="Car">Car</SelectItem>
              <SelectItem value="Heavy Vehicle">Heavy Vehicle</SelectItem>
            </SelectContent>
          </Select>

          <Select value={zone} onValueChange={setZone}>
            <SelectTrigger className="w-32 h-9 text-xs">
              <SelectValue placeholder="Zone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Zones</SelectItem>
              {zones.map((z) => (
                <SelectItem key={z.id} value={z.name}>
                  {z.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant={overstayOnly ? 'destructive' : 'outline'}
            size="sm"
            onClick={() => setOverstayOnly((v) => !v)}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Overstays Only
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : displayed.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            No active vehicles match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2.5 pr-4 font-medium">Plate</th>
                  <th className="py-2.5 pr-4 font-medium">Ticket ID</th>
                  <th className="py-2.5 pr-4 font-medium">Vehicle Type</th>
                  <th className="py-2.5 pr-4 font-medium">Slot / Zone</th>
                  <th className="py-2.5 pr-4 font-medium">Entry Time</th>
                  <th className="py-2.5 pr-4 font-medium">Time Remaining</th>
                  <th className="py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {displayed.map((s) => (
                  <tr
                    key={s.id}
                    className={
                      s.isOverstay
                        ? 'bg-red-50/70 dark:bg-red-950/20'
                        : 'hover:bg-muted/40'
                    }
                  >
                    <td className="py-3 pr-4 font-mono font-semibold">{s.plate}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                      {s.ticketId}
                    </td>
                    <td className="py-3 pr-4 text-xs">{s.vehicleType}</td>
                    <td className="py-3 pr-4 text-xs">
                      <span className="font-mono font-semibold">{s.slotNumber}</span>
                      <span className="text-muted-foreground"> · {s.zone}</span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-muted-foreground">
                      {formatDateTime(s.entryTime)}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium tabular-nums">
                      {s.isOverstay ? (
                        <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {formatRemaining(s.remainingMinutes, s.passType)}
                        </span>
                      ) : (
                        <span className="text-foreground">
                          {formatRemaining(s.remainingMinutes, s.passType)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigateToExit(s.ticketId)}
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
  );
}
