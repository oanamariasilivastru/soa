import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import componentsCss from '../../shared/components.css';
import type { MicroFrontendElement, Session } from '../../shared/contracts';
import { AdminApp } from './admin-app';

const adminCss = `
.admin { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.4rem; }
.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 1.75rem; }
.panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.85rem; align-content: start; }
.kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 1rem 0; background: var(--surface-2); border-radius: var(--radius); }
.kpi { display: grid; gap: 0.35rem; align-content: space-between; padding: 0 clamp(0.6rem, 2vw, 1.5rem); }
.kpi + .kpi { border-left: 1px solid var(--border); }
.kpi dt { font-size: 0.84rem; color: var(--muted); }
.kpi dd { margin: 0; font-size: 1.75rem; font-weight: 650; line-height: 1.15; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.kpi-skeleton { height: 3.6rem; }
.bars { display: grid; gap: 0.7rem; margin: 0; padding: 0; list-style: none; }
.bar-row { display: grid; gap: 0.35rem; }
.bar-label { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.35rem; font-size: 0.84rem; overflow-wrap: anywhere; }
.bar-label span { color: var(--muted); font-variant-numeric: tabular-nums; }
.bar-track { display: flex; height: 0.45rem; overflow: hidden; background: var(--surface-3); border-radius: 999px; }
.bar-booked { background: var(--primary); }
.bar-cancelled { background: color-mix(in srgb, var(--danger) 55%, transparent); }
.columns { display: flex; align-items: stretch; gap: 0.45rem; height: 7.5rem; overflow-x: auto; scrollbar-width: thin; }
.column { display: grid; flex: 1 0 2.5rem; grid-template-rows: auto 1fr auto; justify-items: center; gap: 0.3rem; }
.column strong { font-size: 0.78rem; }
.column small { font-size: 0.73rem; color: var(--muted); white-space: nowrap; }
.column-track { display: flex; align-items: flex-end; width: min(100%, 2.2rem); height: 100%; }
.column-bar { width: 100%; min-height: 4px; background: var(--primary); border-radius: 6px 6px 2px 2px; }
.activity, .doctor-list { display: grid; margin: 0; padding: 0; list-style: none; }
.activity { gap: 0.65rem; }
.activity li { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; color: var(--text-2); font-size: 0.86rem; overflow-wrap: anywhere; }
.activity time { color: var(--muted); font-size: 0.78rem; white-space: nowrap; }
.doctor-form { display: grid; gap: 1rem; padding-bottom: 1.4rem; border-bottom: 1px solid var(--border); }
.doctor-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 0.8rem; overflow-wrap: anywhere; }
.doctor-row + .doctor-row { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--border); }
.doctor-row strong { display: block; font-size: 0.92rem; font-weight: 600; }
.doctor-row small { display: block; margin-top: 0.2rem; font-size: 0.82rem; color: var(--muted); }
.form-actions { display: flex; justify-content: flex-end; }
@media (max-width: 490px) {
  .admin { gap: 1rem; }
  .kpi dt { font-size: 0.76rem; }
  .kpi dd { font-size: 1.4rem; }
  .activity li { flex-direction: column; gap: 0.1rem; }
}
`;

/**
 * <clinic-admin> – the React micro frontend exposed as a standard custom element, so the shell
 * mounts it exactly like the Lit ones (framework-agnostic composition).
 */
class ClinicAdminElement extends HTMLElement implements MicroFrontendElement {
  private root?: Root;
  private currentSession?: Session;

  set session(value: Session | undefined) {
    this.currentSession = value;
    this.renderApp();
  }

  get session(): Session | undefined {
    return this.currentSession;
  }

  connectedCallback() {
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(componentsCss + adminCss);
    shadow.adoptedStyleSheets = [sheet];
    const container = document.createElement('div');
    shadow.replaceChildren(container);
    this.root = createRoot(container);
    this.renderApp();
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = undefined;
  }

  private renderApp() {
    if (!this.root || !this.currentSession) return;
    this.root.render(
      <StrictMode>
        <AdminApp session={this.currentSession} />
      </StrictMode>,
    );
  }
}

if (!customElements.get('clinic-admin')) customElements.define('clinic-admin', ClinicAdminElement);
