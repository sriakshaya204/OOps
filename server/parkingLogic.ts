import { db } from './db.ts';
import type {
  FeeBreakdown,
  PassType,
  PricingRule,
  SlotRecord,
  SlotRecommendation,
  SlotSize,
  VehicleType,
} from '../src/types/parking.ts';

export function normalizePlate(raw: string): { formatted: string; key: string } {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  const key = cleaned.replace(/[^A-Z0-9]/g, '');
  return { formatted: cleaned, key };
}

export function isValidPlate(raw: string): boolean {
  const { formatted, key } = normalizePlate(raw);
  if (key.length < 4 || key.length > 14) return false;
  if (!/^[A-Z0-9 -]+$/.test(formatted)) return false;
  const hasLetter = /[A-Z]/.test(key);
  const hasDigit = /[0-9]/.test(key);
  return hasLetter && hasDigit;
}

export function getAllowedSlotSizes(vehicleType: VehicleType): SlotSize[] {
  switch (vehicleType) {
    case 'Two-Wheeler':
      return ['Small', 'Medium'];
    case 'Car':
      return ['Medium', 'Large'];
    case 'Heavy Vehicle':
      return ['Large'];
  }
}

export function isSlotCompatible(vehicleType: VehicleType, size: SlotSize): boolean {
  return getAllowedSlotSizes(vehicleType).includes(size);
}

interface RawSlotRow {
  id: number;
  slot_number: string;
  zone: string;
  zone_order: number;
  distance_from_entrance: number;
  size: SlotSize;
  status: SlotRecord['status'];
}

export function mapSlotRow(row: RawSlotRow): SlotRecord {
  return {
    id: row.id,
    slotNumber: row.slot_number,
    zone: row.zone,
    zoneOrder: row.zone_order,
    distanceFromEntrance: row.distance_from_entrance,
    size: row.size,
    status: row.status,
  };
}

export function recommendBestSlot(
  vehicleType: VehicleType,
  expectedDurationHours: number | null,
  passType: PassType
): SlotRecommendation {
  const allowedSizes = getAllowedSlotSizes(vehicleType);
  const isLongStay =
    passType !== 'Hourly' || (expectedDurationHours !== null && expectedDurationHours > 4);
  const isShortStay =
    passType === 'Hourly' && expectedDurationHours !== null && expectedDurationHours < 2;

  const placeholders = allowedSizes.map(() => '?').join(',');
  const orderClause = isLongStay
    ? 'zone_order DESC, distance_from_entrance DESC'
    : 'zone_order ASC, distance_from_entrance ASC';

  const availableRows = db
    .prepare(
      `SELECT id, slot_number, zone, zone_order, distance_from_entrance, size, status
       FROM slots
       WHERE status = 'Available' AND size IN (${placeholders})
       ORDER BY ${orderClause}`
    )
    .all(...allowedSizes) as unknown as RawSlotRow[];

  const compatibleAvailableSlots = availableRows.map(mapSlotRow);

  if (compatibleAvailableSlots.length === 0) {
    // Estimate wait from active sessions occupying compatible slot sizes
    const activeRows = db
      .prepare(
        `SELECT s.entry_time, s.expected_duration_hours, s.pass_type
         FROM sessions s
         JOIN slots sl ON sl.id = s.slot_id
         WHERE s.status = 'Active' AND sl.size IN (${placeholders})`
      )
      .all(...allowedSizes) as Array<{
      entry_time: string;
      expected_duration_hours: number | null;
      pass_type: PassType;
    }>;

    const nowMs = Date.now();
    let earliestExitMs: number | null = null;

    for (const r of activeRows) {
      if (r.pass_type === 'Hourly' && r.expected_duration_hours !== null) {
        const expectedMs = new Date(r.entry_time).getTime() + r.expected_duration_hours * 3600_000;
        if (earliestExitMs === null || expectedMs < earliestExitMs) {
          earliestExitMs = expectedMs;
        }
      }
    }

    let estimatedWaitMinutes: number | null = null;
    let earliestExpectedExit: string | null = null;

    if (earliestExitMs !== null) {
      if (earliestExitMs <= nowMs) {
        estimatedWaitMinutes = 15;
        earliestExpectedExit = new Date(nowMs + 15 * 60_000).toISOString();
      } else {
        estimatedWaitMinutes = Math.max(5, Math.ceil((earliestExitMs - nowMs) / 60_000));
        earliestExpectedExit = new Date(earliestExitMs).toISOString();
      }
    }

    return {
      full: true,
      message: 'Lot full for this vehicle type',
      earliestExpectedExit,
      estimatedWaitMinutes,
      recommendedSlot: null,
      compatibleAvailableSlots: [],
    };
  }

  // Pick preferred size first (e.g., Small before Medium for Two-Wheeler; Medium before Large for Car)
  let recommendedSlot: SlotRecord | null = null;
  let usedOverflow = false;

  for (let i = 0; i < allowedSizes.length; i++) {
    const preferredSize = allowedSizes[i];
    const match = compatibleAvailableSlots.find((s) => s.size === preferredSize);
    if (match) {
      recommendedSlot = match;
      usedOverflow = i > 0;
      break;
    }
  }

  let reason = '';
  if (recommendedSlot) {
    if (usedOverflow) {
      reason = `Primary ${allowedSizes[0]} slots full · Upgraded to ${recommendedSlot.size} slot`;
    } else if (isShortStay) {
      reason = `Nearest entrance (${recommendedSlot.zone}) · Short stay (<2h)`;
    } else if (isLongStay) {
      reason = `Upper/far bay (${recommendedSlot.zone}) · Long stay / pass preserves entrance slots`;
    } else {
      reason = `Optimal ${recommendedSlot.size} slot (${recommendedSlot.zone})`;
    }
  }

  return {
    full: false,
    recommendedSlot,
    reason,
    compatibleAvailableSlots,
  };
}

export function getPricingMap(): Record<VehicleType, PricingRule> {
  const rows = db
    .prepare('SELECT vehicle_type, hourly_rate, daily_cap, overstay_penalty FROM pricing')
    .all() as Array<{
    vehicle_type: VehicleType;
    hourly_rate: number;
    daily_cap: number;
    overstay_penalty: number;
  }>;

  const map = {} as Record<VehicleType, PricingRule>;
  for (const r of rows) {
    map[r.vehicle_type] = {
      vehicleType: r.vehicle_type,
      hourlyRate: r.hourly_rate,
      dailyCap: r.daily_cap,
      overstayPenalty: r.overstay_penalty,
    };
  }
  return map;
}

export function calculateExitFee(params: {
  ticketId: string;
  plate: string;
  vehicleType: VehicleType;
  slotNumber: string;
  zone: string;
  passType: PassType;
  entryTime: string;
  expectedDurationHours: number | null;
  exitTimeIso?: string;
}): FeeBreakdown {
  const pricingMap = getPricingMap();
  const rule = pricingMap[params.vehicleType];
  const exitTimeIso = params.exitTimeIso || new Date().toISOString();

  const entryMs = new Date(params.entryTime).getTime();
  const exitMs = Math.max(entryMs, new Date(exitTimeIso).getTime());
  const actualMinutes = Math.max(1, Math.round((exitMs - entryMs) / 60_000));
  const actualHours = actualMinutes / 60;
  const billedHours = Math.max(1, Math.ceil(actualMinutes / 60));

  let baseFee = 0;
  let isOverstay = false;
  let overstayMinutes = 0;
  let overstayFee = 0;

  if (params.passType === 'Monthly Pass') {
    baseFee = 0;
  } else if (params.passType === 'Daily Pass') {
    const days = Math.max(1, Math.ceil(billedHours / 24));
    baseFee = days * rule.dailyCap;
    if (actualHours > 24) {
      isOverstay = true;
      overstayMinutes = Math.round((actualHours - 24) * 60);
      overstayFee = rule.overstayPenalty;
    }
  } else {
    const fullDays = Math.floor(billedHours / 24);
    const remHours = billedHours % 24;
    baseFee = fullDays * rule.dailyCap + Math.min(remHours * rule.hourlyRate, rule.dailyCap);

    if (
      params.expectedDurationHours !== null &&
      actualHours > params.expectedDurationHours
    ) {
      isOverstay = true;
      overstayMinutes = Math.max(1, Math.round((actualHours - params.expectedDurationHours) * 60));
      overstayFee = rule.overstayPenalty;
    }
  }

  return {
    ticketId: params.ticketId,
    plate: params.plate,
    vehicleType: params.vehicleType,
    slotNumber: params.slotNumber,
    zone: params.zone,
    passType: params.passType,
    entryTime: params.entryTime,
    exitTime: exitTimeIso,
    expectedDurationHours: params.expectedDurationHours,
    actualMinutes,
    billedHours,
    hourlyRate: rule.hourlyRate,
    dailyCap: rule.dailyCap,
    baseFee,
    isOverstay,
    overstayMinutes,
    overstayFee,
    totalFee: baseFee + overstayFee,
  };
}
