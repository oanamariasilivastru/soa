import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import { ApiError, api, errorMessage, toast } from '../../shared/api';
import componentsCss from '../../shared/components.css';
import { EVENTS, emit, on, type Appointment, type DaySlots, type Doctor, type Session, type Slot } from '../../shared/contracts';
import { dayInfo, formatLongDate, formatTime, formatWorkingDays, hourOf, initials, localDate } from '../../shared/format';
import { ICONS, type IconName } from '../../shared/icons';

const DAY_MS = 86_400_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Network error or 502/503/504: the request may still have been processed by the server. */
const isUncertain = (err: unknown) => !(err instanceof ApiError) || err.status >= 502;
const icon = (name: IconName) =>
  html`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name].map((d) => svg`<path d=${d}></path>`)}</svg>`;

/** <clinic-booking> – patients pick a doctor, a day and a free slot, then book it. */
export class ClinicBooking extends LitElement {
  static properties = {
    session: { attribute: false },
    doctors: { state: true },
    specialty: { state: true },
    doctorId: { state: true },
    date: { state: true },
    day: { state: true },
    selected: { state: true },
    reason: { state: true },
    busy: { state: true },
    loading: { state: true },
    error: { state: true },
  };

  static styles = [
    unsafeCSS(componentsCss),
    css`
      .step { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }
      .step-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem; }
      .step-head h3 { margin: 0; font-size: 0.98rem; font-weight: 650; }
      .doctor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: 0.65rem; }
      .doctor { container-type: inline-size; display: flex; align-items: center; gap: 0.65rem; padding: 0.9rem 0.75rem; color: inherit; text-align: left; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; }
      .doctor:hover, .doctor.selected { border-color: var(--primary); }
      .doctor.selected { background: var(--primary-soft); }
      .doctor.selected .avatar { color: var(--primary-contrast); background: var(--primary); }
      .doctor.selected .icon { width: 1rem; height: 1rem; }
      @container (max-width: 11.5rem) {
        .doctor .avatar { display: none; }
      }
      .doctor-info { display: grid; gap: 0.12rem; min-width: 0; overflow-wrap: anywhere; }
      .doctor-info strong { font-size: 0.9rem; font-weight: 600; }
      .doctor-info small { font-size: 0.82rem; color: var(--muted); }
      .doctor-details { margin: 0; font-size: 0.85rem; color: var(--muted); overflow-wrap: anywhere; }
      .doctor-details strong { font-weight: 600; color: var(--text-2); }
      .days { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(2.9rem, 1fr); gap: 0.3rem; overflow-x: auto; padding-bottom: 0.35rem; scrollbar-width: thin; }
      .day { display: grid; justify-items: center; gap: 0.12rem; padding: 0.55rem 0.2rem; color: var(--text); background: var(--surface-2); border: none; border-radius: var(--radius-sm); cursor: pointer; }
      .day:focus-visible { outline-offset: -2px; }
      .day strong { font-size: 1.1rem; line-height: 1.2; }
      .day span, .day small { font-size: 0.74rem; color: var(--muted); }
      .day:hover:not(:disabled):not(.selected) { background: var(--primary-soft); }
      .day.selected { color: var(--primary-contrast); background: var(--primary); }
      .day.selected span, .day.selected small { color: inherit; }
      .day:disabled { cursor: not-allowed; opacity: 0.48; background: transparent; }
      .date-input { width: auto; padding: 0.35rem 0.6rem; font-size: 0.86rem; }
      .slot-groups { display: grid; gap: 0.9rem; }
      .slot-group { display: grid; gap: 0.5rem; }
      .slots, .skeletons { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.3rem, 1fr)); gap: 0.5rem; }
      .slot { padding: 0.55rem 0; font-size: 0.9rem; font-weight: 550; font-variant-numeric: tabular-nums; color: var(--text-2); background: var(--surface); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); cursor: pointer; }
      .slot:hover:not(:disabled):not(.selected) { color: var(--primary); background: var(--primary-soft); border-color: var(--primary); }
      .slot.selected { color: var(--primary-contrast); background: var(--primary); border-color: var(--primary); }
      .slot:disabled { cursor: not-allowed; color: var(--muted); text-decoration: line-through; background: var(--surface-2); border-color: transparent; }
      .booking-footer { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 1rem; padding-top: 1.1rem; border-top: 1px solid var(--border); }
      .summary { display: grid; justify-items: end; gap: 0.5rem; max-width: 20rem; }
      .summary-text { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.85rem; color: var(--text-2); overflow-wrap: anywhere; }
      @media (max-width: 640px) {
        .booking-footer { grid-template-columns: 1fr; }
        .summary { justify-items: stretch; max-width: none; }
        .days { grid-auto-columns: 3.2rem; }
      }
      @media (max-width: 520px) {
        .chips { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; }
        .chip { padding-inline: 0.4rem; overflow-wrap: anywhere; }
      }
    `,
  ];

  declare session?: Session;
  declare doctors: Doctor[];
  declare specialty: string;
  declare doctorId: string;
  declare date: string;
  declare day?: DaySlots;
  declare selected?: string;
  declare reason: string;
  declare busy: boolean;
  declare loading: boolean;
  declare error?: string;

  private unsubscribe: (() => void)[] = [];
  private request = 0;

  constructor() {
    super();
    this.doctors = [];
    this.specialty = '';
    this.doctorId = '';
    this.date = localDate(new Date(Date.now() + DAY_MS));
    this.reason = '';
    this.busy = false;
    this.loading = false;
  }

  connectedCallback() {
    super.connectedCallback();
    // Another MFE (or the server, via the shell's WebSocket) changed appointments -> refresh availability.
    this.unsubscribe = [on(EVENTS.notification, () => void this.loadSlots()), on(EVENTS.appointmentsChanged, () => void this.loadSlots())];
    void this.init();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribe.forEach((off) => off());
  }

  private get doctor() {
    return this.doctors.find((d) => d.id === this.doctorId);
  }

  private get visibleDoctors() {
    return this.doctors.filter((d) => !this.specialty || d.specialty === this.specialty);
  }

  /** Today + the next 13 days, flagged with whether the selected doctor works that day. */
  private get nextDays() {
    const doctor = this.doctor;
    return Array.from({ length: 14 }, (_, i) => {
      const date = localDate(new Date(Date.now() + i * DAY_MS));
      const info = dayInfo(date);
      return { date, ...info, works: !doctor || doctor.schedule.workingDays.includes(info.isoWeekday) };
    });
  }

  private async init() {
    try {
      this.doctors = await api<Doctor[]>(this.session, '/doctors');
      this.doctorId = this.doctors[0]?.id ?? '';
      this.moveToWorkingDay();
      await this.loadSlots();
    } catch (err) {
      this.error = errorMessage(err);
    }
  }

  /** Keeps the chosen day on a day the selected doctor actually works. */
  private moveToWorkingDay() {
    const doctor = this.doctor;
    if (!doctor || doctor.schedule.workingDays.includes(dayInfo(this.date).isoWeekday)) return;
    const next = this.nextDays.slice(1).find((d) => d.works);
    if (next) this.date = next.date;
  }

  private pickSpecialty(specialty: string) {
    this.specialty = specialty;
    if (!this.visibleDoctors.some((d) => d.id === this.doctorId)) this.doctorId = this.visibleDoctors[0]?.id ?? '';
    this.moveToWorkingDay();
    void this.loadSlots();
  }

  private pickDoctor(id: string) {
    this.doctorId = id;
    this.moveToWorkingDay();
    void this.loadSlots();
  }

  private pickDate(date: string) {
    this.date = date;
    void this.loadSlots();
  }

  private async loadSlots() {
    if (!this.doctorId || !this.date) return;
    const request = ++this.request;
    this.selected = undefined;
    this.loading = true;
    try {
      // Composed by the web server from doctors-service (schedule) + appointments-service (bookings).
      const day = await api<DaySlots>(this.session, `/doctors/${this.doctorId}/slots?date=${this.date}`);
      if (request !== this.request) return;
      this.day = day;
      this.error = undefined;
    } catch (err) {
      if (request !== this.request) return;
      this.day = undefined;
      this.error = errorMessage(err);
    } finally {
      if (request === this.request) this.loading = false;
    }
  }

  private async book() {
    const start = this.selected;
    if (!start) return;
    const { doctorId, reason } = this;
    this.busy = true;
    try {
      let appointment: Appointment;
      try {
        appointment = await api<Appointment>(this.session, '/appointments', { method: 'POST', body: { doctorId, start, reason } });
      } catch (err) {
        const saved = isUncertain(err) ? await this.findBooking(doctorId, start) : undefined;
        if (!saved) throw err;
        appointment = saved;
      }
      toast(`Booked: ${appointment.doctor.name}, ${formatLongDate(appointment.start)} at ${formatTime(appointment.start)}`);
      this.reason = '';
      emit(EVENTS.appointmentsChanged, { appointmentId: appointment.id });
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      this.busy = false;
      void this.loadSlots();
    }
  }

  /**
   * A timeout doesn't mean the booking failed: appointments-service may have saved it after the
   * gateway gave up waiting. Look for it in the patient's appointments before reporting an error.
   */
  private async findBooking(doctorId: string, start: string): Promise<Appointment | undefined> {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await sleep(1500);
      try {
        const mine = await api<Appointment[]>(this.session, '/appointments/me?status=BOOKED');
        const saved = mine.find((a) => a.doctor.id === doctorId && Date.parse(a.start) === Date.parse(start));
        if (saved) return saved;
      } catch {
        // the original error is reported if the booking can't be found
      }
    }
    return undefined;
  }

  private renderDoctor(d: Doctor) {
    const selected = d.id === this.doctorId;
    return html`<button type="button" class="doctor ${selected ? 'selected' : ''}" aria-pressed=${selected} @click=${() => this.pickDoctor(d.id)}>
      <span class="avatar avatar-sm" aria-hidden="true">${selected ? icon('check') : initials(d.name)}</span>
      <span class="doctor-info">
        <strong>${d.name}</strong>
        <small>${d.specialty}</small>
      </span>
    </button>`;
  }

  private renderSlotButtons(slots: Slot[]) {
    return html`<div class="slots">
      ${slots.map(
        (slot) => html`<button
          type="button"
          class="slot ${slot.start === this.selected ? 'selected' : ''}"
          aria-pressed=${slot.start === this.selected}
          ?disabled=${!slot.available}
          title=${slot.available ? 'Available' : 'Already booked'}
          @click=${() => (this.selected = slot.start)}
        >
          ${formatTime(slot.start)}
        </button>`,
      )}
    </div>`;
  }

  private renderSlots() {
    if (this.error) return html`<div class="alert">${icon('alert')} ${this.error}</div>`;
    if (this.loading && !this.day) return html`<div class="skeletons">${Array.from({ length: 8 }, () => html`<div class="skeleton"></div>`)}</div>`;
    const slots = this.day?.slots ?? [];
    if (slots.length === 0) {
      return html`<div class="empty">${icon('calendar')}<strong>No free times on this day</strong><span>The doctor doesn't work then, or the day is over. Pick another day.</span></div>`;
    }
    const morning = slots.filter((s) => hourOf(s.start) < 12);
    const afternoon = slots.filter((s) => hourOf(s.start) >= 12);
    return html`<div class="slot-groups">
      ${morning.length ? html`<div class="slot-group"><p class="section-label">Morning</p>${this.renderSlotButtons(morning)}</div>` : nothing}
      ${afternoon.length ? html`<div class="slot-group"><p class="section-label">Afternoon</p>${this.renderSlotButtons(afternoon)}</div>` : nothing}
    </div>`;
  }

  render() {
    const doctor = this.doctor;
    const specialties = [...new Set(this.doctors.map((d) => d.specialty))].sort();
    const free = this.day?.slots.filter((s) => s.available).length ?? 0;
    return html`
      <section class="card">
        <header class="card-header">
          <div class="card-title">
            <span class="icon-tile">${icon('calendar')}</span>
            <h2>Book an appointment</h2>
          </div>
        </header>

        <div class="step">
          <div class="step-head">
            <h3>Doctor</h3>
            <div class="chips">
              ${['', ...specialties].map(
                (s) => html`<button type="button" class="chip" aria-pressed=${this.specialty === s} @click=${() => this.pickSpecialty(s)}>${s || 'All'}</button>`,
              )}
            </div>
          </div>
          <div class="doctor-grid">${this.visibleDoctors.map((d) => this.renderDoctor(d))}</div>
          ${doctor ? html`<p class="doctor-details">
            <strong>${formatWorkingDays(doctor.schedule.workingDays)} · ${doctor.schedule.dayStart}–${doctor.schedule.dayEnd}</strong>
            ${doctor.bio ? html`<br>${doctor.bio}` : nothing}
          </p>` : nothing}
        </div>

        <div class="step">
          <div class="step-head">
            <h3>Date</h3>
            <input
              class="date-input"
              type="date"
              aria-label="Another date"
              .value=${this.date}
              min=${localDate(new Date())}
              max=${localDate(new Date(Date.now() + 60 * DAY_MS))}
              @change=${(e: Event) => this.pickDate((e.target as HTMLInputElement).value)}
            />
          </div>
          <div class="days">
            ${this.nextDays.map(
              (d) => html`<button type="button" class="day ${d.date === this.date ? 'selected' : ''}" aria-pressed=${d.date === this.date} ?disabled=${!d.works} title=${d.works ? d.date : 'Day off'} @click=${() => this.pickDate(d.date)}>
                <span>${d.weekday}</span><strong>${d.day}</strong><small>${d.month}</small>
              </button>`,
            )}
          </div>
        </div>

        <div class="step">
          <div class="step-head">
            <h3>Time</h3>
            ${this.day?.slots.length ? html`<span class="hint">${free} available</span>` : nothing}
          </div>
          ${this.renderSlots()}
        </div>

        <footer class="booking-footer">
          <label class="field">
            <span>Reason for the visit <span class="optional">(optional)</span></span>
            <input maxlength="500" placeholder="e.g. annual check-up" .value=${this.reason} @input=${(e: Event) => (this.reason = (e.target as HTMLInputElement).value)} />
          </label>
          <div class="summary">
            ${this.selected && doctor
              ? html`<span class="summary-text">${icon('clock')} ${formatLongDate(this.selected)} · ${formatTime(this.selected)} · ${doctor.name}</span>`
              : nothing}
            <button class="btn btn-primary" type="button" ?disabled=${!this.selected || this.busy} @click=${this.book}>
              ${this.busy ? 'Booking…' : 'Confirm booking'}
            </button>
          </div>
        </footer>
      </section>
    `;
  }
}

if (!customElements.get('clinic-booking')) customElements.define('clinic-booking', ClinicBooking);
