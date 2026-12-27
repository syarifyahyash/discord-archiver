import { format } from 'date-fns';
import {
  Activity,
  Info,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useSystemStore } from '../stores/system.store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { BackendStatusBadge } from '../components/BackendStatusBadge';

export function Dashboard() {
  const { status, health, info, errorMessage, lastCheckedAt, checkBackend } = useSystemStore();

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-100">Dashboard</h2>
          <p className="text-sm text-slate-400">
            Local runtime overview and foundation status for Discord Archive Explorer.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void checkBackend()}
          disabled={status === 'loading'}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Status
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle>Local Backend Connection</CardTitle>
              <CardDescription>
                Live health check against <code className="text-slate-300">/api/health</code>
              </CardDescription>
            </div>
            <BackendStatusBadge status={status} />
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            {status === 'loading' && (
              <p className="text-slate-400">Contacting the local backend service…</p>
            )}

            {status === 'connected' && health && (
              <dl className="grid grid-cols-2 gap-y-2 text-xs">
                <dt className="text-slate-400">Service</dt>
                <dd className="text-right font-mono text-slate-200">{health.service}</dd>
                <dt className="text-slate-400">Version</dt>
                <dd className="text-right font-mono text-slate-200">v{health.version}</dd>
                <dt className="text-slate-400">Uptime</dt>
                <dd className="text-right font-mono text-slate-200">{health.uptimeSeconds}s</dd>
                <dt className="text-slate-400">Architecture</dt>
                <dd className="text-right font-mono text-slate-200">
                  {info?.architecture ?? 'byob-local-backend'}
                </dd>
              </dl>
            )}

            {(status === 'disconnected' || status === 'error') && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                <p className="font-medium text-amber-300">
                  {status === 'disconnected'
                    ? 'Local backend is not reachable.'
                    : 'Local backend returned an error.'}
                </p>
                {errorMessage && <p className="mt-1 text-slate-400">{errorMessage}</p>}
                <p className="mt-2 text-slate-400">
                  Start the backend from the repository root with{' '}
                  <code className="text-slate-200">npm run dev:server</code>.
                </p>
              </div>
            )}

            {lastCheckedAt && (
              <p className="pt-1 text-[11px] text-slate-500">
                Last checked: {format(lastCheckedAt, 'PPpp')}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <CardTitle>Quick Information</CardTitle>
            </div>
            <CardDescription>Current phase and security posture</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <p>
                This backend binds strictly to <code className="text-slate-100">127.0.0.1</code>{' '}
                with Host validation, Origin allowlisting, and no wildcard CORS.
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-y-2 border-t border-slate-800/80 pt-3">
              <dt className="text-slate-400">Current Phase</dt>
              <dd className="text-right text-slate-200">
                {info?.phase ?? 'Phase 1 — Monorepo Foundation'}
              </dd>
              <dt className="text-slate-400">Storage (MVP)</dt>
              <dd className="text-right text-slate-200">In-memory (no DB)</dd>
              <dt className="text-slate-400">Bot Model</dt>
              <dd className="text-right text-slate-200">BYOB (Phase 2)</dd>
            </dl>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <CardTitle>Server Overview</CardTitle>
            </div>
            <CardDescription>Planned for Phase 2 — Discord Integration</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
              No Discord bot connected. Server and channel discovery will be added in Phase 2.
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <CardTitle>Extraction Activity</CardTitle>
            </div>
            <CardDescription>Planned for Phase 3 — Extraction Engine</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
              No extraction jobs yet. Message pagination, progress tracking, and cancellation arrive in Phase 3.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
