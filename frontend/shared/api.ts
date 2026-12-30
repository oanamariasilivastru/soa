import { EVENTS, emit, type Session } from './contracts';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  accept?: string;
}

const retryMessage = 'Something went wrong. Please try again in a moment.';

async function responseMessage(response: Response, signedIn: boolean): Promise<string> {
  if (response.status === 401) return signedIn ? 'Your session expired. Please log in again.' : 'Incorrect email or password.';
  if (response.status === 403) return 'You don’t have permission to do that.';
  if (response.status === 429) return 'Please wait a minute before trying again.';
  if (response.status >= 500 || !response.headers.get('content-type')?.includes('application/json')) return retryMessage;

  const { error } = await response.json() as { error?: { message?: string; details?: { path: string; message: string }[] } };
  const issue = error?.details?.[0];
  if (issue?.path === 'password') return 'Use at least 8 characters, including a letter and a number.';
  if (issue?.path === 'email') return 'Enter a valid email address.';
  if (issue?.path?.startsWith('schedule')) return 'Check the working days, hours and appointment length.';
  return issue?.message ?? error?.message ?? retryMessage;
}

/** Calls the REST API through nginx -> gateway with the session's bearer token. */
export async function apiFetch(session: Session | undefined, path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { Accept: options.accept ?? 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.token}`;

  const response = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    if (response.status === 401 && session) emit(EVENTS.unauthorized, {});
    throw new ApiError(response.status, await responseMessage(response, Boolean(session)));
  }
  return response;
}

export async function api<T>(session: Session | undefined, path: string, options: RequestOptions = {}): Promise<T> {
  const response = await apiFetch(session, path, options);
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function toast(message: string, kind: 'info' | 'error' | 'live' = 'info'): void {
  emit(EVENTS.toast, { message, kind });
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  console.error('Could not complete the request', err);
  return retryMessage;
}
