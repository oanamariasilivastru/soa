import { HttpError } from '@clinic/shared/http';
import type { ClinicClient } from '../application/workflows.js';
import type { GatewayConfig } from '../config.js';
import { callService, callServiceRaw, type RequestContext } from './upstream.js';

export function createClinicClient(services: GatewayConfig['services'], ctx: RequestContext): ClinicClient {
  const { auth, doctors, appointments, functions } = services;
  return {
    schedule: (id, date) =>
      callService(doctors, `/doctors/${encodeURIComponent(id)}/slots?date=${encodeURIComponent(date)}`, ctx),
    booked(doctorId, from, to) {
      const query = new URLSearchParams({ doctorId, from, to });
      return callService(appointments, `/appointments/booked?${query}`, ctx);
    },
    createAccount: (body) => callService(auth, '/users', { ...ctx, method: 'POST', body }),
    createProfile: (body) => callService(doctors, '/doctors', { ...ctx, method: 'POST', body }),
    deleteProfile: (id) => callService(doctors, `/doctors/${encodeURIComponent(id)}`, { ...ctx, method: 'DELETE' }),
    async deleteAccount(id, options) {
      try {
        await callService(auth, `/users/${encodeURIComponent(id)}`, { ...ctx, method: 'DELETE' });
      } catch (err) {
        if (options?.ignoreMissing && err instanceof HttpError && err.status === 404) return;
        throw err;
      }
    },
    appointment: (id) => callService(appointments, `/appointments/${encodeURIComponent(id)}`, ctx),
    // The function only renders the file. It must never receive the user's bearer token.
    calendar: (body) => callServiceRaw(functions, '/api/calendar', {
      requestId: ctx.requestId, timeoutMs: ctx.timeoutMs, method: 'POST', body,
    }),
  };
}
