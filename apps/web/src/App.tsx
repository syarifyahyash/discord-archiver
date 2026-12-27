import { useEffect, useState } from 'react';
import { AppLayout, type NavRoute } from './layouts/AppLayout';
import { Dashboard } from './pages/Dashboard';
import { ServersPage } from './pages/ServersPage';
import { ArchivePage } from './pages/ArchivePage';
import { SettingsPage } from './pages/SettingsPage';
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
      {activeRoute === 'servers' && <ServersPage />}
      {activeRoute === 'archive' && <ArchivePage />}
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
      {activeRoute === 'settings' && <SettingsPage />}
    </AppLayout>
  );
}

export default App;
