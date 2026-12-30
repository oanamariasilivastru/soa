import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import { api, apiFetch, errorMessage, toast } from '../../shared/api';
import componentsCss from '../../shared/components.css';
import { EVENTS, emit, on, type Appointment, type Session } from '../../shared/contracts';
import { dateParts, formatLongDate, formatTime, initials } from '../../shared/format';
import { ICONS, type IconName } from '../../shared/icons';

type Filter = 'upcoming' | 'past' | 'cancelled' | 'all';

const icon = (name: IconName) =>
  html`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name].map((d) => svg`<path d=${d}></path>`)}</svg>`;

const isUpcoming = (a: Appointment) => a.status === 'BOOKED' && Date.parse(a.start) > Date.now();
const MATCHES: Record<Filter, (a: Appointment) => boolean> = {
  upcoming: isUpcoming,
  past: (a) => a.status === 'BOOKED' && !isUpcoming(a),
  cancelled: (a) => a.status === 'CANCELLED',
  all: () => true,
};
const FILTER_LABELS: Record<Filter, string> = { upcoming: 'Upcoming', past: 'Past', cancelled: 'Cancelled', all: 'All' };

/** <clinic-appointments> – the user's appointments (all appointments for admins). */
export class ClinicAppointments extends LitElement {
  static properties = {
    session: { attribute: false },
    items: { state: true },
    filter: { state: true },
    loading: { state: true },
    error: { state: true },
  };

  static styles = [
    unsafeCSS(componentsCss),
    css`
      .list { margin: 0; padding: 0; list-style: none; }
      .item { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 1rem; }
      .item + .item { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border); }
      .date-block { display: grid; justify-items: center; width: 3.6rem; padding: 0.45rem 0; line-height: 1.1; color: var(--primary); background: var(--primary-soft); border-radius: 12px; }
      .date-block span { font-size: 0.66rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
      .date-block strong { font-size: 1.35rem; }
      .date-block small { font-size: 0.66rem; opacity: 0.8; }
      .item.cancelled .date-block, .item.past .date-block { color: var(--muted); background: var(--surface-3); }
      .details { display: grid; gap: 0.4rem; min-width: 0; }
      .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
      .time { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.9rem; font-weight: 650; font-variant-numeric: tabular-nums; }
      .person { display: flex; align-items: center; gap: 0.55rem; min-width: 0; }
      .person strong { display: block; font-size: 0.9rem; font-weight: 600; overflow-wrap: anywhere; }
      .person small { display: block; font-size: 0.82rem; color: var(--muted); overflow-wrap: anywhere; }
      .reason { margin: 0; overflow: hidden; font-size: 0.8rem; font-style: italic; color: var(--muted); white-space: nowrap; text-overflow: ellipsis; }
      .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.4rem; }
      .item.cancelled .time { text-decoration: line-through; }
      @media (max-width: 640px) {
        .item { grid-template-columns: auto minmax(0, 1fr); }
        .actions { grid-column: 1 / -1; justify-content: flex-start; }
      }
    `,
  ];

  declare session?: Session;
  declare items: Appointment[];
  declare filter: Filter;
  declare loading: boolean;
  declare error?: string;

  private unsubscribe: (() => void)[] = [];

  constructor() {
    super();
    this.items = [];
    this.filter = 'upcoming';
    this.loading = false;
  }

  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = [
      on(EVENTS.notification, () => void this.load()),
      on(EVENTS.appointmentsChanged, () => void this.load()),
      // Admins get no personal notifications for bookings; the live statistics signal that something changed.
      on(EVENTS.stats, () => {
        if (this.userRole === 'ADMIN') void this.load();
      }),
    ];
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribe.forEach((off) => off());
  }

  private get userRole() {
    return this.session?.user.role;
  }

  private async load() {
    if (!this.session) return;
    this.loading = true;
    try {
      const items = await api<Appointment[]>(this.session, this.userRole === 'ADMIN' ? '/appointments' : '/appointments/me');
      this.items = [...items].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
      this.error = undefined;
    } catch (err) {
      this.error = errorMessage(err);
    } finally {
      this.loading = false;
    }
  }

  private async cancel(appointment: Appointment) {
    if (!confirm(`Cancel the appointment on ${formatLongDate(appointment.start)} at ${formatTime(appointment.start)}?`)) return;
    try {
      await api(this.session, `/appointments/${appointment.id}/cancel`, { method: 'PATCH' });
      toast('Appointment cancelled');
      emit(EVENTS.appointmentsChanged, { appointmentId: appointment.id });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  /** The .ics file is generated by the "calendar" FaaS function (Azure Functions) behind the gateway. */
  private async downloadCalendar(appointment: Appointment) {
    try {
      const response = await apiFetch(this.session, `/appointments/${appointment.id}/calendar.ics`, { accept: 'text/calendar' });
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `appointment-${appointment.id}.ics`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast('Your calendar file is ready.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  /** Who is shown on the card: the doctor for patients, the patient for doctors and admins. */
  private person(a: Appointment) {
    if (this.userRole === 'PATIENT') return { name: a.doctor.name, detail: a.doctor.specialty };
    if (this.userRole === 'DOCTOR') return { name: a.patient.name, detail: 'Patient' };
    return { name: a.patient.name, detail: `with ${a.doctor.name} · ${a.doctor.specialty}` };
  }

  private status(a: Appointment) {
    if (a.status === 'CANCELLED') return html`<span class="pill pill-danger">${icon('x')} Cancelled</span>`;
    if (isUpcoming(a)) return html`<span class="pill pill-primary"><span class="dot"></span>Upcoming</span>`;
    return html`<span class="pill">${icon('check')} Completed</span>`;
  }

  private renderItem(a: Appointment) {
    const parts = dateParts(a.start);
    const person = this.person(a);
    const upcoming = isUpcoming(a);
    const state = a.status === 'CANCELLED' ? 'cancelled' : upcoming ? '' : 'past';
    return html`<li class="item ${state}">
      <div class="date-block"><span>${parts.month}</span><strong>${parts.day}</strong><small>${parts.weekday}</small></div>
      <div class="details">
        <div class="meta"><span class="time">${icon('clock')} ${formatTime(a.start)} – ${formatTime(a.end)}</span>${this.status(a)}</div>
        <div class="person">
          <span class="avatar avatar-sm" aria-hidden="true">${initials(person.name)}</span>
          <div><strong>${person.name}</strong><small>${person.detail}</small></div>
        </div>
        ${a.reason ? html`<p class="reason" title=${a.reason}>“${a.reason}”</p>` : nothing}
      </div>
      <div class="actions">
        ${a.status === 'BOOKED'
          ? html`<button class="btn btn-secondary btn-sm" type="button" title="Download calendar invitation" @click=${() => this.downloadCalendar(a)}>${icon('download')} Calendar</button>`
          : nothing}
        ${upcoming ? html`<button class="btn btn-danger btn-sm" type="button" @click=${() => this.cancel(a)}>${icon('x')} Cancel</button>` : nothing}
      </div>
    </li>`;
  }

  private renderEmpty() {
    if (this.loading && this.items.length === 0) return html`<div class="list"><div class="skeleton"></div><div class="skeleton"></div></div>`;
    const text = {
      upcoming: this.userRole === 'PATIENT' ? 'Book a visit above and it will show up here.' : 'New bookings appear here in real time.',
      past: 'Completed appointments will be listed here.',
      cancelled: 'Nothing was cancelled.',
      all: 'No appointments yet.',
    }[this.filter];
    return html`<div class="empty">${icon('inbox')}<strong>No ${this.filter === 'all' ? '' : FILTER_LABELS[this.filter].toLowerCase()} appointments</strong><span>${text}</span></div>`;
  }

  render() {
    const visible = this.items.filter(MATCHES[this.filter]);
    const title = this.userRole === 'ADMIN' ? 'All appointments' : this.userRole === 'DOCTOR' ? 'My schedule' : 'My appointments';
    return html`
      <section class="card">
        <header class="card-header">
          <div class="card-title">
            <span class="icon-tile">${icon('users')}</span>
            <h2>${title}</h2>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" title="Refresh" aria-label="Refresh appointments" ?disabled=${this.loading} @click=${this.load}>${icon('refresh')}</button>
        </header>

        <div class="segmented" role="group" aria-label="Filter appointments">
          ${(Object.keys(FILTER_LABELS) as Filter[]).map(
            (f) => html`<button type="button" aria-pressed=${this.filter === f} @click=${() => (this.filter = f)}>
              ${FILTER_LABELS[f]}<span class="count">${this.items.filter(MATCHES[f]).length}</span>
            </button>`,
          )}
        </div>

        ${this.error ? html`<div class="alert">${icon('alert')} ${this.error}</div>` : nothing}
        ${visible.length ? html`<ul class="list">${visible.map((a) => this.renderItem(a))}</ul>` : this.renderEmpty()}
      </section>
    `;
  }
}

if (!customElements.get('clinic-appointments')) customElements.define('clinic-appointments', ClinicAppointments);
