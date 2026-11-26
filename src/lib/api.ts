import type {
  DashboardSummary,
  FeeBreakdown,
  ParkingSession,
  PassType,
  PricingRule,
  ReportsResponse,
  SlotRecord,
  SlotRecommendation,
  SlotSize,
  SlotStatus,
  StaffRole,
  StaffUser,
  VehicleType,
  ZoneRecord,
} from '@/src/types/parking';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    throw new ApiError(
      typeof json.error === 'string' ? json.error : 'Request failed',
      res.status,
      json
    );
  }

  return json as T;
}

export const api = {
  authStatus: () =>
    request<{ needsSetup: boolean; hasEnvAdminPasscode: boolean; userCount: number }>(
      '/api/auth/status'
    ),

  authSetup: (body: {
    name: string;
    email: string;
    password: string;
    createSampleAttendant: boolean;
  }) =>
    request<{ token: string; user: StaffUser }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  authLogin: (body: { email: string; password: string }) =>
    request<{ token: string; user: StaffUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  getSlots: () =>
    request<{
      zones: ZoneRecord[];
      slots: SlotRecord[];
      activeBySlotId: Record<number, ParkingSession>;
    }>('/api/slots'),

  recommendSlot: (body: {
    vehicleType: VehicleType;
    expectedDurationHours: number | null;
    passType: PassType;
  }) =>
    request<SlotRecommendation>('/api/slots/recommend', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getPricing: () => request<{ pricing: PricingRule[] }>('/api/pricing'),

  createEntry: (body: {
    plate: string;
    vehicleType: VehicleType;
    driverPhone?: string;
    expectedDurationHours: number | null;
    passType: PassType;
    manualSlotId?: number | null;
  }) =>
    request<{ session: ParkingSession }>('/api/sessions/entry', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  lookupSessions: (q: string) =>
    request<{
      matches: Array<{ session: ParkingSession; feePreview: FeeBreakdown }>;
    }>(`/api/sessions/lookup?q=${encodeURIComponent(q)}`),

  checkoutSession: (sessionId: number) =>
    request<{ session: ParkingSession; receipt: FeeBreakdown }>(
      `/api/sessions/${sessionId}/exit`,
      { method: 'POST' }
    ),

  getActiveSessions: (params?: {
    search?: string;
    vehicleType?: string;
    zone?: string;
    overstayOnly?: boolean;
  }) => {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.vehicleType) sp.set('vehicleType', params.vehicleType);
    if (params?.zone) sp.set('zone', params.zone);
    if (params?.overstayOnly) sp.set('overstayOnly', 'true');
    const qs = sp.toString();
    return request<{ sessions: ParkingSession[] }>(
      `/api/sessions/active${qs ? `?${qs}` : ''}`
    );
  },

  getReports: (params?: { from?: string; to?: string; vehicleType?: string }) => {
    const sp = new URLSearchParams();
    if (params?.from) sp.set('from', params.from);
    if (params?.to) sp.set('to', params.to);
    if (params?.vehicleType) sp.set('vehicleType', params.vehicleType);
    const qs = sp.toString();
    return request<ReportsResponse>(`/api/reports${qs ? `?${qs}` : ''}`);
  },

  updatePricing: (rules: PricingRule[]) =>
    request<{ pricing: PricingRule[] }>('/api/admin/pricing', {
      method: 'PUT',
      body: JSON.stringify({ rules }),
    }),

  createZone: (body: { name: string; displayOrder: number; description: string }) =>
    request<{ zone: ZoneRecord }>('/api/admin/zones', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createSlot: (body: {
    slotNumber: string;
    zone: string;
    size: SlotSize;
    distanceFromEntrance?: number;
  }) =>
    request<{ slot: SlotRecord }>('/api/admin/slots', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateSlot: (slotId: number, body: { status?: SlotStatus; size?: SlotSize }) =>
    request<{ slot: SlotRecord }>(`/api/admin/slots/${slotId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getUsers: () => request<{ users: StaffUser[] }>('/api/admin/users'),

  createUser: (body: {
    name: string;
    email: string;
    role: StaffRole;
    password: string;
  }) =>
    request<{ user: StaffUser }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateUser: (userId: number, body: { active?: boolean; role?: StaffRole }) =>
    request<{ user: StaffUser }>(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
};
