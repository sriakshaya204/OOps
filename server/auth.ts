import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import type { StaffRole, StaffUser } from '../src/types/parking.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length > 0
    ? process.env.SESSION_SECRET.trim()
    : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface SessionTokenPayload {
  userId: number;
  email: string;
  name: string;
  role: StaffRole;
  exp: number;
}

export function signSessionToken(user: {
  id: number;
  email: string;
  name: string;
  role: StaffRole;
}): string {
  const payload: SessionTokenPayload = {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + 12 * 3600 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!payload.exp || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export interface AuthRequest extends Request {
  staffUser?: StaffUser;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }

  // Env passcode login virtual admin
  if (payload.userId === 0 && process.env.ADMIN_PASSCODE?.trim()) {
    req.staffUser = {
      id: 0,
      name: payload.name,
      email: payload.email,
      role: 'admin',
      active: true,
      createdAt: new Date().toISOString(),
    };
    next();
    return;
  }

  const row = db
    .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
    .get(payload.userId) as
    | { id: number; name: string; email: string; role: StaffRole; active: number; created_at: string }
    | undefined;

  if (!row || row.active !== 1) {
    res.status(401).json({ error: 'Staff account is inactive or no longer exists' });
    return;
  }

  req.staffUser = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active === 1,
    createdAt: row.created_at,
  };
  next();
}

export function requireRole(role: StaffRole) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.staffUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.staffUser.role !== role) {
      res.status(403).json({ error: 'Administrator privileges required' });
      return;
    }
    next();
  };
}
