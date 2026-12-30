import { io, type Socket } from 'socket.io-client';
import { api, errorMessage, toast } from '../../shared/api';
import { EVENTS, emit, on, type MicroFrontendElement, type Notification, type ReportSummary, type Role, type Session, type User } from '../../shared/contracts';
import { formatToday, greeting, initials } from '../../shared/format';
import { ICONS, type IconName } from '../../shared/icons';

interface ManifestEntry {
  name: string;
  url: string;
  element: string;
  roles: Role[];
  slot: 'main' | 'side';
}

const SESSION_KEY = 'clinic.session';
const ROLE_LABEL: Record<Role, string> = {
  PATIENT: 'Patient',
  DOCTOR: 'Doctor',
  ADMIN: 'Administrator',
};

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const loginForm = $<HTMLFormElement>('#login-form');
const registerForm = $<HTMLFormElement>('#register-form');

let session: Session | null = readSession();
let socket: Socket | null = null;
// Last known WebSocket state, replayed to micro frontends mounted after it changed.
let connected: boolean | undefined;

function readSession(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
}

function writeSession(value: Session | null) {
  session = value;
  if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
  else sessionStorage.removeItem(SESSION_KEY);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function icon(name: IconName, className = 'icon'): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [key, value] of Object.entries({ class: className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(key, value);
  }
  for (const d of ICONS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// ---------------------------------------------------------------- toasts

function showToast(message: string, kind = 'info') {
  const iconName: IconName = kind === 'error' ? 'alert' : kind === 'live' ? 'bell' : 'check';
  const badge = el('span', 'toast-icon');
  badge.append(icon(iconName));
  const close = el('button', 'toast-close');
  close.type = 'button';
  close.title = 'Dismiss';
  close.append(icon('x'));
  const node = el('div', `toast ${kind}`);
  node.append(badge, el('p', '', message), close);

  const dismiss = () => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 200);
  };
  close.addEventListener('click', dismiss);
  $('#toasts').append(node);
  setTimeout(dismiss, 6000);
}

// ---------------------------------------------------------------- theme

function setTheme(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
  $('#theme-toggle').setAttribute('aria-pressed', String(theme === 'dark'));
  try {
    localStorage.setItem('clinic.theme', theme);
  } catch (err) {
    console.warn('Could not save the theme preference', err);
  }
}

// ---------------------------------------------------------------- session

function showForm(form: HTMLFormElement) {
  loginForm.hidden = form !== loginForm;
  registerForm.hidden = form !== registerForm;
  form.querySelector('.form-error')!.textContent = '';
  form.querySelector('input')!.focus();
}

async function login(email: string, password: string) {
  const result = await api<{ accessToken: string; user: User }>(undefined, '/auth/login', { method: 'POST', body: { email, password } });
  writeSession({ token: result.accessToken, user: result.user });
  loginForm.reset();
  registerForm.reset();
  await enterApp();
}

function logout(message?: string) {
  socket?.disconnect();
  socket = null;
  writeSession(null);
  $('#slot-main').replaceChildren();
  $('#slot-side').replaceChildren();
  $('#toasts').replaceChildren();
  document.body.classList.remove('signed-in');
  showForm(loginForm);
  setConnected(false);
  if (message) showToast(message, 'error');
}

function displayName(user: User): string {
  if (user.role === 'ADMIN') return 'Admin';
  const words = user.name.split(/\s+/);
  return /^Dr\.?$/i.test(words[0] ?? '') ? `Dr. ${words[words.length - 1]}` : (words[0] ?? user.name);
}

async function enterApp() {
  const user = session!.user;
  document.body.classList.add('signed-in');
  $('#user-avatar').textContent = initials(user.name);
  $('#user-name').textContent = user.name;
  $('#user-role').textContent = ROLE_LABEL[user.role];
  $('#today').textContent = formatToday();
  $('#greeting').textContent = `${greeting()}, ${displayName(user)}`;

  connectRealtime();
  await mountMicroFrontends();
}

// ---------------------------------------------------------------- micro frontend composition

async function loadManifest(): Promise<ManifestEntry[]> {
  const response = await fetch('/mfe-manifest.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`manifest: HTTP ${response.status}`);
  return ((await response.json()) as { microfrontends: ManifestEntry[] }).microfrontends;
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms))]);
}

/** Loads one micro frontend (its own bundle, served by its own container) and mounts its custom element. */
async function mount(host: HTMLElement, mfe: ManifestEntry, attempt = 0) {
  try {
    const url = attempt === 0 ? mfe.url : `${mfe.url}?retry=${Date.now()}`;
    await withTimeout(import(/* @vite-ignore */ url), 8000, `loading ${mfe.name}`);
    await withTimeout(customElements.whenDefined(mfe.element), 3000, `<${mfe.element}>`);
    if (!session || !host.isConnected) return;
    const element = document.createElement(mfe.element) as MicroFrontendElement;
    element.session = session;
    host.replaceChildren(element);
    if (connected !== undefined) emit(EVENTS.realtime, { connected });
  } catch (err) {
    console.error(`Could not load ${mfe.name}`, err);
    const title = el('h2');
    title.append(icon('alert'), document.createTextNode('This section is temporarily unavailable.'));
    const retry = el('button', 'btn btn-secondary btn-sm');
    retry.type = 'button';
    retry.append(icon('refresh'), document.createTextNode('Retry'));
    retry.addEventListener('click', () => void mount(host, mfe, attempt + 1));
    const card = el('div', 'mfe-fallback');
    card.append(title, retry);
    host.replaceChildren(card);
  }
}

async function mountMicroFrontends() {
  const slots = { main: $('#slot-main'), side: $('#slot-side') };
  slots.main.replaceChildren();
  slots.side.replaceChildren();

  let manifest: ManifestEntry[];
  try {
    manifest = await loadManifest();
  } catch (err) {
    console.error('Could not load the micro frontend manifest', err);
    showToast('Could not load your dashboard. Please refresh the page.', 'error');
    return;
  }

  if (!session) return;
  const role = session.user.role;
  await Promise.all(
    manifest
      .filter((mfe) => mfe.roles.includes(role))
      .map((mfe) => {
        const host = el('div', 'mfe-host');
        slots[mfe.slot].append(host); // placeholder keeps the manifest order while bundles load in parallel
        return mount(host, mfe);
      }),
  );
}

// ---------------------------------------------------------------- real time (one WebSocket for all MFEs)

function setConnected(value: boolean) {
  connected = value;
  emit(EVENTS.realtime, { connected });
}

function connectRealtime() {
  socket?.disconnect();
  connected = undefined;
  // WebSocket transport only: works behind the round-robin load balancer without sticky sessions.
  const s = io({ transports: ['websocket'], auth: { token: session!.token } });
  socket = s;

  s.on('welcome', () => setConnected(true));
  s.on('notification', (n: Notification) => {
    showToast(n.message, 'live');
    emit(EVENTS.notification, n);
  });
  s.on('stats', (summary: ReportSummary) => emit(EVENTS.stats, summary));
  s.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') logout('Your session expired, please log in again');
    else setConnected(false);
  });
  s.on('connect_error', (err) => {
    if (err.message === 'unauthorized') logout('Your session expired, please log in again');
    else setConnected(false);
  });
}

// ---------------------------------------------------------------- wiring

on(EVENTS.toast, ({ message, kind }) => showToast(message, kind));
on(EVENTS.unauthorized, () => logout('Your session expired, please log in again'));

$('#show-register').addEventListener('click', () => showForm(registerForm));
$('#show-login').addEventListener('click', () => showForm(loginForm));

for (const form of [loginForm, registerForm]) {
  const password = form.querySelector<HTMLInputElement>('input[name=password]')!;
  const toggle = form.querySelector<HTMLButtonElement>('.password-toggle')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const error = form.querySelector('.form-error')!;

  const showPassword = (visible: boolean) => {
    password.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    toggle.replaceChildren(icon(visible ? 'eyeOff' : 'eye'));
  };
  showPassword(false);
  toggle.addEventListener('click', () => showPassword(password.type === 'password'));
  form.addEventListener('reset', () => showPassword(false));
  form.addEventListener('input', () => { error.textContent = ''; });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const credentials = { email: String(data.get('email')), password: String(data.get('password')) };
    submit.disabled = true;
    error.textContent = '';
    try {
      if (form === registerForm) {
        await api(undefined, '/auth/register', { method: 'POST', body: { name: data.get('name'), ...credentials } });
      }
      await login(credentials.email, credentials.password);
      if (form === registerForm) toast('Account created — welcome!');
    } catch (err) {
      error.textContent = errorMessage(err);
    } finally {
      submit.disabled = false;
    }
  });
}

$('#logout').addEventListener('click', () => logout());
$('#theme-toggle').setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'));
$('#theme-toggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

if (session) void enterApp();
