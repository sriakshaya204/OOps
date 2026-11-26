import { useEffect, useState } from 'react';
import { AlertCircle, Bike, Car, CheckCircle2, Printer, RotateCcw, Sparkles, Truck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { api, ApiError } from '@/src/lib/api';
import { formatDateTime, formatDurationMinutes } from '@/src/lib/format';
import type {
  ParkingSession,
  PassType,
  SlotRecommendation,
  VehicleType,
} from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';

interface EntryPageProps {
  onCheckedIn: () => void;
}

const VEHICLE_OPTIONS: Array<{ value: VehicleType; label: string; sub: string; icon: typeof Car }> = [
  { value: 'Two-Wheeler', label: 'Two-Wheeler', sub: 'Small -> Medium', icon: Bike },
  { value: 'Car', label: 'Car', sub: 'Medium -> Large', icon: Car },
  { value: 'Heavy Vehicle', label: 'Heavy Vehicle', sub: 'Large only', icon: Truck },
];

const DURATION_PRESETS: Array<{ label: string; passType: PassType; hours: number | null }> = [
  { label: '1 hr', passType: 'Hourly', hours: 1 },
  { label: '2 hrs', passType: 'Hourly', hours: 2 },
  { label: '4 hrs', passType: 'Hourly', hours: 4 },
  { label: '8 hrs', passType: 'Hourly', hours: 8 },
  { label: 'Daily Pass', passType: 'Daily Pass', hours: 24 },
  { label: 'Monthly Pass', passType: 'Monthly Pass', hours: null },
];

export function EntryPage({ onCheckedIn }: EntryPageProps) {
  const [plate, setPlate] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('Car');
  const [driverPhone, setDriverPhone] = useState('');
  const [passType, setPassType] = useState<PassType>('Hourly');
  const [expectedHours, setExpectedHours] = useState<number>(2);

  const [recommendation, setRecommendation] = useState<SlotRecommendation | null>(null);
  const [loadingRec, setLoadingRec] = useState(false);
  const [manualOverrideId, setManualOverrideId] = useState<string>('auto');
  const [submitting, setSubmitting] = useState(false);
  const [issuedTicket, setIssuedTicket] = useState<ParkingSession | null>(null);

  async function fetchRecommendation(
    vt: VehicleType,
    pt: PassType,
    hrs: number
  ) {
    setLoadingRec(true);
    try {
      const rec = await api.recommendSlot({
        vehicleType: vt,
        passType: pt,
        expectedDurationHours: pt === 'Hourly' ? hrs : pt === 'Daily Pass' ? 24 : null,
      });
      setRecommendation(rec);
    } catch {
      // Ignore transient error; submit enforces server check
    } finally {
      setLoadingRec(false);
    }
  }

  useEffect(() => {
    setManualOverrideId('auto');
    fetchRecommendation(vehicleType, passType, expectedHours);
  }, [vehicleType, passType, expectedHours]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!plate.trim()) {
      toast.error('Enter the vehicle number plate');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createEntry({
        plate: plate.trim(),
        vehicleType,
        driverPhone: driverPhone.trim() || undefined,
        passType,
        expectedDurationHours: passType === 'Hourly' ? expectedHours : passType === 'Daily Pass' ? 24 : null,
        manualSlotId: manualOverrideId === 'auto' ? null : Number(manualOverrideId),
      });
      setIssuedTicket(res.session);
      toast.success(`Checked in ${res.session.plate} -> Slot ${res.session.slotNumber}`);
      onCheckedIn();
      fetchRecommendation(vehicleType, passType, expectedHours);
    } catch (err) {
      if (err instanceof ApiError && err.data?.full) {
        toast.error(err.message);
        fetchRecommendation(vehicleType, passType, expectedHours);
      } else {
        toast.error(err instanceof Error ? err.message : 'Check-in failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForm() {
    setPlate('');
    setDriverPhone('');
    setManualOverrideId('auto');
    setIssuedTicket(null);
    fetchRecommendation(vehicleType, passType, expectedHours);
  }

  const selectedSlotDisplay =
    manualOverrideId === 'auto'
      ? recommendation?.recommendedSlot
      : recommendation?.compatibleAvailableSlots.find((s) => String(s.id) === manualOverrideId) ??
        null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Fast Check-In Form */}
      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>Vehicle Entry Check-In</CardTitle>
          <CardDescription>
            Enter plate, choose vehicle class and expected duration for automatic slot assignment
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Number Plate */}
            <div className="space-y-1.5">
              <Label htmlFor="entry-plate">Vehicle Number Plate *</Label>
              <Input
                id="entry-plate"
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                placeholder="e.g., KA-01-AB-1234"
                className="font-mono text-base tracking-wider uppercase h-11"
                autoFocus
                required
              />
            </div>

            {/* Vehicle Type Segmented Cards */}
            <div className="space-y-2">
              <Label>Vehicle Type *</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {VEHICLE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = vehicleType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVehicleType(opt.value)}
                      className={`flex items-center gap-3 rounded-md border p-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-primary bg-primary/8 text-foreground'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50'
                      }`}
                    >
                      <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-primary' : ''}`} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground whitespace-nowrap">
                          {opt.label}
                        </div>
                        <div className="text-xs text-muted-foreground">{opt.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Duration Presets & Custom Hours */}
            <div className="space-y-2">
              <Label>Expected Stay / Pass *</Label>
              <div className="flex flex-wrap gap-2">
                {DURATION_PRESETS.map((preset) => {
                  const isActive =
                    preset.passType === passType &&
                    (preset.passType !== 'Hourly' || preset.hours === expectedHours);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setPassType(preset.passType);
                        if (preset.hours !== null) setExpectedHours(preset.hours);
                      }}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {passType === 'Hourly' && (
                <div className="pt-2 flex items-center gap-3">
                  <Label htmlFor="custom-hours" className="text-xs text-muted-foreground whitespace-nowrap">
                    Custom hours:
                  </Label>
                  <Input
                    id="custom-hours"
                    type="number"
                    min={0.5}
                    max={240}
                    step={0.5}
                    value={expectedHours}
                    onChange={(e) => setExpectedHours(Math.max(0.5, Number(e.target.value) || 1))}
                    className="w-28 font-mono tabular-nums h-9"
                  />
                  <span className="text-xs text-muted-foreground">
                    {expectedHours < 2
                      ? 'Assigned nearest entrance'
                      : expectedHours > 4
                      ? 'Assigned upper/far bay'
                      : 'Standard zone priority'}
                  </span>
                </div>
              )}
            </div>

            {/* Optional Phone */}
            <div className="space-y-1.5">
              <Label htmlFor="driver-phone">Driver Phone (optional)</Label>
              <Input
                id="driver-phone"
                type="tel"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="+91 98450 00000"
              />
            </div>

            {/* Slot Assignment & Manual Override */}
            <div className="rounded-md border border-border bg-muted/40 p-4 space-y-3">
              {recommendation?.full ? (
                <div className="flex items-start gap-3 text-red-600 dark:text-red-400">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-sm">
                    <div className="font-semibold">Lot full for this vehicle type</div>
                    <p className="text-xs text-muted-foreground">
                      {recommendation.estimatedWaitMinutes != null
                        ? `Estimated wait: ~${formatDurationMinutes(
                            recommendation.estimatedWaitMinutes
                          )} (earliest expected exit ${
                            recommendation.earliestExpectedExit
                              ? formatDateTime(recommendation.earliestExpectedExit)
                              : 'soon'
                          })`
                        : 'No hourly vehicles due to exit soon. Check Active Vehicles or Slot Map.'}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {manualOverrideId === 'auto'
                            ? 'Auto-Assigned Best Slot'
                            : 'Manual Slot Override'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="font-mono text-2xl font-bold tabular-nums">
                          {loadingRec ? '...' : selectedSlotDisplay?.slotNumber ?? '—'}
                        </span>
                        {selectedSlotDisplay && (
                          <span className="text-xs text-muted-foreground">
                            {selectedSlotDisplay.zone} · {selectedSlotDisplay.size} slot
                          </span>
                        )}
                      </div>
                      {manualOverrideId === 'auto' && recommendation?.reason && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {recommendation.reason}
                        </p>
                      )}
                    </div>
                  </div>

                  {recommendation && recommendation.compatibleAvailableSlots.length > 0 && (
                    <div className="pt-2 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <Label className="text-xs text-muted-foreground">
                        Override slot manually ({recommendation.compatibleAvailableSlots.length} eligible):
                      </Label>
                      <Select value={manualOverrideId} onValueChange={setManualOverrideId}>
                        <SelectTrigger className="w-full sm:w-64 h-9 text-xs">
                          <SelectValue placeholder="Use auto-assigned slot" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">
                            Auto ({recommendation.recommendedSlot?.slotNumber} ·{' '}
                            {recommendation.recommendedSlot?.zone})
                          </SelectItem>
                          {recommendation.compatibleAvailableSlots.map((slot) => (
                            <SelectItem key={slot.id} value={String(slot.id)}>
                              {slot.slotNumber} · {slot.zone} ({slot.size})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex items-center gap-3">
              <Button
                type="submit"
                size="lg"
                className="flex-1"
                disabled={submitting || Boolean(recommendation?.full)}
              >
                {submitting ? 'Assigning Slot...' : 'Confirm Check-In & Issue Ticket'}
              </Button>
              <Button type="button" variant="outline" size="lg" onClick={handleResetForm}>
                <RotateCcw className="h-4 w-4" />
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Ticket / QR Preview */}
      <Card className="lg:col-span-5 printable-receipt">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Entry Ticket &amp; QR Preview</CardTitle>
            <CardDescription>
              {issuedTicket
                ? 'Active parking pass issued'
                : 'Preview updates after check-in confirmation'}
            </CardDescription>
          </div>
          {issuedTicket && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="no-print"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {issuedTicket ? (
            <div className="space-y-5">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4" />
                <span>Slot locked and confirmed</span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-md border border-border bg-white p-5 text-slate-900">
                <QRCodeSVG
                  value={JSON.stringify({
                    ticketId: issuedTicket.ticketId,
                    plate: issuedTicket.plate,
                    slot: issuedTicket.slotNumber,
                  })}
                  size={148}
                />
                <div className="mt-3 font-mono text-sm font-bold tracking-wider">
                  {issuedTicket.ticketId}
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-sm border-t border-border pt-4">
                <div>
                  <dt className="text-xs text-muted-foreground">Plate Number</dt>
                  <dd className="font-mono font-semibold">{issuedTicket.plate}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Assigned Slot</dt>
                  <dd className="font-mono font-semibold">
                    {issuedTicket.slotNumber} ({issuedTicket.zone})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Vehicle Type</dt>
                  <dd className="font-medium">{issuedTicket.vehicleType}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Stay Type</dt>
                  <dd className="font-medium tabular-nums">
                    {issuedTicket.passType === 'Hourly' && issuedTicket.expectedDurationHours
                      ? `${issuedTicket.expectedDurationHours} hrs`
                      : issuedTicket.passType}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Entry Time</dt>
                  <dd className="font-mono text-xs tabular-nums">
                    {formatDateTime(issuedTicket.entryTime)}
                  </dd>
                </div>
              </dl>

              <Button
                type="button"
                variant="secondary"
                className="w-full no-print"
                onClick={handleResetForm}
              >
                Check In Next Vehicle
              </Button>
            </div>
          ) : (
            <div className="py-12 text-center space-y-3">
              <div className="mx-auto h-28 w-28 rounded-md border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground font-mono">
                QR TICKET
              </div>
              <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                Complete the check-in form to generate a scannable entry ticket and lock the slot.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
