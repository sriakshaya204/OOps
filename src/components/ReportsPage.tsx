import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import { formatCurrency, formatDateTime, formatDurationMinutes } from '@/src/lib/format';
import type { ReportsResponse } from '@/src/types/parking';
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
import { Skeleton } from '@/src/components/ui/skeleton';

export function ReportsPage() {
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(weekAgo);
  const [toDate, setToDate] = useState(today);
  const [vehicleType, setVehicleType] = useState('All');
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadReports() {
    setLoading(true);
    try {
      const res = await api.getReports({ from: fromDate, to: toDate, vehicleType });
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReports();
  }, [fromDate, toDate, vehicleType]);

  function handleExportCsv() {
    if (!data || data.sessions.length === 0) {
      toast.error('No completed sessions to export');
      return;
    }

    const headers = [
      'Ticket ID',
      'Plate',
      'Vehicle Type',
      'Slot',
      'Zone',
      'Pass Type',
      'Entry Time',
      'Exit Time',
      'Overstay Fee',
      'Total Fee',
    ];

    const rows = data.sessions.map((s) => [
      s.ticketId,
      s.plate,
      s.vehicleType,
      s.slotNumber,
      s.zone,
      s.passType,
      s.entryTime,
      s.exitTime ?? '',
      String(s.overstayFee),
      String(s.fee ?? 0),
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkwise-report-${fromDate}-to-${toDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${data.sessions.length} sessions to CSV`);
  }

  const maxPeakEntries = Math.max(1, ...(data?.peakHours.map((h) => h.entries) ?? [1]));

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="report-from" className="text-xs">
                From Date
              </Label>
              <Input
                id="report-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-40 h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-to" className="text-xs">
                To Date
              </Label>
              <Input
                id="report-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-40 h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Vehicle Type</Label>
              <Select value={vehicleType} onValueChange={setVehicleType}>
                <SelectTrigger className="w-40 h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Types</SelectItem>
                  <SelectItem value="Two-Wheeler">Two-Wheeler</SelectItem>
                  <SelectItem value="Car">Car</SelectItem>
                  <SelectItem value="Heavy Vehicle">Heavy Vehicle</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button variant="outline" onClick={handleExportCsv} disabled={loading || !data?.sessions.length}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      {loading || !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-5">
              <div className="text-xs text-muted-foreground">Period Revenue</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
                {formatCurrency(data.summary.totalRevenue)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-xs text-muted-foreground">Completed Sessions</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
                {data.summary.completedCount}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-xs text-muted-foreground">Average Stay</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
                {formatDurationMinutes(data.summary.averageMinutes)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-5">
              <div className="text-xs text-muted-foreground">Overstay Penalties</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
                {formatCurrency(data.summary.totalOverstayFees)}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Peak Hours Chart */}
      {data && (
        <Card>
          <CardHeader>
            <CardTitle>Peak Entry Hours</CardTitle>
            <CardDescription>
              Hourly distribution of vehicle check-ins across the facility
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-44 flex items-end gap-1.5 pt-4">
              {data.peakHours.map((bucket) => {
                const heightPct = Math.round((bucket.entries / maxPeakEntries) * 100);
                return (
                  <div
                    key={bucket.hour}
                    className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
                    title={`${bucket.label}: ${bucket.entries} entries`}
                  >
                    <span className="text-[10px] font-mono tabular-nums text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                      {bucket.entries}
                    </span>
                    <div
                      className="w-full rounded-t-sm bg-primary/85 hover:bg-primary transition-colors min-h-[3px]"
                      style={{ height: `${Math.max(4, heightPct)}%` }}
                    />
                    <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
                      {bucket.hour % 3 === 0 ? String(bucket.hour).padStart(2, '0') : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Past Sessions Table */}
      <Card>
        <CardHeader>
          <CardTitle>Completed Sessions History</CardTitle>
          <CardDescription>
            Itemized check-out ledger for the selected date range
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!data || data.sessions.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No completed sessions found in this date range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Ticket</th>
                    <th className="py-2.5 pr-4 font-medium">Plate</th>
                    <th className="py-2.5 pr-4 font-medium">Vehicle / Slot</th>
                    <th className="py-2.5 pr-4 font-medium">Entry</th>
                    <th className="py-2.5 pr-4 font-medium">Exit</th>
                    <th className="py-2.5 pr-4 text-right font-medium">Overstay</th>
                    <th className="py-2.5 text-right font-medium">Total Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.sessions.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/40">
                      <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">
                        {s.ticketId}
                      </td>
                      <td className="py-2.5 pr-4 font-mono font-semibold">{s.plate}</td>
                      <td className="py-2.5 pr-4 text-xs">
                        {s.vehicleType} · {s.slotNumber} ({s.zone})
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(s.entryTime)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-muted-foreground">
                        {s.exitTime ? formatDateTime(s.exitTime) : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums">
                        {s.overstayFee > 0 ? (
                          <span className="text-red-600 dark:text-red-400">
                            {formatCurrency(s.overstayFee)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(s.fee ?? 0)}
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
