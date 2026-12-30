import { useState, type FormEvent } from 'react';
import { api, errorMessage, toast } from '../../shared/api';
import type { Doctor, Session } from '../../shared/contracts';
import { DAY_NAMES, formatWorkingDays } from '../../shared/format';
import { Avatar, CardHeader, Icon } from './ui';

const WEEK = [1, 2, 3, 4, 5, 6, 7];

function DoctorForm({ session, onCreated }: { session: Session; onCreated: () => void }) {
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [busy, setBusy] = useState(false);

  const toggleDay = (d: number) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    try {
      const doctor = await api<Doctor>(session, '/doctors', {
        method: 'POST',
        body: {
          name: form.get('name'),
          specialty: form.get('specialty'),
          email: form.get('email'),
          password: form.get('password'),
          bio: form.get('bio'),
          schedule: { workingDays: days, dayStart: form.get('dayStart'), dayEnd: form.get('dayEnd'), slotMinutes: Number(form.get('slotMinutes')) },
        },
      });
      toast(`${doctor.name} has been added.`);
      formElement.reset();
      setDays([1, 2, 3, 4, 5]);
      onCreated();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="doctor-form" onSubmit={submit} aria-label="Add a doctor">
      <div className="row">
        <label className="field">
          Name <input name="name" required minLength={2} maxLength={100} placeholder="Doctor’s full name" />
        </label>
        <label className="field">
          Specialty <input name="specialty" required minLength={2} maxLength={60} placeholder="Neurology" />
        </label>
      </div>
      <div className="row">
        <label className="field">
          Email address <input name="email" type="email" required placeholder="doctor@example.com" />
        </label>
        <label className="field">
          Password <input name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="At least 8 characters" />
        </label>
      </div>
      <label className="field">
        <span>
          Short bio <span className="optional">(optional)</span>
        </span>
        <input name="bio" maxLength={500} placeholder="Neurologist focused on migraines and sleep disorders." />
      </label>
      <div className="row">
        <label className="field">
          From <input name="dayStart" type="time" defaultValue="09:00" required />
        </label>
        <label className="field">
          To <input name="dayEnd" type="time" defaultValue="17:00" required />
        </label>
        <label className="field">
          Slot length (min) <input name="slotMinutes" type="number" defaultValue={30} min={10} max={240} required />
        </label>
      </div>
      <div className="field">
        Working days
        <div className="chips">
          {WEEK.map((d) => (
            <button key={d} type="button" className="chip" aria-pressed={days.includes(d)} onClick={() => toggleDay(d)}>
              {DAY_NAMES[d]}
            </button>
          ))}
        </div>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary" type="submit" disabled={busy || days.length === 0}>
          <Icon name="plus" /> {busy ? 'Creating…' : 'Create doctor'}
        </button>
      </div>
    </form>
  );
}

export function DoctorList({ session, doctors, onChanged }: { session: Session; doctors: Doctor[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);

  async function remove(doctor: Doctor) {
    if (!confirm(`Delete ${doctor.name} (profile and login account)?`)) return;
    try {
      await api(session, `/doctors/${doctor.id}`, { method: 'DELETE' });
      toast(`${doctor.name} deleted`);
      onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  return (
    <section className="card">
      <CardHeader icon="users" title="Doctors">
        <button className="btn btn-secondary btn-sm" type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          <Icon name={adding ? 'x' : 'plus'} /> {adding ? 'Close' : 'Add a doctor'}
        </button>
      </CardHeader>
      {adding && <DoctorForm session={session} onCreated={() => { setAdding(false); onChanged(); }} />}
      <ul className="doctor-list">
        {doctors.map((d) => (
          <li key={d.id} className="doctor-row">
            <Avatar name={d.name} />
            <div>
              <strong>{d.name}</strong>
              <small>
                {d.specialty} · {formatWorkingDays(d.schedule.workingDays)} · {d.schedule.dayStart}–{d.schedule.dayEnd} · {d.schedule.slotMinutes} min
              </small>
            </div>
            <button className="btn btn-danger btn-sm" type="button" aria-label={`Delete ${d.name}`} title="Delete doctor" onClick={() => void remove(d)}>
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
