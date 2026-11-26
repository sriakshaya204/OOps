import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CarFront,
  Grid3X3,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Power,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { api, setAuthToken } from '@/src/lib/api';
import type { DashboardSummary, StaffUser } from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { AuthView } from '@/src/components/AuthView';
import { DashboardPage } from '@/src/components/DashboardPage';
import { EntryPage } from '@/src/components/EntryPage';
import { ExitPage } from '@/src/components/ExitPage';
import { SlotMapPage } from '@/src/components/SlotMapPage';
import { ActiveVehiclesPage } from '@/src/components/ActiveVehiclesPage';
import { ReportsPage } from '@/src/components/ReportsPage';
import { AdminSettingsPage } from '@/src/components/AdminSettingsPage';

type PageId =
  | 'dashboard'
  | 'entry'
  | 'exit'
  | 'slots'
  | 'active'
  | 'reports'
  | 'admin';

const NAV_ITEMS: Array<{
  id: PageId;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'entry', label: 'Entry Check-In', icon: LogIn },
  { id: 'exit', label: 'Exit & Receipt', icon: LogOut },
  { id: 'slots', label: 'Slot Map', icon: Grid3X3 },
  { id: 'active', label: 'Active Vehicles', icon: CarFront },
  { id: 'reports', label: 'History & Reports', icon: BarChart3 },
  { id: 'admin', label: 'Admin Settings', icon: Settings, adminOnly: true },
];

export default function App() {
  const [isDark, setIsDark] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasEnvAdminPasscode, setHasEnvAdminPasscode] = useState(false);
  const [user, setUser] = useState<StaffUser | null>(null);

  const [page, setPage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [exitPrefill, setExitPrefill] = useState('');
  const [activeOverstayFilter, setActiveOverstayFilter] = useState(false);

  const [dashboardData, setDashboardData] = useState<DashboardSummary | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await api.authStatus();
      setNeedsSetup(status.needsSetup);
      setHasEnvAdminPasscode(status.hasEnvAdminPasscode);
    } catch {
      toast.error('Unable to reach ParkWise server');
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const refreshDashboard = useCallback(async () => {
    if (!user) return;
    setLoadingDashboard(true);
    try {
      const summary = await api.getDashboard();
      setDashboardData(summary);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoadingDashboard(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshDashboard();
    }
  }, [user, refreshDashboard]);

  function handleAuthenticated(token: string, authenticatedUser: StaffUser) {
    setAuthToken(token);
    setUser(authenticatedUser);
    setNeedsSetup(false);
    setPage('dashboard');
  }

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
    setDashboardData(null);
    checkAuthStatus();
    toast.info('Signed out');
  }

  function navigateTo(nextPage: PageId, prefillQuery?: string) {
    if (nextPage === 'exit') {
      setExitPrefill(prefillQuery ?? '');
    }
    if (nextPage === 'active') {
      setActiveOverstayFilter(false);
    }
    setPage(nextPage);
    setMobileMenuOpen(false);
    if (nextPage === 'dashboard') {
      refreshDashboard();
    }
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <div className="text-sm text-muted-foreground">Loading ParkWise...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Toaster position="top-right" richColors theme={isDark ? 'dark' : 'light'} />
        <AuthView
          needsSetup={needsSetup}
          hasEnvAdminPasscode={hasEnvAdminPasscode}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onAuthenticated={handleAuthenticated}
        />
      </>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'admin'
  );
  const currentNavLabel = NAV_ITEMS.find((n) => n.id === page)?.label ?? 'Dashboard';
  const overstayCount = dashboardData?.overstayCount ?? 0;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Toaster position="top-right" richColors theme={isDark ? 'dark' : 'light'} />

      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-card px-4 lg:px-6 h-16 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
              ParkWise
            </span>
            <span className="hidden sm:inline text-xs text-muted-foreground truncate">
              Right slot. Right vehicle. Right time.
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {overstayCount > 0 && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setActiveOverstayFilter(true);
                setPage('active');
                setMobileMenuOpen(false);
              }}
              className="tabular-nums"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{overstayCount} Overstay</span>
            </Button>
          )}

          <Button
            variant="outline"
            size="icon"
            onClick={() => setIsDark((d) => !d)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <div className="hidden md:flex items-center gap-2 pl-2 border-l border-border text-xs">
            <span className="font-medium text-foreground whitespace-nowrap">{user.name}</span>
            <span className="text-muted-foreground capitalize">· {user.role}</span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            aria-label="Sign out"
          >
            <Power className="h-4 w-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </Button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-border bg-card p-4 gap-1 no-print">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'active' && overstayCount > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-primary-foreground' : 'text-red-600 dark:text-red-400 font-semibold'
                    }`}
                  >
                    {overstayCount}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 top-16 z-40 lg:hidden flex no-print">
            <div className="w-64 bg-card border-r border-border p-4 flex flex-col gap-1 shadow-xl">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div
              className="flex-1 bg-slate-950/40"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-4 lg:p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-print">
              <h1 className="text-xl font-bold tracking-tight">{currentNavLabel}</h1>
              {page !== 'entry' && (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => navigateTo('entry')}>
                    <LogIn className="h-4 w-4" />
                    Quick Entry
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => navigateTo('exit')}>
                    <LogOut className="h-4 w-4" />
                    Quick Exit
                  </Button>
                </div>
              )}
            </div>

            {page === 'dashboard' && (
              <DashboardPage
                data={dashboardData}
                loading={loadingDashboard}
                onNavigate={(target, q) => navigateTo(target, q)}
              />
            )}

            {page === 'entry' && (
              <EntryPage onCheckedIn={() => refreshDashboard()} />
            )}

            {page === 'exit' && (
              <ExitPage
                initialQuery={exitPrefill}
                onCheckedOut={() => refreshDashboard()}
              />
            )}

            {page === 'slots' && (
              <SlotMapPage
                userRole={user.role}
                onNavigateToExit={(ticketId) => navigateTo('exit', ticketId)}
                onUpdated={() => refreshDashboard()}
              />
            )}

            {page === 'active' && (
              <ActiveVehiclesPage
                initialOverstayOnly={activeOverstayFilter}
                onNavigateToExit={(ticketId) => navigateTo('exit', ticketId)}
              />
            )}

            {page === 'reports' && <ReportsPage />}

            {page === 'admin' && (
              <AdminSettingsPage
                currentUser={user}
                onDataChanged={() => refreshDashboard()}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
