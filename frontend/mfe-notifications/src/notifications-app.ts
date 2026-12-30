import { LitElement, css, html, nothing, svg, unsafeCSS } from 'lit';
import { api, errorMessage, toast } from '../../shared/api';
import componentsCss from '../../shared/components.css';
import { EVENTS, on, type Notification, type Session } from '../../shared/contracts';
import { relativeTime } from '../../shared/format';
import { ICONS, type IconName } from '../../shared/icons';

const icon = (name: IconName) =>
  html`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name].map((d) => svg`<path d=${d}></path>`)}</svg>`;

const TYPES: Record<string, { icon: IconName; tone: string }> = {
  APPOINTMENT_BOOKED: { icon: 'calendar', tone: 'tone-primary' },
  APPOINTMENT_CONFIRMED: { icon: 'check', tone: 'tone-success' },
  APPOINTMENT_CANCELLED: { icon: 'x', tone: 'tone-danger' },
  APPOINTMENT_REMINDER: { icon: 'clock', tone: 'tone-warning' },
};

/** <clinic-notifications> – history (REST) + live server-side notifications (WebSocket, via the shell). */
export class ClinicNotifications extends LitElement {
  static properties = {
    session: { attribute: false },
    items: { state: true },
    connected: { state: true },
    error: { state: true },
  };

  static styles = [
    unsafeCSS(componentsCss),
    css`
      .list { max-height: clamp(14rem, 100svh - 19rem, 34rem); margin: -0.75rem 0; padding: 0; overflow-y: auto; list-style: none; scrollbar-width: thin; }
      li + li { border-top: 1px solid var(--border); }
      .item { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 0.7rem; width: 100%; padding: 0.9rem 0; color: inherit; text-align: left; background: transparent; border: 0; }
      .item:focus-visible { outline-offset: -2px; }
      .item.unread { cursor: pointer; }
      .item.unread:hover .title { color: var(--primary); }
      .item.unread .title::after { content: ""; display: inline-block; margin-left: 0.5rem; width: 0.45rem; height: 0.45rem; background: var(--primary); border-radius: 50%; vertical-align: middle; }
      .type-icon { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; border-radius: 50%; }
      .title { display: block; font-size: 0.9rem; font-weight: 600; }
      .message { display: block; margin-top: 0.22rem; font-size: 0.85rem; color: var(--text-2); overflow-wrap: anywhere; }
      .time { display: block; margin-top: 0.36rem; font-size: 0.76rem; color: var(--muted); }
    `,
  ];

  declare session?: Session;
  declare items: Notification[];
  declare connected?: boolean;
  declare error?: string;

  private unsubscribe: (() => void)[] = [];
  private clock?: ReturnType<typeof setInterval>;

  constructor() {
    super();
    this.items = [];
  }

  connectedCallback() {
    super.connectedCallback();
    this.unsubscribe = [
      on(EVENTS.notification, (n) => {
        if (!this.items.some((i) => i.id === n.id)) this.items = [n, ...this.items];
      }),
      on(EVENTS.realtime, ({ connected }) => {
        this.connected = connected;
      }),
    ];
    // Keeps the "x min ago" labels fresh.
    this.clock = setInterval(() => this.requestUpdate(), 30_000);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribe.forEach((off) => off());
    clearInterval(this.clock);
  }

  private async load() {
    try {
      const history = await api<Notification[]>(this.session, '/notifications/me');
      const live = this.items.filter((n) => !history.some((h) => h.id === n.id));
      this.items = [...live, ...history];
      this.error = undefined;
    } catch (err) {
      this.error = errorMessage(err);
    }
  }

  private async markRead(n: Notification) {
    if (n.read) return;
    try {
      await api(this.session, `/notifications/${n.id}/read`, { method: 'PATCH' });
      this.items = this.items.map((i) => (i.id === n.id ? { ...i, read: true } : i));
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  private async markAllRead() {
    await Promise.all(this.items.filter((n) => !n.read).map((n) => this.markRead(n)));
  }

  render() {
    const unread = this.items.filter((n) => !n.read).length;
    return html`
      <section class="card">
        <header class="card-header">
          <div class="card-title">
            <span class="icon-tile">${icon('bell')}</span>
            <h2>Notifications</h2>
          </div>
          ${unread ? html`<span class="pill pill-primary">${unread} new</span>` : nothing}
        </header>

        ${this.connected === false ? html`<p class="hint" role="status">Automatic updates are paused.</p>` : nothing}
        ${this.error ? html`<div class="alert">${icon('alert')} ${this.error}</div>` : nothing}
        ${this.items.length
          ? html`<ul class="list">
              ${this.items.map((n) => {
                const type = TYPES[n.type] ?? { icon: 'bell' as IconName, tone: 'tone-neutral' };
                return html`<li>
                  <button type="button" class="item ${n.read ? '' : 'unread'}" ?disabled=${n.read} title=${n.read ? '' : 'Mark as read'} @click=${() => this.markRead(n)}>
                    <span class="type-icon ${type.tone}">${icon(type.icon)}</span>
                    <span>
                      <span class="title">${n.title}</span>
                      <span class="message">${n.message}</span>
                      <span class="time">${relativeTime(n.createdAt)}</span>
                    </span>
                  </button>
                </li>`;
              })}
            </ul>`
          : !this.error ? html`<div class="empty">${icon('check')}<strong>You're all caught up</strong><span>New notifications will appear here.</span></div>` : nothing}
        ${unread > 1 ? html`<button class="btn btn-ghost btn-sm" type="button" @click=${this.markAllRead}>${icon('check')} Mark all as read</button>` : nothing}
      </section>
    `;
  }
}

if (!customElements.get('clinic-notifications')) customElements.define('clinic-notifications', ClinicNotifications);
