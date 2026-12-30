import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, toast } from '../../shared/api';
import { EVENTS, on, type Doctor, type ReportSummary, type Session } from '../../shared/contracts';
import { DoctorList } from './doctors';
import { Reports } from './reports';
import { CardHeader } from './ui';

export function AdminApp({ session }: { session: Session }) {
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [doctors, setDoctors] = useState<Doctor[]>([]);

  const loadDoctors = useCallback(() => {
    api<Doctor[]>(session, '/doctors')
      .then(setDoctors)
      .catch((err) => toast(errorMessage(err), 'error'));
  }, [session]);

  useEffect(() => {
    api<ReportSummary>(session, '/reports/summary')
      .then(setSummary)
      .catch((err) => toast(errorMessage(err), 'error'));
    loadDoctors();
    return on(EVENTS.stats, setSummary);
  }, [session, loadDoctors]);

  return (
    <div className="admin">
      <section className="card">
        <CardHeader icon="chart" title="Clinic overview" />
        <Reports summary={summary} />
      </section>
      <DoctorList session={session} doctors={doctors} onChanged={loadDoctors} />
    </div>
  );
}
