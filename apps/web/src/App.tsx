import { useEffect, useState } from 'react';
import { AppLayout, type NavRoute } from './layouts/AppLayout';
import { Dashboard } from './pages/Dashboard';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { useSystemStore } from './stores/system.store';

export function App() {
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');
  const status = useSystemStore((state) => state.status);
  const checkBackend = useSystemStore((state) => state.checkBackend);

  useEffect(() => {
    void checkBackend();
  }, [checkBackend]);

  return (
    <AppLayout
      activeRoute={activeRoute}
      onSelectRoute={setActiveRoute}
      backendStatus={status}
    >
      {activeRoute === 'dashboard' && <Dashboard />}
      {activeRoute === 'servers' && (
        <PlaceholderPage
          title="Servers"
          phase="Phase 2"
          description="Authorized Discord guild and channel discovery will be implemented in Phase 2 using Discord.js and your own bot token on the local backend."
        />
      )}
      {activeRoute === 'explorer' && (
        <PlaceholderPage
          title="Archive Explorer"
          phase="Phase 4"
          description="Browsing, searching, filtering, and inspecting extracted message histories will be implemented in Phase 4."
        />
      )}
      {activeRoute === 'exports' && (
        <PlaceholderPage
          title="Exports"
          phase="Phase 5"
          description="Local JSON, CSV, and standalone HTML archive exports will be implemented in Phase 5."
        />
      )}
      {activeRoute === 'settings' && (
        <PlaceholderPage
          title="Settings"
          phase="Phase 2"
          description="BYOB bot connection management (backend-only token handling, never stored in the browser) will be implemented in Phase 2."
        />
      )}
    </AppLayout>
  );
}

export default App;
