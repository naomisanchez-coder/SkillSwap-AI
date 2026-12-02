import { useEffect, useState } from 'react';
import type { AdminSnapshot } from '../data/admin';
import AdminOperationsPage from '../pages/AdminOperationsPage';
import type { AdminService } from '../services/admin';
import { Button } from './ui';

export function ApiAdminPanel({ service, onLogout }: { service: AdminService; onLogout: () => void }) {
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    service.getSnapshot().then(
      result => { if (active) setSnapshot(result); },
      failure => { if (active) setError(failure instanceof Error ? failure.message : 'No pudimos cargar el panel.'); },
    );
    return () => { active = false; };
  }, [service, attempt]);

  if (snapshot) return <AdminOperationsPage snapshot={snapshot} service={service} onChanged={setSnapshot} onLogout={onLogout} />;

  return <main className="mx-auto max-w-xl p-6">
    <h1 className="text-2xl font-bold">Panel de administración</h1>
    {error ? <p role="alert" className="mt-3 text-[#B54747]">{error}</p> : <p role="status" className="mt-3">Cargando datos de administración…</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      {error && <Button onClick={() => { setError(''); setAttempt(attempt + 1); }}>Reintentar</Button>}
      <Button variant="outline" onClick={onLogout}>Cerrar sesión</Button>
    </div>
  </main>;
}
