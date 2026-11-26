import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import type {
  PricingRule,
  SlotRecord,
  SlotSize,
  SlotStatus,
  StaffRole,
  StaffUser,
  ZoneRecord,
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
import { Switch } from '@/src/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';

interface AdminSettingsPageProps {
  currentUser: StaffUser;
  onDataChanged: () => void;
}

export function AdminSettingsPage({ currentUser, onDataChanged }: AdminSettingsPageProps) {
  const [pricing, setPricing] = useState<PricingRule[]>([]);
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [slots, setSlots] = useState<SlotRecord[]>([]);
  const [users, setUsers] = useState<StaffUser[]>([]);

  // Forms
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneOrder, setNewZoneOrder] = useState('3');
  const [newZoneDesc, setNewZoneDesc] = useState('');

  const [newSlotNum, setNewSlotNum] = useState('');
  const [newSlotZone, setNewSlotZone] = useState('Ground');
  const [newSlotSize, setNewSlotSize] = useState<SlotSize>('Medium');

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('attendant');
  const [staffPassword, setStaffPassword] = useState('');

  const [savingPricing, setSavingPricing] = useState(false);

  async function loadAll() {
    try {
      const [pricingRes, slotsRes, usersRes] = await Promise.all([
        api.getPricing(),
        api.getSlots(),
        api.getUsers(),
      ]);
      setPricing(pricingRes.pricing);
      setZones(slotsRes.zones);
      setSlots(slotsRes.slots);
      setUsers(usersRes.users);
      if (slotsRes.zones.length > 0 && !slotsRes.zones.some((z) => z.name === newSlotZone)) {
        setNewSlotZone(slotsRes.zones[0].name);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load admin settings');
    }
  }

  useEffect(() => {
    if (currentUser.role === 'admin') {
      loadAll();
    }
  }, [currentUser.role]);

  if (currentUser.role !== 'admin') {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <Shield className="h-8 w-8 text-muted-foreground mx-auto" />
          <div className="text-base font-semibold">Administrator Access Required</div>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Pricing rules, slot configuration, and staff account management are restricted to Admin accounts.
          </p>
        </CardContent>
      </Card>
    );
  }

  async function handleSavePricing() {
    setSavingPricing(true);
    try {
      const res = await api.updatePricing(pricing);
      setPricing(res.pricing);
      toast.success('Pricing rules saved');
      onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save pricing');
    } finally {
      setSavingPricing(false);
    }
  }

  async function handleAddZone(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.createZone({
        name: newZoneName.trim(),
        displayOrder: Number(newZoneOrder) || 3,
        description: newZoneDesc.trim(),
      });
      setZones((prev) => [...prev, res.zone]);
      setNewZoneName('');
      setNewZoneDesc('');
      toast.success(`Added zone "${res.zone.name}"`);
      onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add zone');
    }
  }

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.createSlot({
        slotNumber: newSlotNum.trim(),
        zone: newSlotZone,
        size: newSlotSize,
      });
      setSlots((prev) => [...prev, res.slot]);
      setNewSlotNum('');
      toast.success(`Created slot ${res.slot.slotNumber}`);
      onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create slot');
    }
  }

  async function handleUpdateSlot(slotId: number, patch: { status?: SlotStatus; size?: SlotSize }) {
    try {
      const res = await api.updateSlot(slotId, patch);
      setSlots((prev) => prev.map((s) => (s.id === slotId ? res.slot : s)));
      toast.success(`Updated slot ${res.slot.slotNumber}`);
      onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update slot');
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.createUser({
        name: staffName.trim(),
        email: staffEmail.trim(),
        role: staffRole,
        password: staffPassword,
      });
      setUsers((prev) => [...prev, res.user]);
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      toast.success(`Created ${res.user.role} account for ${res.user.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create staff account');
    }
  }

  async function handleToggleUserActive(user: StaffUser) {
    try {
      const res = await api.updateUser(user.id, { active: !user.active });
      setUsers((prev) => prev.map((u) => (u.id === user.id ? res.user : u)));
      toast.success(`${res.user.name} ${res.user.active ? 'activated' : 'deactivated'}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update staff account');
    }
  }

  return (
    <Tabs defaultValue="pricing" className="space-y-4">
      <TabsList>
        <TabsTrigger value="pricing">Pricing Rules</TabsTrigger>
        <TabsTrigger value="slots">Zones &amp; Slots ({slots.length})</TabsTrigger>
        <TabsTrigger value="staff">Staff Accounts ({users.length})</TabsTrigger>
      </TabsList>

      {/* Pricing Tab */}
      <TabsContent value="pricing">
        <Card>
          <CardHeader>
            <CardTitle>Tariffs &amp; Overstay Penalties</CardTitle>
            <CardDescription>
              Configure hourly rates, daily maximum caps, and overstay penalties per vehicle type
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Vehicle Type</th>
                    <th className="py-2.5 pr-4 font-medium">Hourly Rate (Rs)</th>
                    <th className="py-2.5 pr-4 font-medium">Daily Cap (Rs)</th>
                    <th className="py-2.5 font-medium">Overstay Penalty (Rs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pricing.map((rule, idx) => (
                    <tr key={rule.vehicleType}>
                      <td className="py-3 pr-4 font-medium">{rule.vehicleType}</td>
                      <td className="py-3 pr-4">
                        <Input
                          type="number"
                          min={1}
                          value={rule.hourlyRate}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setPricing((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, hourlyRate: val } : r))
                            );
                          }}
                          className="w-32 font-mono tabular-nums h-9"
                        />
                      </td>
                      <td className="py-3 pr-4">
                        <Input
                          type="number"
                          min={1}
                          value={rule.dailyCap}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setPricing((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, dailyCap: val } : r))
                            );
                          }}
                          className="w-32 font-mono tabular-nums h-9"
                        />
                      </td>
                      <td className="py-3">
                        <Input
                          type="number"
                          min={0}
                          value={rule.overstayPenalty}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setPricing((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, overstayPenalty: val } : r
                              )
                            );
                          }}
                          className="w-32 font-mono tabular-nums h-9"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button onClick={handleSavePricing} disabled={savingPricing}>
              {savingPricing ? 'Saving...' : 'Save Pricing Configuration'}
            </Button>
          </CardContent>
        </Card>
      </TabsContent>

      {/* Zones & Slots Tab */}
      <TabsContent value="slots" className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Add Zone / Level</CardTitle>
              <CardDescription>Lower display order means closer to the main entrance</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddZone} className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1">
                    <Label>Zone Name</Label>
                    <Input
                      value={newZoneName}
                      onChange={(e) => setNewZoneName(e.target.value)}
                      placeholder="e.g., Level 3"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Order</Label>
                    <Input
                      type="number"
                      value={newZoneOrder}
                      onChange={(e) => setNewZoneOrder(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Description</Label>
                  <Input
                    value={newZoneDesc}
                    onChange={(e) => setNewZoneDesc(e.target.value)}
                    placeholder="Upper overflow deck"
                  />
                </div>
                <Button type="submit">Add Zone</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Add Parking Slot</CardTitle>
              <CardDescription>New slots start as Available and enter auto-assignment</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddSlot} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Slot Number</Label>
                    <Input
                      value={newSlotNum}
                      onChange={(e) => setNewSlotNum(e.target.value.toUpperCase())}
                      placeholder="G-M11"
                      className="font-mono uppercase"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Zone</Label>
                    <Select value={newSlotZone} onValueChange={setNewSlotZone}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {zones.map((z) => (
                          <SelectItem key={z.id} value={z.name}>
                            {z.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Size</Label>
                    <Select value={newSlotSize} onValueChange={(v) => setNewSlotSize(v as SlotSize)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Small">Small</SelectItem>
                        <SelectItem value="Medium">Medium</SelectItem>
                        <SelectItem value="Large">Large</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button type="submit">Create Slot</Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Manage Existing Slots</CardTitle>
            <CardDescription>
              Edit slot size or toggle between Available, Reserved, and Maintenance
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="max-h-96 overflow-y-auto overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Slot</th>
                    <th className="py-2 pr-4 font-medium">Zone</th>
                    <th className="py-2 pr-4 font-medium">Size</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {slots.map((slot) => (
                    <tr key={slot.id}>
                      <td className="py-2 pr-4 font-mono font-semibold">{slot.slotNumber}</td>
                      <td className="py-2 pr-4 text-xs text-muted-foreground">{slot.zone}</td>
                      <td className="py-2 pr-4">
                        <Select
                          value={slot.size}
                          disabled={slot.status === 'Occupied'}
                          onValueChange={(v) => handleUpdateSlot(slot.id, { size: v as SlotSize })}
                        >
                          <SelectTrigger className="w-28 h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Small">Small</SelectItem>
                            <SelectItem value="Medium">Medium</SelectItem>
                            <SelectItem value="Large">Large</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2">
                        {slot.status === 'Occupied' ? (
                          <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                            Occupied (active session)
                          </span>
                        ) : (
                          <Select
                            value={slot.status}
                            onValueChange={(v) =>
                              handleUpdateSlot(slot.id, { status: v as SlotStatus })
                            }
                          >
                            <SelectTrigger className="w-36 h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Available">Available</SelectItem>
                              <SelectItem value="Reserved">Reserved</SelectItem>
                              <SelectItem value="Maintenance">Maintenance</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      {/* Staff Accounts Tab */}
      <TabsContent value="staff" className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Create Staff Account</CardTitle>
            <CardDescription>
              Provision new Admin or Gate Attendant credentials
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div className="space-y-1">
                <Label>Full Name</Label>
                <Input
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Rohan Verma"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Email</Label>
                <Input
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="rohan@parkwise.local"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Role</Label>
                <Select value={staffRole} onValueChange={(v) => setStaffRole(v as StaffRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="attendant">Attendant</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Password</Label>
                <Input
                  type="password"
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  minLength={6}
                  placeholder="Min 6 chars"
                  required
                />
              </div>
              <Button type="submit">Add Staff</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Staff Roster</CardTitle>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Name</th>
                  <th className="py-2 pr-4 font-medium">Email</th>
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 text-right font-medium">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4 font-medium">{u.name}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">{u.email}</td>
                    <td className="py-3 pr-4 text-xs capitalize">{u.role}</td>
                    <td className="py-3 text-right">
                      <Switch
                        checked={u.active}
                        disabled={u.id === currentUser.id}
                        onCheckedChange={() => handleToggleUserActive(u)}
                        aria-label={`Toggle ${u.name} active status`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
