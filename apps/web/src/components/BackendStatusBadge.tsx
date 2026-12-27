import { AlertTriangle, CheckCircle2, Loader2, WifiOff } from 'lucide-react';
import type { BackendConnectionState } from '../stores/system.store';
import { Badge } from './ui/badge';

interface BackendStatusBadgeProps {
  status: BackendConnectionState;
}

export function BackendStatusBadge({ status }: BackendStatusBadgeProps) {
  switch (status) {
    case 'connected':
      return (
        <Badge variant="success" data-testid="backend-status-badge">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Backend Connected
        </Badge>
      );
    case 'loading':
      return (
        <Badge variant="info" data-testid="backend-status-badge">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          Checking Backend…
        </Badge>
      );
    case 'disconnected':
      return (
        <Badge variant="warning" data-testid="backend-status-badge">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Backend Disconnected
        </Badge>
      );
    case 'error':
      return (
        <Badge variant="danger" data-testid="backend-status-badge">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Backend Error
        </Badge>
      );
  }
}
