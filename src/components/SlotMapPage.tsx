import { useEffect, useState } from 'react';
import { AlertTriangle, Bike, Car, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import { formatDateTime, formatRemaining } from '@/src/lib/format';
import type {
  ParkingSession,
  SlotRecord,
  SlotSize,
  SlotStatus,
  StaffRole,
  ZoneRecord,
} from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { Skeleton } from '@/src/components/ui/skeleton';

interface SlotMapPageProps {
  userRole: StaffRole;
  onNavigateToExit: (ticketId: string) => void;
  onUpdated: () => void;
}

const STATUS_STYLE: Record<
  SlotStatus,
  { tile: string; label: string; text: string }
> = {
  Available: {
    tile: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 hover:border-emerald-500',
    label: 'Available',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  Occupied: {
    tile: 'border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/35 hover:border-blue-500',
    label: 'Occupied',
    text: 'text-blue-700 dark:text-blue-300',
  },
  Reserved: {
    tile: 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 hover:border-amber-500',
    label: 'Reserved',
    text: 'text-amber-700 dark:text-amber-300',
  },
  Maintenance: {
    tile: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 hover:border-slate-500',
    label: 'Maint.',
    text: 'text-slate-600 dark:text-slate-400',
  },
};

export function SlotMapPage({ userRole, onNavigateToExit, onUpdated }: SlotMapPageProps) {
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [slots, setSlots] = useState<SlotRecord[]>([]);
  const [activeBySlotId, setActiveBySlotId] = useState<Record<number, ParkingSession>>({});
  const [loading, setLoading] = useState(true);

  const [zoneFilter, setZoneFilter] = useState<string>('All');
  const [sizeFilter, setSizeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  const [selectedSlot, setSelectedSlot] = useState<SlotRecord | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  async function loadSlots() {
    setLoading(true);
    try {
      const res = await api.getSlots();
      setZones(res.zones);
      setSlots(res.slots);
      setActiveBySlotId(res.activeBySlotId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load slot map');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSlots();
  }, []);

  async function handleStatusUpdate(slot: SlotRecord, nextStatus: SlotStatus) {
    setUpdatingStatus(true);
    try {
      const res = await api.updateSlot(slot.id, { status: nextStatus });
      setSlots((prev) => prev.map((s) => (s.id === slot.id ? res.slot : s)));
      setSelectedSlot(res.slot);
      toast.success(`Slot ${slot.slotNumber} marked ${nextStatus}`);
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update slot');
    } finally {
      setUpdatingStatus(false);
    }
  }

  const filteredSlots = slots.filter((s) => {
    if (zoneFilter !== 'All' && s.zone !== zoneFilter) return false;
    if (sizeFilter !== 'All' && s.size !== sizeFilter) return false;
    if (statusFilter !== 'All' && s.status !== statusFilter) return false;
    return true;
  });

  const visibleZones = zones.filter((z) =>
    zoneFilter === 'All' ? true : z.name === zoneFilter
  );

  const activeSession = selectedSlot ? activeBySlotId[selectedSlot.id] : undefined;

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filters & Legend */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={zoneFilter} onValueChange={setZoneFilter}>
              <SelectTrigger className="w-36 h-9 text-xs">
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

            <Select value={sizeFilter} onValueChange={setSizeFilter}>
              <SelectTrigger className="w-36 h-9 text-xs">
                <SelectValue placeholder="Size" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Sizes</SelectItem>
                <SelectItem value="Small">Small (2W)</SelectItem>
                <SelectItem value="Medium">Medium (Car)</SelectItem>
                <SelectItem value="Large">Large (Heavy)</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40 h-9 text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Statuses</SelectItem>
                <SelectItem value="Available">Available</SelectItem>
                <SelectItem value="Occupied">Occupied</SelectItem>
                <SelectItem value="Reserved">Reserved</SelectItem>
                <SelectItem value="Maintenance">Maintenance</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            {(['Available', 'Occupied', 'Reserved', 'Maintenance'] as SlotStatus[]).map((st) => (
              <span key={st} className="inline-flex items-center gap-1.5">
                <span
                  className={`h-3 w-3 rounded-xs border ${STATUS_STYLE[st].tile}`}
                />
                <span>{st}</span>
              </span>
            ))}
            <span className="text-border">|</span>
            <span>S: Small · M: Medium · L: Large</span>
          </div>
        </CardContent>
      </Card>

      {/* Zone Grids */}
      {visibleZones.map((zone) => {
        const zoneSlots = filteredSlots.filter((s) => s.zone === zone.name);
        if (zoneSlots.length === 0) return null;

        const freeCount = zoneSlots.filter((s) => s.status === 'Available').length;

        return (
          <Card key={zone.id}>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle>{zone.name}</CardTitle>
                <CardDescription>{zone.description}</CardDescription>
              </div>
              <div className="text-xs font-mono tabular-nums text-muted-foreground">
                {freeCount} / {zoneSlots.length} available
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
                {zoneSlots.map((slot) => {
                  const occupant = activeBySlotId[slot.id];
                  const isOverstay = Boolean(occupant?.isOverstay);
                  const style = STATUS_STYLE[slot.status];
                  const sizeCode = slot.size[0];
                  const SizeIcon =
                    slot.size === 'Small' ? Bike : slot.size === 'Medium' ? Car : Truck;

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => setSelectedSlot(slot)}
                      className={`group relative flex flex-col justify-between rounded-md border p-2 text-left transition-colors cursor-pointer min-h-[68px] ${
                        isOverstay
                          ? 'border-red-500 bg-red-50/80 dark:bg-red-950/40'
                          : style.tile
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-semibold truncate">
                          {slot.slotNumber}
                        </span>
                        <span className="font-mono text-[11px] font-medium text-muted-foreground">
                          {sizeCode}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-1">
                        <SizeIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span
                          className={`text-[11px] font-medium truncate ${
                            isOverstay
                              ? 'text-red-600 dark:text-red-400'
                              : style.text
                          }`}
                        >
                          {isOverstay ? 'Overstay' : style.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* Slot Detail Modal */}
      <Dialog open={Boolean(selectedSlot)} onOpenChange={(open) => !open && setSelectedSlot(null)}>
        <DialogContent>
          {selectedSlot && (
            <>
              <DialogHeader>
                <DialogTitle className="font-mono">
                  Slot {selectedSlot.slotNumber} · {selectedSlot.zone}
                </DialogTitle>
                <DialogDescription>
                  Size: {selectedSlot.size} · Status: {selectedSlot.status} · Entrance proximity #{selectedSlot.distanceFromEntrance}
                </DialogDescription>
              </DialogHeader>

              {activeSession ? (
                <div className="space-y-4 rounded-md border border-border bg-muted/30 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-mono text-lg font-bold">{activeSession.plate}</div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {activeSession.ticketId} · {activeSession.vehicleType}
                      </div>
                    </div>
                    {activeSession.isOverstay && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Overstay
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Entry Time</dt>
                      <dd className="font-mono mt-0.5">{formatDateTime(activeSession.entryTime)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Remaining</dt>
                      <dd className="font-mono mt-0.5">
                        {formatRemaining(activeSession.remainingMinutes, activeSession.passType)}
                      </dd>
                    </div>
                  </dl>

                  <Button
                    className="w-full"
                    onClick={() => {
                      const ticketId = activeSession.ticketId;
                      setSelectedSlot(null);
                      onNavigateToExit(ticketId);
                    }}
                  >
                    Proceed to Exit Checkout
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    This {selectedSlot.size.toLowerCase()} slot is currently{' '}
                    <span className="font-medium text-foreground">{selectedSlot.status}</span>.
                  </p>

                  {userRole === 'admin' && (
                    <div className="space-y-2 border-t border-border pt-4">
                      <div className="text-xs font-medium text-muted-foreground">
                        Administrator Status Override
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(['Available', 'Reserved', 'Maintenance'] as SlotStatus[]).map((st) => (
                          <Button
                            key={st}
                            variant={selectedSlot.status === st ? 'default' : 'outline'}
                            size="sm"
                            disabled={updatingStatus || selectedSlot.status === st}
                            onClick={() => handleStatusUpdate(selectedSlot, st)}
                          >
                            Mark {st}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
