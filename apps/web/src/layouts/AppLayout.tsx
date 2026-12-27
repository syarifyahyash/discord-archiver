import type { ReactNode } from 'react';
import {
  Archive,
  Download,
  LayoutDashboard,
  MessageSquareText,
  Server,
  Settings,
} from 'lucide-react';
import { cn } from '../lib/utils';
import type { BackendConnectionState } from '../stores/system.store';
import { BackendStatusBadge } from '../components/BackendStatusBadge';

export type NavRoute = 'dashboard' | 'servers' | 'archive' | 'explorer' | 'exports' | 'settings';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: typeof LayoutDashboard;
  phaseLabel?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'servers', label: 'Servers', icon: Server },
  { id: 'archive', label: 'Extraction', icon: Archive },
  { id: 'explorer', label: 'Archive Explorer', icon: MessageSquareText, phaseLabel: 'P4' },
  { id: 'exports', label: 'Exports', icon: Download, phaseLabel: 'P5' },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface AppLayoutProps {
  activeRoute: NavRoute;
  onSelectRoute: (route: NavRoute) => void;
  backendStatus: BackendConnectionState;
  children: ReactNode;
}

export function AppLayout({
  activeRoute,
  onSelectRoute,
  backendStatus,
  children,
}: AppLayoutProps) {
  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-800/80 bg-slate-950/90 md:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-800/80 px-5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <Archive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight text-slate-100">
              Archive Explorer
            </p>
            <p className="text-[11px] text-slate-400">Local-first BYOB</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRoute(item.id)}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors',
                  isActive
                    ? 'bg-slate-800/80 font-medium text-sky-300'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </span>
                {item.phaseLabel && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                    {item.phaseLabel}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-4 text-[11px] text-slate-500">
          Bound locally to <code className="text-slate-400">127.0.0.1</code>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-slate-800/80 bg-slate-950/80 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-2.5">
            <Archive className="h-4 w-4 text-sky-400 md:hidden" aria-hidden="true" />
            <h1 className="text-sm font-semibold tracking-tight text-slate-100 md:text-base">
              Discord Archive Explorer
            </h1>
          </div>
          <BackendStatusBadge status={backendStatus} />
        </header>

        <nav
          className="flex gap-1 overflow-x-auto border-b border-slate-800/80 px-4 py-2 md:hidden"
          aria-label="Mobile navigation"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectRoute(item.id)}
                className={cn(
                  'shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-slate-800 text-sky-300'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                )}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
