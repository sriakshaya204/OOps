export type VehicleType = 'Two-Wheeler' | 'Car' | 'Heavy Vehicle';
export type SlotSize = 'Small' | 'Medium' | 'Large';
export type SlotStatus = 'Available' | 'Occupied' | 'Reserved' | 'Maintenance';
export type PassType = 'Hourly' | 'Daily Pass' | 'Monthly Pass';
export type StaffRole = 'admin' | 'attendant';

export interface StaffUser {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  active: boolean;
  createdAt: string;
}

export interface ZoneRecord {
  id: number;
  name: string;
  displayOrder: number;
  description: string;
}

export interface SlotRecord {
  id: number;
  slotNumber: string;
  zone: string;
  zoneOrder: number;
  distanceFromEntrance: number;
  size: SlotSize;
  status: SlotStatus;
}

export interface PricingRule {
  vehicleType: VehicleType;
  hourlyRate: number;
  dailyCap: number;
  overstayPenalty: number;
}

export interface ParkingSession {
  id: number;
  ticketId: string;
  plate: string;
  plateKey: string;
  vehicleType: VehicleType;
  driverPhone: string | null;
  slotId: number;
  slotNumber: string;
  zone: string;
  slotSize: SlotSize;
  entryTime: string;
  expectedDurationHours: number | null;
  passType: PassType;
  exitTime: string | null;
  fee: number | null;
  overstayFee: number;
  status: 'Active' | 'Completed';
  isOverstay?: boolean;
  remainingMinutes?: number | null;
}

export interface SlotRecommendation {
  full: boolean;
  message?: string;
  earliestExpectedExit?: string | null;
  estimatedWaitMinutes?: number | null;
  recommendedSlot?: SlotRecord | null;
  reason?: string;
  compatibleAvailableSlots: SlotRecord[];
}

export interface FeeBreakdown {
  ticketId: string;
  plate: string;
  vehicleType: VehicleType;
  slotNumber: string;
  zone: string;
  passType: PassType;
  entryTime: string;
  exitTime: string;
  expectedDurationHours: number | null;
  actualMinutes: number;
  billedHours: number;
  hourlyRate: number;
  dailyCap: number;
  baseFee: number;
  isOverstay: boolean;
  overstayMinutes: number;
  overstayFee: number;
  totalFee: number;
}

export interface DashboardSummary {
  totalSlots: number;
  availableSlots: number;
  occupiedSlots: number;
  reservedSlots: number;
  maintenanceSlots: number;
  todayRevenue: number;
  todayCompletedCount: number;
  activeVehiclesCount: number;
  overstayCount: number;
  expiringSoonCount: number;
  byVehicleType: Array<{
    vehicleType: VehicleType;
    activeCount: number;
    capacity: number;
    availableForPrimary: number;
  }>;
  bySize: Array<{
    size: SlotSize;
    total: number;
    available: number;
    occupied: number;
    reserved: number;
    maintenance: number;
  }>;
  byZone: Array<{
    zone: string;
    total: number;
    available: number;
    occupied: number;
    reserved: number;
    maintenance: number;
    smallAvailable: number;
    mediumAvailable: number;
    largeAvailable: number;
  }>;
  expiringAndOverstay: ParkingSession[];
}

export interface ReportsResponse {
  sessions: ParkingSession[];
  summary: {
    totalRevenue: number;
    totalOverstayFees: number;
    completedCount: number;
    averageMinutes: number;
    byVehicleType: Record<VehicleType, { count: number; revenue: number }>;
  };
  peakHours: Array<{
    hour: number;
    label: string;
    entries: number;
  }>;
}
