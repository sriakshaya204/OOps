import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'parkwise.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'attendant')),
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      display_order INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot_number TEXT NOT NULL UNIQUE,
      zone TEXT NOT NULL,
      zone_order INTEGER NOT NULL,
      distance_from_entrance INTEGER NOT NULL,
      size TEXT NOT NULL CHECK (size IN ('Small', 'Medium', 'Large')),
      status TEXT NOT NULL CHECK (status IN ('Available', 'Occupied', 'Reserved', 'Maintenance')) DEFAULT 'Available'
    );

    CREATE TABLE IF NOT EXISTS pricing (
      vehicle_type TEXT PRIMARY KEY CHECK (vehicle_type IN ('Two-Wheeler', 'Car', 'Heavy Vehicle')),
      hourly_rate REAL NOT NULL,
      daily_cap REAL NOT NULL,
      overstay_penalty REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id TEXT NOT NULL UNIQUE,
      plate TEXT NOT NULL,
      plate_key TEXT NOT NULL,
      vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('Two-Wheeler', 'Car', 'Heavy Vehicle')),
      driver_phone TEXT,
      slot_id INTEGER NOT NULL REFERENCES slots(id),
      entry_time TEXT NOT NULL,
      expected_duration_hours REAL,
      pass_type TEXT NOT NULL CHECK (pass_type IN ('Hourly', 'Daily Pass', 'Monthly Pass')),
      exit_time TEXT,
      fee REAL,
      overstay_fee REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('Active', 'Completed')) DEFAULT 'Active',
      created_by INTEGER REFERENCES users(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_plate_key
      ON sessions(plate_key)
      WHERE status = 'Active';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_active_slot_id
      ON sessions(slot_id)
      WHERE status = 'Active';
  `);

  seedInitialData();
}

function seedInitialData() {
  const slotCountRow = db.prepare('SELECT COUNT(*) as count FROM slots').get() as { count: number };
  if (slotCountRow.count > 0) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Seed Zones
    const insertZone = db.prepare(
      'INSERT INTO zones (name, display_order, description) VALUES (?, ?, ?)'
    );
    insertZone.run('Ground', 0, 'Main entrance bay · Quick turnover & heavy access');
    insertZone.run('Level 1', 1, 'Mid-deck covered parking · Standard stays');
    insertZone.run('Level 2', 2, 'Upper deck · Long stays & monthly passes');

    // 2. Seed Pricing
    const insertPricing = db.prepare(
      'INSERT INTO pricing (vehicle_type, hourly_rate, daily_cap, overstay_penalty) VALUES (?, ?, ?, ?)'
    );
    insertPricing.run('Two-Wheeler', 10, 80, 20);
    insertPricing.run('Car', 30, 240, 50);
    insertPricing.run('Heavy Vehicle', 60, 480, 100);

    // 3. Seed 100 Slots: 50 Small, 35 Medium, 15 Large across 3 zones
    const zoneLayout = [
      { name: 'Ground', prefix: 'G', order: 0, small: 18, medium: 10, large: 6 },
      { name: 'Level 1', prefix: 'L1', order: 1, small: 17, medium: 12, large: 5 },
      { name: 'Level 2', prefix: 'L2', order: 2, small: 15, medium: 13, large: 4 },
    ];

    const insertSlot = db.prepare(
      'INSERT INTO slots (slot_number, zone, zone_order, distance_from_entrance, size, status) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const slotIdMap = new Map<string, { id: number; size: string; zone: string }>();

    for (const z of zoneLayout) {
      let dist = 1;
      for (let i = 1; i <= z.small; i++) {
        const num = `${z.prefix}-S${String(i).padStart(2, '0')}`;
        const res = insertSlot.run(num, z.name, z.order, dist++, 'Small', 'Available');
        slotIdMap.set(num, { id: Number(res.lastInsertRowid), size: 'Small', zone: z.name });
      }
      for (let i = 1; i <= z.medium; i++) {
        const num = `${z.prefix}-M${String(i).padStart(2, '0')}`;
        const res = insertSlot.run(num, z.name, z.order, dist++, 'Medium', 'Available');
        slotIdMap.set(num, { id: Number(res.lastInsertRowid), size: 'Medium', zone: z.name });
      }
      for (let i = 1; i <= z.large; i++) {
        const num = `${z.prefix}-L${String(i).padStart(2, '0')}`;
        const res = insertSlot.run(num, z.name, z.order, dist++, 'Large', 'Available');
        slotIdMap.set(num, { id: Number(res.lastInsertRowid), size: 'Large', zone: z.name });
      }
    }

    // Mark 2 slots Reserved and 2 slots Maintenance
    const updateSlotStatus = db.prepare('UPDATE slots SET status = ? WHERE slot_number = ?');
    updateSlotStatus.run('Reserved', 'G-M09');
    updateSlotStatus.run('Reserved', 'L1-L05');
    updateSlotStatus.run('Maintenance', 'L1-S17');
    updateSlotStatus.run('Maintenance', 'L2-M13');

    // 4. Seed realistic Active & Completed sessions relative to now
    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

    const insertSession = db.prepare(`
      INSERT INTO sessions (
        ticket_id, plate, plate_key, vehicle_type, driver_phone,
        slot_id, entry_time, expected_duration_hours, pass_type,
        exit_time, fee, overstay_fee, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const activeSeeds: Array<{
      slot: string;
      plate: string;
      type: 'Two-Wheeler' | 'Car' | 'Heavy Vehicle';
      phone: string | null;
      entryHoursAgo: number;
      expectedHours: number | null;
      pass: 'Hourly' | 'Daily Pass' | 'Monthly Pass';
    }> = [
      // Overstays (entered earlier than expected duration)
      { slot: 'G-S01', plate: 'KA-01-MG-4412', type: 'Two-Wheeler', phone: '+91 98450 11223', entryHoursAgo: 3.4, expectedHours: 2, pass: 'Hourly' },
      { slot: 'G-M02', plate: 'KA-05-NB-8821', type: 'Car', phone: '+91 99001 44321', entryHoursAgo: 5.2, expectedHours: 4, pass: 'Hourly' },
      { slot: 'G-L01', plate: 'TN-09-TR-7011', type: 'Heavy Vehicle', phone: '+91 94440 77812', entryHoursAgo: 4.5, expectedHours: 3, pass: 'Hourly' },

      // Expiring soon (< 30 mins remaining)
      { slot: 'G-S03', plate: 'KA-03-HK-2190', type: 'Two-Wheeler', phone: '+91 97412 30019', entryHoursAgo: 1.75, expectedHours: 2, pass: 'Hourly' },
      { slot: 'G-M04', plate: 'KA-02-MJ-5504', type: 'Car', phone: '+91 98802 61904', entryHoursAgo: 2.7, expectedHours: 3, pass: 'Hourly' },
      { slot: 'L1-M01', plate: 'MH-12-PQ-9082', type: 'Car', phone: null, entryHoursAgo: 3.65, expectedHours: 4, pass: 'Hourly' },

      // Regular active short & medium stays
      { slot: 'G-S04', plate: 'KA-01-ET-1029', type: 'Two-Wheeler', phone: '+91 96112 88320', entryHoursAgo: 0.4, expectedHours: 1.5, pass: 'Hourly' },
      { slot: 'G-S05', plate: 'KA-04-JK-7741', type: 'Two-Wheeler', phone: null, entryHoursAgo: 0.7, expectedHours: 2, pass: 'Hourly' },
      { slot: 'G-S06', plate: 'KA-51-AB-3381', type: 'Two-Wheeler', phone: '+91 98451 90122', entryHoursAgo: 0.2, expectedHours: 1, pass: 'Hourly' },
      { slot: 'G-M01', plate: 'KA-01-Z-9910', type: 'Car', phone: '+91 99800 12456', entryHoursAgo: 0.5, expectedHours: 2, pass: 'Hourly' },
      { slot: 'G-M03', plate: 'KA-03-NC-4102', type: 'Car', phone: '+91 98459 33104', entryHoursAgo: 1.1, expectedHours: 3, pass: 'Hourly' },
      { slot: 'G-M05', plate: 'DL-3C-AW-7820', type: 'Car', phone: null, entryHoursAgo: 0.8, expectedHours: 2, pass: 'Hourly' },
      { slot: 'G-L02', plate: 'AP-28-TR-5510', type: 'Heavy Vehicle', phone: '+91 98490 55412', entryHoursAgo: 1.2, expectedHours: 4, pass: 'Hourly' },
      { slot: 'L1-S01', plate: 'KA-05-EL-6612', type: 'Two-Wheeler', phone: null, entryHoursAgo: 1.3, expectedHours: 4, pass: 'Hourly' },
      { slot: 'L1-S02', plate: 'KA-02-RP-3189', type: 'Two-Wheeler', phone: '+91 97390 22190', entryHoursAgo: 2.1, expectedHours: 4, pass: 'Hourly' },
      { slot: 'L1-M02', plate: 'KA-04-MF-1182', type: 'Car', phone: '+91 98861 44500', entryHoursAgo: 1.8, expectedHours: 4, pass: 'Hourly' },
      { slot: 'L1-M03', plate: 'KA-41-B-6021', type: 'Car', phone: null, entryHoursAgo: 0.9, expectedHours: 3, pass: 'Hourly' },
      { slot: 'L1-L01', plate: 'KA-01-HG-9022', type: 'Heavy Vehicle', phone: '+91 99002 77188', entryHoursAgo: 2.2, expectedHours: 6, pass: 'Hourly' },

      // Long stays & passes on Level 2
      { slot: 'L2-S15', plate: 'KA-01-PP-1102', type: 'Two-Wheeler', phone: '+91 98452 70011', entryHoursAgo: 5.5, expectedHours: 8, pass: 'Hourly' },
      { slot: 'L2-S14', plate: 'KA-03-LM-5209', type: 'Two-Wheeler', phone: null, entryHoursAgo: 6.0, expectedHours: null, pass: 'Monthly Pass' },
      { slot: 'L2-M12', plate: 'KA-05-DP-8401', type: 'Car', phone: '+91 99450 61233', entryHoursAgo: 4.8, expectedHours: 24, pass: 'Daily Pass' },
      { slot: 'L2-M11', plate: 'KA-01-MP-2094', type: 'Car', phone: '+91 98801 99812', entryHoursAgo: 7.2, expectedHours: null, pass: 'Monthly Pass' },
      { slot: 'L2-L04', plate: 'KL-07-TX-3349', type: 'Heavy Vehicle', phone: '+91 94470 88211', entryHoursAgo: 5.0, expectedHours: 24, pass: 'Daily Pass' },
    ];

    let ticketCounter = 1;
    const dateTag = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');

    for (const s of activeSeeds) {
      const slotInfo = slotIdMap.get(s.slot);
      if (!slotInfo) continue;
      const ticketId = `PW-${dateTag}-${String(ticketCounter++).padStart(4, '0')}`;
      const plateKey = s.plate.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      insertSession.run(
        ticketId,
        s.plate,
        plateKey,
        s.type,
        s.phone,
        slotInfo.id,
        hoursAgo(s.entryHoursAgo),
        s.expectedHours,
        s.pass,
        null,
        null,
        0,
        'Active'
      );
      updateSlotStatus.run('Occupied', s.slot);
    }

    // Seed completed sessions today + past 6 days for Reports & Today's Revenue
    const completedSeeds: Array<{
      slot: string;
      plate: string;
      type: 'Two-Wheeler' | 'Car' | 'Heavy Vehicle';
      entryHoursAgo: number;
      exitHoursAgo: number;
      expectedHours: number;
      fee: number;
      overstayFee: number;
      pass: 'Hourly' | 'Daily Pass' | 'Monthly Pass';
    }> = [
      // Today's completed sessions
      { slot: 'G-S07', plate: 'KA-01-ER-1190', type: 'Two-Wheeler', entryHoursAgo: 6.2, exitHoursAgo: 4.5, expectedHours: 2, fee: 20, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-M06', plate: 'KA-03-AB-9214', type: 'Car', entryHoursAgo: 5.5, exitHoursAgo: 2.8, expectedHours: 3, fee: 90, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-M07', plate: 'KA-05-CD-4410', type: 'Car', entryHoursAgo: 8.1, exitHoursAgo: 4.2, expectedHours: 3, fee: 170, overstayFee: 50, pass: 'Hourly' },
      { slot: 'G-L03', plate: 'TN-22-HG-8011', type: 'Heavy Vehicle', entryHoursAgo: 7.4, exitHoursAgo: 3.1, expectedHours: 5, fee: 300, overstayFee: 0, pass: 'Hourly' },
      { slot: 'L1-S03', plate: 'KA-02-TY-5521', type: 'Two-Wheeler', entryHoursAgo: 4.2, exitHoursAgo: 1.4, expectedHours: 2, fee: 50, overstayFee: 20, pass: 'Hourly' },
      { slot: 'L1-M04', plate: 'KA-04-ZX-7188', type: 'Car', entryHoursAgo: 3.8, exitHoursAgo: 1.2, expectedHours: 3, fee: 90, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-S08', plate: 'KA-01-QW-6091', type: 'Two-Wheeler', entryHoursAgo: 2.5, exitHoursAgo: 0.7, expectedHours: 2, fee: 20, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-M08', plate: 'MH-01-CV-3302', type: 'Car', entryHoursAgo: 9.0, exitHoursAgo: 5.1, expectedHours: 4, fee: 120, overstayFee: 0, pass: 'Hourly' },

      // Past 6 days
      { slot: 'G-M06', plate: 'KA-01-RT-4120', type: 'Car', entryHoursAgo: 27, exitHoursAgo: 24.5, expectedHours: 3, fee: 90, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-L04', plate: 'AP-09-TR-9981', type: 'Heavy Vehicle', entryHoursAgo: 31, exitHoursAgo: 26, expectedHours: 4, fee: 400, overstayFee: 100, pass: 'Hourly' },
      { slot: 'G-S09', plate: 'KA-05-UY-1044', type: 'Two-Wheeler', entryHoursAgo: 29, exitHoursAgo: 27.5, expectedHours: 2, fee: 20, overstayFee: 0, pass: 'Hourly' },
      { slot: 'L1-M05', plate: 'KA-03-OP-8812', type: 'Car', entryHoursAgo: 52, exitHoursAgo: 47, expectedHours: 5, fee: 150, overstayFee: 0, pass: 'Hourly' },
      { slot: 'L1-L02', plate: 'KA-01-TR-2041', type: 'Heavy Vehicle', entryHoursAgo: 56, exitHoursAgo: 51, expectedHours: 6, fee: 300, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-S10', plate: 'KA-51-MN-7730', type: 'Two-Wheeler', entryHoursAgo: 76, exitHoursAgo: 73, expectedHours: 3, fee: 30, overstayFee: 0, pass: 'Hourly' },
      { slot: 'L2-M01', plate: 'KA-02-KL-5190', type: 'Car', entryHoursAgo: 80, exitHoursAgo: 70, expectedHours: 24, fee: 240, overstayFee: 0, pass: 'Daily Pass' },
      { slot: 'L1-M06', plate: 'KA-04-BV-6621', type: 'Car', entryHoursAgo: 102, exitHoursAgo: 99.5, expectedHours: 3, fee: 90, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-L05', plate: 'TN-01-HV-1280', type: 'Heavy Vehicle', entryHoursAgo: 125, exitHoursAgo: 120, expectedHours: 5, fee: 300, overstayFee: 0, pass: 'Hourly' },
      { slot: 'G-S11', plate: 'KA-01-DF-9033', type: 'Two-Wheeler', entryHoursAgo: 148, exitHoursAgo: 145.5, expectedHours: 2, fee: 50, overstayFee: 20, pass: 'Hourly' },
    ];

    for (const c of completedSeeds) {
      const slotInfo = slotIdMap.get(c.slot);
      if (!slotInfo) continue;
      const ticketId = `PW-HIST-${String(ticketCounter++).padStart(4, '0')}`;
      const plateKey = c.plate.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      insertSession.run(
        ticketId,
        c.plate,
        plateKey,
        c.type,
        null,
        slotInfo.id,
        hoursAgo(c.entryHoursAgo),
        c.expectedHours,
        c.pass,
        hoursAgo(c.exitHoursAgo),
        c.fee,
        c.overstayFee,
        'Completed'
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
