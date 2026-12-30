import type { ReportSummary } from '../../shared/contracts';
import { dayInfo, relativeTime } from '../../shared/format';

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="kpi">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function SpecialtyBars({ summary }: { summary: ReportSummary }) {
  const max = Math.max(1, ...summary.bySpecialty.map((s) => s.booked));
  if (summary.bySpecialty.length === 0) return <p className="hint">No bookings yet.</p>;
  return (
    <ul className="bars">
      {summary.bySpecialty.map((s) => (
        <li key={s.specialty} className="bar-row">
          <div className="bar-label">
            <strong>{s.specialty}</strong>
            <span>{s.booked} booked · {s.cancelled} cancelled</span>
          </div>
          <div className="bar-track">
            <div className="bar-booked" style={{ width: `${((s.booked - s.cancelled) / max) * 100}%` }} />
            <div className="bar-cancelled" style={{ width: `${(s.cancelled / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function UpcomingColumns({ summary }: { summary: ReportSummary }) {
  const days = summary.upcomingByDay.slice(0, 10);
  if (!days.length) return <p className="hint">No upcoming appointments.</p>;
  const max = Math.max(...days.map((d) => d.count));
  return (
    <div className="columns">
      {days.map((d) => {
        const info = dayInfo(d.date);
        return (
          <div key={d.date} className="column" title={`${d.date}: ${d.count}`}>
            <strong>{d.count}</strong>
            <div className="column-track">
              <div className="column-bar" style={{ height: `${(d.count / max) * 100}%` }} />
            </div>
            <small>{info.weekday} {info.day}</small>
          </div>
        );
      })}
    </div>
  );
}

export function Reports({ summary }: { summary: ReportSummary | null }) {
  if (!summary) {
    return (
      <div className="kpis" aria-busy="true">
        {[0, 1, 2].map((i) => <div key={i} className="skeleton kpi-skeleton" />)}
      </div>
    );
  }
  return (
    <>
      <dl className="kpis">
        <Kpi label="Total bookings" value={summary.totals.booked} />
        <Kpi label="Active" value={summary.totals.active} />
        <Kpi label="Cancelled" value={summary.totals.cancelled} />
      </dl>
      <div className="grid-2">
        <div className="panel">
          <h3 className="section-label">Bookings by specialty</h3>
          <SpecialtyBars summary={summary} />
        </div>
        <div className="panel">
          <h3 className="section-label">Upcoming appointments</h3>
          <UpcomingColumns summary={summary} />
        </div>
      </div>
      {summary.recentEvents.length > 0 && (
        <div className="panel">
          <h3 className="section-label">Recent activity</h3>
          <ul className="activity">
            {summary.recentEvents.slice(0, 3).map((event) => (
              <li key={event.eventId}>
                <span>{event.summary}</span>
                <time dateTime={event.occurredAt}>{relativeTime(event.occurredAt)}</time>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
