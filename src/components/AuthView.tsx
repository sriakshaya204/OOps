import { useState } from 'react';
import { ShieldCheck, Sun, Moon, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/src/lib/api';
import type { StaffUser } from '@/src/types/parking';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';

interface AuthViewProps {
  needsSetup: boolean;
  hasEnvAdminPasscode: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: StaffUser) => void;
}

export function AuthView({
  needsSetup,
  hasEnvAdminPasscode,
  isDark,
  onToggleTheme,
  onAuthenticated,
}: AuthViewProps) {
  const [name, setName] = useState('Facility Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [createSampleAttendant, setCreateSampleAttendant] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.authSetup({
        name: name.trim(),
        email: email.trim(),
        password,
        createSampleAttendant,
      });
      toast.success('Admin account created and signed in');
      onAuthenticated(res.token, res.user);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to initialize admin account');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.authLogin({ email: email.trim(), password });
      toast.success(`Signed in as ${res.user.name} (${res.user.role})`);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b border-border bg-card px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="text-lg font-bold tracking-tight whitespace-nowrap">ParkWise</span>
          <span className="text-xs text-muted-foreground">
            Right slot. Right vehicle. Right time.
          </span>
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="flex items-center gap-2 text-primary mb-1">
              {needsSetup ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <Lock className="h-5 w-5" />
              )}
              <span className="text-xs font-semibold tracking-wide">
                {needsSetup ? 'First-Run Facility Setup' : 'Staff Portal Sign-In'}
              </span>
            </div>
            <CardTitle className="text-xl">
              {needsSetup ? 'Claim Primary Admin Account' : 'Sign in to ParkWise'}
            </CardTitle>
            <CardDescription>
              {needsSetup
                ? 'Set the initial administrator credentials to unlock gate check-in, slot mapping, and pricing controls.'
                : hasEnvAdminPasscode
                ? 'Enter your staff email and password, or use the configured Admin passcode.'
                : 'Enter your Admin or Attendant credentials to manage facility operations.'}
            </CardDescription>
          </CardHeader>

          <CardContent>
            {needsSetup ? (
              <form onSubmit={handleSetupSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="setup-name">Administrator Name</Label>
                  <Input
                    id="setup-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Facility Admin"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="setup-email">Work Email</Label>
                  <Input
                    id="setup-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@parkwise.local"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="setup-password">Password (minimum 6 characters)</Label>
                  <Input
                    id="setup-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a secure password"
                    minLength={6}
                    required
                  />
                </div>
                <label className="flex items-start gap-2.5 text-xs text-muted-foreground cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={createSampleAttendant}
                    onChange={(e) => setCreateSampleAttendant(e.target.checked)}
                    className="mt-0.5 rounded border-input accent-primary"
                  />
                  <span>
                    Also create a companion Attendant account (using the same password) for gate testing
                  </span>
                </label>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Creating Account...' : 'Create Admin & Open Dashboard'}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="login-email">
                    Staff Email {hasEnvAdminPasscode ? '(optional for Admin passcode)' : ''}
                  </Label>
                  <Input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@parkwise.local"
                    required={!hasEnvAdminPasscode}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Signing In...' : 'Sign In'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
