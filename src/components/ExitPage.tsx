import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, Search } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import { formatCurrency, formatDateTime, formatDurationMinutes } from '@/src/lib/format';
import type { FeeBreakdown, ParkingSession } from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';

interface ExitPageProps {
  initialQuery?: string;
  onCheckedOut: () => void;
}

export function ExitPage({ initialQuery = '', onCheckedOut }: ExitPageProps) {
  const [query, setQuery] = useState(initialQuery);
  const [matches, setMatches] = useState<
    Array<{ session: ParkingSession; feePreview: FeeBreakdown }>
  >([]);
  const [recentActive, setRecentActive] = useState<ParkingSession[]>([]);
  const [selected, setSelected] = useState<{
    session: ParkingSession;
    feePreview: FeeBreakdown;
  } | null>(null);
  const [receipt, setReceipt] = useState<FeeBreakdown | null>(null);
  const [searching, setSearching] = useState(false);
  const [processing, setProcessing] = useState(false);

  async function loadRecentActive() {
    try {
      const res = await api.getActiveSessions();
      setRecentActive(res.sessions.slice(0, 8));
    } catch {
      // Ignore
    }
  }

  async function runLookup(q: string) {
    if (!q.trim()) {
      setMatches([]);
      return;
    }
    setSearching(true);
    try {
      const res = await api.lookupSessions(q.trim());
      setMatches(res.matches);
      if (res.matches.length === 1) {
        setSelected(res.matches[0]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    loadRecentActive();
  }, []);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setReceipt(null);
      runLookup(initialQuery);
    }
  }, [initialQuery]);

  async function handleSelectQuickSession(session: ParkingSession) {
    setQuery(session.ticketId);
    setReceipt(null);
    await runLookup(session.ticketId);
  }

  async function handleConfirmCheckout() {
    if (!selected) return;
    setProcessing(true);
    try {
      const res = await api.checkoutSession(selected.session.id);
      setReceipt(res.receipt);
      setSelected(null);
      setMatches([]);
      setQuery('');
      toast.success(
        `Checked out ${res.receipt.plate} · Slot ${res.receipt.slotNumber} is now Available`
      );
      onCheckedOut();
      loadRecentActive();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check-out failed');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Search & Fee Calculation */}
      <div className="lg:col-span-7 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Vehicle Exit &amp; Fee Calculation</CardTitle>
            <CardDescription>
              Search by vehicle number plate or ticket ID to compute parking charges and release the slot
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setReceipt(null);
                runLookup(query);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value.toUpperCase())}
                  placeholder="Enter plate (KA-01-...) or ticket ID (PW-...)"
                  className="pl-9 font-mono uppercase"
                />
              </div>
              <Button type="submit" disabled={searching}>
                {searching ? 'Searching...' : 'Find Vehicle'}
              </Button>
            </form>

            {/* Quick-pick currently parked vehicles */}
            {!selected && matches.length === 0 && recentActive.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">
                  Quick select parked vehicles
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {recentActive.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleSelectQuickSession(s)}
                      className={`flex items-center justify-between rounded-md border p-2.5 text-left text-xs transition-colors hover:bg-muted/60 cursor-pointer ${
                        s.isOverstay
                          ? 'border-red-300 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-border bg-card'
                      }`}
                    >
                      <div>
                        <div className="font-mono font-semibold text-sm">{s.plate}</div>
                        <div className="text-muted-foreground">
                          {s.slotNumber} · {s.vehicleType}
                        </div>
                      </div>
                      <span
                        className={`font-mono ${
                          s.isOverstay
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {s.isOverstay ? 'OVERSTAY' : s.ticketId.slice(-6)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Multiple search results */}
            {matches.length > 1 && !selected && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">
                  {matches.length} matching active sessions
                </div>
                <div className="divide-y divide-border rounded-md border border-border">
                  {matches.map((m) => (
                    <button
                      key={m.session.id}
                      type="button"
                      onClick={() => setSelected(m)}
                      className="w-full flex items-center justify-between p-3 text-left text-sm hover:bg-muted/50 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-semibold">{m.session.plate}</span>
                        <span className="text-xs text-muted-foreground ml-2">
                          {m.session.ticketId} · Slot {m.session.slotNumber}
                        </span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(m.feePreview.totalFee)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Selected Vehicle Fee Breakdown */}
            {selected && (
              <div className="rounded-md border border-border bg-muted/30 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <div className="font-mono text-xl font-bold">{selected.feePreview.plate}</div>
                    <div className="text-xs text-muted-foreground mt-0.5 font-mono">
                      {selected.feePreview.ticketId} · Slot {selected.feePreview.slotNumber} (
                      {selected.feePreview.zone}) · {selected.feePreview.vehicleType}
                    </div>
                  </div>
                  {selected.feePreview.isOverstay && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-4 w-4" />
                      Overstay (+{formatDurationMinutes(selected.feePreview.overstayMinutes)})
                    </div>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Entry Time</dt>
                    <dd className="font-mono text-xs tabular-nums">
                      {formatDateTime(selected.feePreview.entryTime)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Actual Duration</dt>
                    <dd className="font-mono text-xs tabular-nums">
                      {formatDurationMinutes(selected.feePreview.actualMinutes)} (
                      {selected.feePreview.billedHours}h billed)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Base Charge ({selected.feePreview.passType})
                    </dt>
                    <dd className="font-mono font-medium tabular-nums">
                      {formatCurrency(selected.feePreview.baseFee)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Overstay Penalty</dt>
                    <dd
                      className={`font-mono font-medium tabular-nums ${
                        selected.feePreview.overstayFee > 0
                          ? 'text-red-600 dark:text-red-400'
                          : ''
                      }`}
                    >
                      {formatCurrency(selected.feePreview.overstayFee)}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center justify-between border-t border-border pt-4">
                  <span className="text-sm font-medium text-muted-foreground">Total Amount Due</span>
                  <span className="font-mono text-2xl font-bold tabular-nums">
                    {formatCurrency(selected.feePreview.totalFee)}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <Button
                    size="lg"
                    className="flex-1"
                    onClick={handleConfirmCheckout}
                    disabled={processing}
                  >
                    {processing ? 'Processing Exit...' : 'Confirm Payment & Release Slot'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => setSelected(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Right: Printable Receipt */}
      <Card className="lg:col-span-5 printable-receipt">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Exit Receipt</CardTitle>
            <CardDescription>
              {receipt ? 'Payment recorded · Slot released' : 'Generated upon checkout confirmation'}
            </CardDescription>
          </div>
          {receipt && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="no-print"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              Print Receipt
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {receipt ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4" />
                <span>Session completed · Slot {receipt.slotNumber} now Available</span>
              </div>

              <div className="border-y border-dashed border-border py-4 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Facility</span>
                  <span className="font-semibold">ParkWise Multi-Level</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Ticket ID</span>
                  <span className="font-mono font-semibold">{receipt.ticketId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Plate Number</span>
                  <span className="font-mono font-semibold">{receipt.plate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Slot / Zone</span>
                  <span className="font-mono">
                    {receipt.slotNumber} · {receipt.zone}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Entry Time</span>
                  <span className="font-mono text-xs tabular-nums">
                    {formatDateTime(receipt.entryTime)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Exit Time</span>
                  <span className="font-mono text-xs tabular-nums">
                    {formatDateTime(receipt.exitTime)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Duration</span>
                  <span className="font-mono tabular-nums">
                    {formatDurationMinutes(receipt.actualMinutes)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-border">
                  <span className="text-muted-foreground">Base Fee</span>
                  <span className="font-mono tabular-nums">{formatCurrency(receipt.baseFee)}</span>
                </div>
                {receipt.overstayFee > 0 && (
                  <div className="flex justify-between text-red-600 dark:text-red-400">
                    <span>Overstay Penalty</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(receipt.overstayFee)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-border text-base font-bold">
                  <span>Total Paid</span>
                  <span className="font-mono tabular-nums">{formatCurrency(receipt.totalFee)}</span>
                </div>
              </div>

              <div className="flex flex-col items-center pt-1">
                <div className="rounded-md bg-white p-2 border border-border">
                  <QRCodeSVG
                    value={JSON.stringify({
                      receipt: receipt.ticketId,
                      plate: receipt.plate,
                      paid: receipt.totalFee,
                    })}
                    size={96}
                  />
                </div>
                <span className="mt-2 text-xs text-muted-foreground">
                  Thank you for parking with ParkWise
                </span>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Find an active vehicle and confirm payment to generate a printable exit receipt.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
