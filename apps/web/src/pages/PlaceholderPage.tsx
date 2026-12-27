import { Clock } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';

interface PlaceholderPageProps {
  title: string;
  phase: string;
  description: string;
}

export function PlaceholderPage({ title, phase, description }: PlaceholderPageProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-slate-100">{title}</h2>
        <Badge variant="info">{phase}</Badge>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <CardTitle>Not Yet Implemented</CardTitle>
          </div>
          <CardDescription>Outside the scope of Phase 1 — Monorepo Foundation</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-slate-300">{description}</CardContent>
      </Card>
    </div>
  );
}
