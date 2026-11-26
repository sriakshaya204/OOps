import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase } from './server/db.ts';
import {
  hashPassword,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyEnvAdminPasscode,
  verifyPassword,
  type AuthRequest,
} from './server/auth.ts';
import {
  calculateExitFee,
  getPricingMap,
  isSlotCompatible,
  isValidPlate,
  mapSlotRow,
  normalizePlate,
  recommendBestSlot,
} from './server/parkingLogic.ts';
import type {
  DashboardSummary,
  ParkingSession,
  PassType,
  SlotSize,
  SlotStatus,
  StaffRole,
  VehicleType,
} from './src/types/parking.ts';

dotenv.config();
initDatabase();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3000;

app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// ---------------- AUTH ROUTES ----------------

app.get('/api/auth/status', (_req, res) => {
  const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  res.json({
    needsSetup: countRow.count === 0 && !hasEnvPasscode,
    hasEnvAdminPasscode: hasEnvPasscode,
    userCount: countRow.count,
  });
});

app.post('/api/auth/setup', (req, res) => {
  const { name, email, password, createSampleAttendant } = req.body ?? {};
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof password !== 'string' ||
    password.length < 6
  ) {
    res.status(400).json({ error: 'Valid name, email, and password (min 6 chars) are required' });
    return;
  }

  if (process.env.ADMIN_PASSCODE?.trim()) {
    res.status(409).json({ error: 'Admin passcode is managed by environment configuration' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const countRow = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    if (countRow.count > 0) {
      db.exec('ROLLBACK');
      res.status(409).json({ error: 'Initial admin account has already been claimed' });
      return;
    }

    const now = new Date().toISOString();
    const cleanEmail = email.trim().toLowerCase();
    const adminHash = hashPassword(password);
    const result = db
      .prepare(
        'INSERT INTO users (name, email, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
      )
      .run(name.trim(), cleanEmail, 'admin', adminHash, now);

    const adminId = Number(result.lastInsertRowid);

    if (createSampleAttendant === true) {
      const attendantEmail = cleanEmail.startsWith('admin')
        ? cleanEmail.replace('admin', 'attendant')
        : `attendant+${cleanEmail}`;
      if (attendantEmail !== cleanEmail) {
        db.prepare(
          'INSERT INTO users (name, email, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
        ).run('Gate Attendant', attendantEmail, 'attendant', hashPassword(password), now);
      }
    }

    db.exec('COMMIT');

    const user = {
      id: adminId,
      name: name.trim(),
      email: cleanEmail,
      role: 'admin' as StaffRole,
      active: true,
      createdAt: now,
    };
    const token = signSessionToken(user);
    res.status(201).json({ token, user });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Setup failed:', err);
    res.status(500).json({ error: 'Failed to create initial admin account' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof password !== 'string' || password.length === 0) {
    res.status(400).json({ error: 'Password is required' });
    return;
  }

  // Check ADMIN_PASSCODE override first
  if (verifyEnvAdminPasscode(password)) {
    const adminEmail =
      typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : 'admin@parkwise.local';
    const user = {
      id: 0,
      name: 'Facility Admin',
      email: adminEmail,
      role: 'admin' as StaffRole,
      active: true,
      createdAt: new Date().toISOString(),
    };
    const token = signSessionToken(user);
    res.json({ token, user });
    return;
  }

  if (typeof email !== 'string' || !email.trim()) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }

  const row = db
    .prepare('SELECT id, name, email, role, password_hash, active, created_at FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as
    | {
        id: number;
        name: string;
        email: string;
        role: StaffRole;
        password_hash: string;
        active: number;
        created_at: string;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  if (row.active !== 1) {
    res.status(403).json({ error: 'This staff account has been deactivated by an administrator' });
    return;
  }

  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: true,
    createdAt: row.created_at,
  };
  const token = signSessionToken(user);
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.staffUser });
});

// ---------------- HELPER MAPPERS ----------------

interface RawSessionJoinRow {
  id: number;
  ticket_id: string;
  plate: string;
  plate_key: string;
  vehicle_type: VehicleType;
  driver_phone: string | null;
  slot_id: number;
  slot_number: string;
  zone: string;
  slot_size: SlotSize;
  entry_time: string;
  expected_duration_hours: number | null;
  pass_type: PassType;
  exit_time: string | null;
  fee: number | null;
  overstay_fee: number;
  status: 'Active' | 'Completed';
}

function mapSessionRow(row: RawSessionJoinRow, nowMs = Date.now()): ParkingSession {
  let isOverstay = false;
  let remainingMinutes: number | null = null;

  if (row.status === 'Active' && row.expected_duration_hours !== null) {
    const expectedExitMs =
      new Date(row.entry_time).getTime() + row.expected_duration_hours * 3600_000;
    const diffMin = Math.round((expectedExitMs - nowMs) / 60_000);
    remainingMinutes = diffMin;
    isOverstay = diffMin < 0;
  } else if (row.status === 'Completed') {
    isOverstay = row.overstay_fee > 0;
  }

  return {
    id: row.id,
    ticketId: row.ticket_id,
    plate: row.plate,
    plateKey: row.plate_key,
    vehicleType: row.vehicle_type,
    driverPhone: row.driver_phone,
    slotId: row.slot_id,
    slotNumber: row.slot_number,
    zone: row.zone,
    slotSize: row.slot_size,
    entryTime: row.entry_time,
    expectedDurationHours: row.expected_duration_hours,
    passType: row.pass_type,
    exitTime: row.exit_time,
    fee: row.fee,
    overstayFee: row.overstay_fee,
    status: row.status,
    isOverstay,
    remainingMinutes,
  };
}

// ---------------- DASHBOARD ----------------

app.get('/api/dashboard', requireAuth, (_req: AuthRequest, res) => {
  const nowMs = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartIso = todayStart.toISOString();

  const slots = db
    .prepare(
      'SELECT id, slot_number, zone, zone_order, distance_from_entrance, size, status FROM slots ORDER BY zone_order ASC, distance_from_entrance ASC'
    )
    .all() as Array<{
    id: number;
    slot_number: string;
    zone: string;
    zone_order: number;
    distance_from_entrance: number;
    size: SlotSize;
    status: SlotStatus;
  }>;

  const activeRows = db
    .prepare(
      `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
       FROM sessions s
       JOIN slots sl ON sl.id = s.slot_id
       WHERE s.status = 'Active'
       ORDER BY s.entry_time DESC`
    )
    .all() as unknown as RawSessionJoinRow[];

  const activeSessions = activeRows.map((r) => mapSessionRow(r, nowMs));

  const todayRevenueRow = db
    .prepare(
      `SELECT COALESCE(SUM(fee), 0) as total, COUNT(*) as cnt
       FROM sessions
       WHERE status = 'Completed' AND exit_time >= ?`
    )
    .get(todayStartIso) as { total: number; cnt: number };

  const sizes: SlotSize[] = ['Small', 'Medium', 'Large'];
  const bySize = sizes.map((size) => {
    const subset = slots.filter((s) => s.size === size);
    return {
      size,
      total: subset.length,
      available: subset.filter((s) => s.status === 'Available').length,
      occupied: subset.filter((s) => s.status === 'Occupied').length,
      reserved: subset.filter((s) => s.status === 'Reserved').length,
      maintenance: subset.filter((s) => s.status === 'Maintenance').length,
    };
  });

  const zoneNames = Array.from(new Set(slots.map((s) => s.zone)));
  const byZone = zoneNames.map((zone) => {
    const subset = slots.filter((s) => s.zone === zone);
    return {
      zone,
      total: subset.length,
      available: subset.filter((s) => s.status === 'Available').length,
      occupied: subset.filter((s) => s.status === 'Occupied').length,
      reserved: subset.filter((s) => s.status === 'Reserved').length,
      maintenance: subset.filter((s) => s.status === 'Maintenance').length,
      smallAvailable: subset.filter((s) => s.size === 'Small' && s.status === 'Available').length,
      mediumAvailable: subset.filter((s) => s.size === 'Medium' && s.status === 'Available').length,
      largeAvailable: subset.filter((s) => s.size === 'Large' && s.status === 'Available').length,
    };
  });

  const vehicleTypes: VehicleType[] = ['Two-Wheeler', 'Car', 'Heavy Vehicle'];
  const sizeForVehicle: Record<VehicleType, SlotSize> = {
    'Two-Wheeler': 'Small',
    Car: 'Medium',
    'Heavy Vehicle': 'Large',
  };

  const byVehicleType = vehicleTypes.map((vt) => {
    const primarySize = sizeForVehicle[vt];
    const sizeStats = bySize.find((b) => b.size === primarySize)!;
    return {
      vehicleType: vt,
      activeCount: activeSessions.filter((s) => s.vehicleType === vt).length,
      capacity: sizeStats.total,
      availableForPrimary: sizeStats.available,
    };
  });

  const expiringAndOverstay = activeSessions
    .filter(
      (s) =>
        s.isOverstay ||
        (s.remainingMinutes !== null && s.remainingMinutes !== undefined && s.remainingMinutes <= 45)
    )
    .sort((a, b) => (a.remainingMinutes ?? 9999) - (b.remainingMinutes ?? 9999));

  const summary: DashboardSummary = {
    totalSlots: slots.length,
    availableSlots: slots.filter((s) => s.status === 'Available').length,
    occupiedSlots: slots.filter((s) => s.status === 'Occupied').length,
    reservedSlots: slots.filter((s) => s.status === 'Reserved').length,
    maintenanceSlots: slots.filter((s) => s.status === 'Maintenance').length,
    todayRevenue: todayRevenueRow.total,
    todayCompletedCount: todayRevenueRow.cnt,
    activeVehiclesCount: activeSessions.length,
    overstayCount: activeSessions.filter((s) => s.isOverstay).length,
    expiringSoonCount: activeSessions.filter(
      (s) =>
        !s.isOverstay &&
        s.remainingMinutes !== null &&
        s.remainingMinutes !== undefined &&
        s.remainingMinutes <= 45
    ).length,
    byVehicleType,
    bySize,
    byZone,
    expiringAndOverstay,
  };

  res.json(summary);
});

// ---------------- SLOTS & ZONES ----------------

app.get('/api/slots', requireAuth, (_req: AuthRequest, res) => {
  const zones = db
    .prepare('SELECT id, name, display_order as displayOrder, description FROM zones ORDER BY display_order ASC')
    .all();

  const slots = db
    .prepare(
      'SELECT id, slot_number, zone, zone_order, distance_from_entrance, size, status FROM slots ORDER BY zone_order ASC, distance_from_entrance ASC'
    )
    .all() as unknown as Parameters<typeof mapSlotRow>[0][];

  const activeRows = db
    .prepare(
      `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
       FROM sessions s
       JOIN slots sl ON sl.id = s.slot_id
       WHERE s.status = 'Active'`
    )
    .all() as unknown as RawSessionJoinRow[];

  const activeBySlotId: Record<number, ParkingSession> = {};
  const nowMs = Date.now();
  for (const row of activeRows) {
    activeBySlotId[row.slot_id] = mapSessionRow(row, nowMs);
  }

  res.json({
    zones,
    slots: slots.map(mapSlotRow),
    activeBySlotId,
  });
});

app.post('/api/slots/recommend', requireAuth, (req: AuthRequest, res) => {
  const { vehicleType, expectedDurationHours, passType } = req.body ?? {};
  const validTypes: VehicleType[] = ['Two-Wheeler', 'Car', 'Heavy Vehicle'];
  const validPasses: PassType[] = ['Hourly', 'Daily Pass', 'Monthly Pass'];

  if (!validTypes.includes(vehicleType)) {
    res.status(400).json({ error: 'Invalid vehicle type' });
    return;
  }

  const resolvedPass: PassType = validPasses.includes(passType) ? passType : 'Hourly';
  const duration =
    resolvedPass === 'Hourly'
      ? Math.max(0.5, Number(expectedDurationHours) || 2)
      : resolvedPass === 'Daily Pass'
      ? 24
      : null;

  const rec = recommendBestSlot(vehicleType, duration, resolvedPass);
  res.json(rec);
});

// ---------------- PRICING ----------------

app.get('/api/pricing', requireAuth, (_req: AuthRequest, res) => {
  res.json({ pricing: Object.values(getPricingMap()) });
});

// ---------------- ENTRY & EXIT ----------------

app.post('/api/sessions/entry', requireAuth, (req: AuthRequest, res) => {
  const { plate, vehicleType, driverPhone, expectedDurationHours, passType, manualSlotId } =
    req.body ?? {};

  if (typeof plate !== 'string' || !isValidPlate(plate)) {
    res.status(400).json({
      error: 'Invalid vehicle plate format. Use 4–14 alphanumeric characters (e.g., KA-01-AB-1234).',
    });
    return;
  }

  const validTypes: VehicleType[] = ['Two-Wheeler', 'Car', 'Heavy Vehicle'];
  if (!validTypes.includes(vehicleType)) {
    res.status(400).json({ error: 'Invalid vehicle type' });
    return;
  }

  const validPasses: PassType[] = ['Hourly', 'Daily Pass', 'Monthly Pass'];
  const resolvedPass: PassType = validPasses.includes(passType) ? passType : 'Hourly';
  const duration =
    resolvedPass === 'Hourly'
      ? Math.max(0.5, Math.min(240, Number(expectedDurationHours) || 2))
      : resolvedPass === 'Daily Pass'
      ? 24
      : null;

  const { formatted: cleanPlate, key: plateKey } = normalizePlate(plate);
  const cleanPhone =
    typeof driverPhone === 'string' && driverPhone.trim() ? driverPhone.trim().slice(0, 24) : null;

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Prevent duplicate entry of an already parked plate
    const existingActive = db
      .prepare("SELECT ticket_id, slot_id FROM sessions WHERE plate_key = ? AND status = 'Active'")
      .get(plateKey) as { ticket_id: string; slot_id: number } | undefined;

    if (existingActive) {
      db.exec('ROLLBACK');
      res.status(409).json({
        error: `Vehicle ${cleanPlate} is already parked (Ticket ${existingActive.ticket_id}).`,
      });
      return;
    }

    // 2. Determine target slot inside the transaction lock
    let targetSlotId: number | null = null;
    if (manualSlotId !== undefined && manualSlotId !== null && manualSlotId !== '') {
      const slotRow = db
        .prepare('SELECT id, slot_number, zone, size, status FROM slots WHERE id = ?')
        .get(Number(manualSlotId)) as
        | { id: number; slot_number: string; zone: string; size: SlotSize; status: SlotStatus }
        | undefined;

      if (!slotRow) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Selected slot does not exist.' });
        return;
      }
      if (!isSlotCompatible(vehicleType, slotRow.size)) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: `Slot ${slotRow.slot_number} (${slotRow.size}) is too small for a ${vehicleType}.`,
        });
        return;
      }
      if (slotRow.status !== 'Available') {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: `Slot ${slotRow.slot_number} is currently ${slotRow.status}. Please pick another slot.`,
        });
        return;
      }
      targetSlotId = slotRow.id;
    } else {
      const rec = recommendBestSlot(vehicleType, duration, resolvedPass);
      if (rec.full || !rec.recommendedSlot) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: rec.message || 'Lot full for this vehicle type',
          full: true,
          earliestExpectedExit: rec.earliestExpectedExit,
          estimatedWaitMinutes: rec.estimatedWaitMinutes,
        });
        return;
      }
      targetSlotId = rec.recommendedSlot.id;
    }

    // 3. Atomic compare-and-set on slot status to guarantee zero double-booking
    const lockRes = db
      .prepare("UPDATE slots SET status = 'Occupied' WHERE id = ? AND status = 'Available'")
      .run(targetSlotId);

    if (lockRes.changes !== 1) {
      db.exec('ROLLBACK');
      res.status(409).json({
        error: 'Slot was just claimed by another attendant. Please retry assignment.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const dateTag = nowIso.slice(0, 10).replace(/-/g, '');
    const seqRow = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 as nextId FROM sessions').get() as {
      nextId: number;
    };
    const ticketId = `PW-${dateTag}-${String(seqRow.nextId).padStart(4, '0')}`;

    const insertRes = db
      .prepare(
        `INSERT INTO sessions (
          ticket_id, plate, plate_key, vehicle_type, driver_phone,
          slot_id, entry_time, expected_duration_hours, pass_type, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`
      )
      .run(
        ticketId,
        cleanPlate,
        plateKey,
        vehicleType,
        cleanPhone,
        targetSlotId,
        nowIso,
        duration,
        resolvedPass,
        req.staffUser?.id && req.staffUser.id > 0 ? req.staffUser.id : null
      );

    db.exec('COMMIT');

    const created = db
      .prepare(
        `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
         FROM sessions s
         JOIN slots sl ON sl.id = s.slot_id
         WHERE s.id = ?`
      )
      .get(Number(insertRes.lastInsertRowid)) as unknown as RawSessionJoinRow;

    res.status(201).json({ session: mapSessionRow(created) });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Entry check-in error:', err);
    res.status(500).json({ error: 'Failed to check in vehicle' });
  }
});

app.get('/api/sessions/lookup', requireAuth, (req: AuthRequest, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.json({ matches: [] });
    return;
  }

  const normalizedQ = q.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const rows = db
    .prepare(
      `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
       FROM sessions s
       JOIN slots sl ON sl.id = s.slot_id
       WHERE s.status = 'Active'
         AND (UPPER(s.ticket_id) LIKE ? OR s.plate_key LIKE ? OR UPPER(s.plate) LIKE ?)
       ORDER BY s.entry_time DESC
       LIMIT 10`
    )
    .all(`%${q.toUpperCase()}%`, `%${normalizedQ}%`, `%${q.toUpperCase()}%`) as unknown as RawSessionJoinRow[];

  const matches = rows.map((row) => {
    const session = mapSessionRow(row);
    const feePreview = calculateExitFee({
      ticketId: session.ticketId,
      plate: session.plate,
      vehicleType: session.vehicleType,
      slotNumber: session.slotNumber,
      zone: session.zone,
      passType: session.passType,
      entryTime: session.entryTime,
      expectedDurationHours: session.expectedDurationHours,
    });
    return { session, feePreview };
  });

  res.json({ matches });
});

app.post('/api/sessions/:id/exit', requireAuth, (req: AuthRequest, res) => {
  const sessionId = Number(req.params.id);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    res.status(400).json({ error: 'Invalid session ID' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare(
        `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
         FROM sessions s
         JOIN slots sl ON sl.id = s.slot_id
         WHERE s.id = ?`
      )
      .get(sessionId) as unknown as RawSessionJoinRow | undefined;

    if (!row) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Parking session not found' });
      return;
    }

    if (row.status !== 'Active') {
      db.exec('ROLLBACK');
      res.status(409).json({ error: `Ticket ${row.ticket_id} has already been checked out` });
      return;
    }

    const breakdown = calculateExitFee({
      ticketId: row.ticket_id,
      plate: row.plate,
      vehicleType: row.vehicle_type,
      slotNumber: row.slot_number,
      zone: row.zone,
      passType: row.pass_type,
      entryTime: row.entry_time,
      expectedDurationHours: row.expected_duration_hours,
    });

    db.prepare(
      `UPDATE sessions
       SET exit_time = ?, fee = ?, overstay_fee = ?, status = 'Completed'
       WHERE id = ? AND status = 'Active'`
    ).run(breakdown.exitTime, breakdown.totalFee, breakdown.overstayFee, sessionId);

    db.prepare("UPDATE slots SET status = 'Available' WHERE id = ?").run(row.slot_id);

    db.exec('COMMIT');

    const updated = db
      .prepare(
        `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
         FROM sessions s
         JOIN slots sl ON sl.id = s.slot_id
         WHERE s.id = ?`
      )
      .get(sessionId) as unknown as RawSessionJoinRow;

    res.json({
      session: mapSessionRow(updated),
      receipt: breakdown,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Exit checkout error:', err);
    res.status(500).json({ error: 'Failed to process vehicle exit' });
  }
});

// ---------------- ACTIVE VEHICLES & REPORTS ----------------

app.get('/api/sessions/active', requireAuth, (req: AuthRequest, res) => {
  const { search, vehicleType, zone, overstayOnly } = req.query;
  const rows = db
    .prepare(
      `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
       FROM sessions s
       JOIN slots sl ON sl.id = s.slot_id
       WHERE s.status = 'Active'
       ORDER BY s.entry_time DESC`
    )
    .all() as unknown as RawSessionJoinRow[];

  const nowMs = Date.now();
  let sessions = rows.map((r) => mapSessionRow(r, nowMs));

  if (typeof search === 'string' && search.trim()) {
    const term = search.trim().toUpperCase();
    const termKey = term.replace(/[^A-Z0-9]/g, '');
    sessions = sessions.filter(
      (s) =>
        s.plate.toUpperCase().includes(term) ||
        s.plateKey.includes(termKey) ||
        s.ticketId.toUpperCase().includes(term) ||
        s.slotNumber.toUpperCase().includes(term)
    );
  }

  if (typeof vehicleType === 'string' && vehicleType !== 'All') {
    sessions = sessions.filter((s) => s.vehicleType === vehicleType);
  }

  if (typeof zone === 'string' && zone !== 'All') {
    sessions = sessions.filter((s) => s.zone === zone);
  }

  if (overstayOnly === 'true') {
    sessions = sessions.filter((s) => s.isOverstay);
  }

  res.json({ sessions });
});

app.get('/api/reports', requireAuth, (req: AuthRequest, res) => {
  const { from, to, vehicleType } = req.query;

  const conditions: string[] = ["s.status = 'Completed'"];
  const params: (string | number)[] = [];

  if (typeof from === 'string' && from.trim()) {
    conditions.push('s.exit_time >= ?');
    params.push(new Date(`${from}T00:00:00.000Z`).toISOString());
  }
  if (typeof to === 'string' && to.trim()) {
    conditions.push('s.exit_time <= ?');
    params.push(new Date(`${to}T23:59:59.999Z`).toISOString());
  }
  if (typeof vehicleType === 'string' && vehicleType !== 'All') {
    conditions.push('s.vehicle_type = ?');
    params.push(vehicleType);
  }

  const rows = db
    .prepare(
      `SELECT s.*, sl.slot_number, sl.zone, sl.size as slot_size
       FROM sessions s
       JOIN slots sl ON sl.id = s.slot_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.exit_time DESC`
    )
    .all(...params) as unknown as RawSessionJoinRow[];

  const sessions = rows.map((r) => mapSessionRow(r));

  let totalRevenue = 0;
  let totalOverstayFees = 0;
  let totalMinutes = 0;
  const byVehicleType: Record<VehicleType, { count: number; revenue: number }> = {
    'Two-Wheeler': { count: 0, revenue: 0 },
    Car: { count: 0, revenue: 0 },
    'Heavy Vehicle': { count: 0, revenue: 0 },
  };

  for (const s of sessions) {
    const fee = s.fee ?? 0;
    totalRevenue += fee;
    totalOverstayFees += s.overstayFee;
    if (s.exitTime) {
      totalMinutes += Math.max(
        1,
        Math.round((new Date(s.exitTime).getTime() - new Date(s.entryTime).getTime()) / 60_000)
      );
    }
    byVehicleType[s.vehicleType].count += 1;
    byVehicleType[s.vehicleType].revenue += fee;
  }

  // Peak hours across all sessions (both active + completed matching filter)
  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    entries: 0,
  }));

  const allMatchingEntries = db
    .prepare(
      `SELECT entry_time FROM sessions ${
        typeof vehicleType === 'string' && vehicleType !== 'All' ? 'WHERE vehicle_type = ?' : ''
      }`
    )
    .all(
      ...(typeof vehicleType === 'string' && vehicleType !== 'All' ? [vehicleType] : [])
    ) as Array<{ entry_time: string }>;

  for (const row of allMatchingEntries) {
    const h = new Date(row.entry_time).getHours();
    if (hourBuckets[h]) {
      hourBuckets[h].entries += 1;
    }
  }

  res.json({
    sessions,
    summary: {
      totalRevenue,
      totalOverstayFees,
      completedCount: sessions.length,
      averageMinutes: sessions.length > 0 ? Math.round(totalMinutes / sessions.length) : 0,
      byVehicleType,
    },
    peakHours: hourBuckets,
  });
});

// ---------------- ADMIN ROUTES ----------------

app.put('/api/admin/pricing', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { rules } = req.body ?? {};
  if (!Array.isArray(rules)) {
    res.status(400).json({ error: 'Invalid pricing rules payload' });
    return;
  }

  const validTypes: VehicleType[] = ['Two-Wheeler', 'Car', 'Heavy Vehicle'];
  db.exec('BEGIN IMMEDIATE');
  try {
    const stmt = db.prepare(
      'UPDATE pricing SET hourly_rate = ?, daily_cap = ?, overstay_penalty = ? WHERE vehicle_type = ?'
    );
    for (const rule of rules) {
      if (!validTypes.includes(rule.vehicleType)) continue;
      const hourlyRate = Math.max(1, Number(rule.hourlyRate));
      const dailyCap = Math.max(hourlyRate, Number(rule.dailyCap));
      const overstayPenalty = Math.max(0, Number(rule.overstayPenalty));
      stmt.run(hourlyRate, dailyCap, overstayPenalty, rule.vehicleType);
    }
    db.exec('COMMIT');
    res.json({ pricing: Object.values(getPricingMap()) });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Pricing update failed:', err);
    res.status(500).json({ error: 'Failed to update pricing rules' });
  }
});

app.post('/api/admin/zones', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { name, displayOrder, description } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Zone name is required' });
    return;
  }
  const order = Number.isFinite(Number(displayOrder)) ? Number(displayOrder) : 3;
  try {
    const result = db
      .prepare('INSERT INTO zones (name, display_order, description) VALUES (?, ?, ?)')
      .run(name.trim(), order, typeof description === 'string' ? description.trim() : '');
    res.status(201).json({
      zone: {
        id: Number(result.lastInsertRowid),
        name: name.trim(),
        displayOrder: order,
        description: typeof description === 'string' ? description.trim() : '',
      },
    });
  } catch {
    res.status(409).json({ error: `Zone "${name.trim()}" already exists` });
  }
});

app.post('/api/admin/slots', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { slotNumber, zone, size, distanceFromEntrance } = req.body ?? {};
  const validSizes: SlotSize[] = ['Small', 'Medium', 'Large'];

  if (typeof slotNumber !== 'string' || slotNumber.trim().length < 2) {
    res.status(400).json({ error: 'Slot number is required (e.g., L3-M01)' });
    return;
  }
  if (!validSizes.includes(size)) {
    res.status(400).json({ error: 'Invalid slot size' });
    return;
  }

  const zoneRow = db
    .prepare('SELECT name, display_order FROM zones WHERE name = ?')
    .get(zone) as { name: string; display_order: number } | undefined;

  if (!zoneRow) {
    res.status(404).json({ error: 'Selected zone does not exist' });
    return;
  }

  const maxDistRow = db
    .prepare('SELECT COALESCE(MAX(distance_from_entrance), 0) + 1 as nextDist FROM slots WHERE zone = ?')
    .get(zoneRow.name) as { nextDist: number };

  const dist =
    Number.isFinite(Number(distanceFromEntrance)) && Number(distanceFromEntrance) > 0
      ? Number(distanceFromEntrance)
      : maxDistRow.nextDist;

  try {
    const result = db
      .prepare(
        'INSERT INTO slots (slot_number, zone, zone_order, distance_from_entrance, size, status) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(slotNumber.trim().toUpperCase(), zoneRow.name, zoneRow.display_order, dist, size, 'Available');

    const created = db
      .prepare('SELECT * FROM slots WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as unknown as Parameters<typeof mapSlotRow>[0];

    res.status(201).json({ slot: mapSlotRow(created) });
  } catch {
    res.status(409).json({ error: `Slot number "${slotNumber.trim().toUpperCase()}" already exists` });
  }
});

app.patch('/api/admin/slots/:id', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const slotId = Number(req.params.id);
  const { status, size } = req.body ?? {};
  const validStatuses: SlotStatus[] = ['Available', 'Reserved', 'Maintenance'];
  const validSizes: SlotSize[] = ['Small', 'Medium', 'Large'];

  const current = db
    .prepare('SELECT * FROM slots WHERE id = ?')
    .get(slotId) as Parameters<typeof mapSlotRow>[0] | undefined;

  if (!current) {
    res.status(404).json({ error: 'Slot not found' });
    return;
  }

  if (current.status === 'Occupied') {
    res.status(409).json({
      error: 'Cannot edit or disable an Occupied slot until the vehicle checks out.',
    });
    return;
  }

  const nextStatus = validStatuses.includes(status) ? status : current.status;
  const nextSize = validSizes.includes(size) ? size : current.size;

  db.prepare('UPDATE slots SET status = ?, size = ? WHERE id = ?').run(nextStatus, nextSize, slotId);

  const updated = db
    .prepare('SELECT * FROM slots WHERE id = ?')
    .get(slotId) as unknown as Parameters<typeof mapSlotRow>[0];

  res.json({ slot: mapSlotRow(updated) });
});

app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT id, name, email, role, active, created_at FROM users ORDER BY id ASC')
    .all() as Array<{
    id: number;
    name: string;
    email: string;
    role: StaffRole;
    active: number;
    created_at: string;
  }>;

  res.json({
    users: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      active: r.active === 1,
      createdAt: r.created_at,
    })),
  });
});

app.post('/api/admin/users', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const { name, email, role, password } = req.body ?? {};
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    (role !== 'admin' && role !== 'attendant') ||
    typeof password !== 'string' ||
    password.length < 6
  ) {
    res.status(400).json({
      error: 'Valid name, email, role (admin/attendant), and password (min 6 chars) are required',
    });
    return;
  }

  const now = new Date().toISOString();
  const cleanEmail = email.trim().toLowerCase();
  try {
    const result = db
      .prepare(
        'INSERT INTO users (name, email, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
      )
      .run(name.trim(), cleanEmail, role, hashPassword(password), now);

    res.status(201).json({
      user: {
        id: Number(result.lastInsertRowid),
        name: name.trim(),
        email: cleanEmail,
        role,
        active: true,
        createdAt: now,
      },
    });
  } catch {
    res.status(409).json({ error: `Staff account with email ${cleanEmail} already exists` });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  const { active, role } = req.body ?? {};

  const existing = db.prepare('SELECT id, role, active FROM users WHERE id = ?').get(userId) as
    | { id: number; role: StaffRole; active: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Staff user not found' });
    return;
  }

  if (req.staffUser?.id === userId && active === false) {
    res.status(400).json({ error: 'You cannot deactivate your own active session account' });
    return;
  }

  const nextActive = typeof active === 'boolean' ? (active ? 1 : 0) : existing.active;
  const nextRole = role === 'admin' || role === 'attendant' ? role : existing.role;

  db.prepare('UPDATE users SET active = ?, role = ? WHERE id = ?').run(nextActive, nextRole, userId);
  const updated = db
    .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
    .get(userId) as {
    id: number;
    name: string;
    email: string;
    role: StaffRole;
    active: number;
    created_at: string;
  };

  res.json({
    user: {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      active: updated.active === 1,
      createdAt: updated.created_at,
    },
  });
});

// ---------------- SERVER STARTUP ----------------

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ParkWise server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
