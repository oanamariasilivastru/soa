import type { SlotValidation } from '@clinic/shared/contracts';
import { HttpError } from '@clinic/shared/http';
import { z } from 'zod';

const validation = z.object({
  valid: z.boolean(),
  reason: z.string().optional(),
  slot: z.object({ start: z.string(), end: z.string() }).optional(),
  doctor: z.object({ id: z.string(), userId: z.string(), name: z.string(), specialty: z.string() }).optional(),
});

/** Synchronous service-to-service call: asks doctors-service whether a slot exists in the schedule. */
export async function validateSlot(
  baseUrl: string,
  doctorId: string,
  start: string,
  requestId: string,
  timeoutMs: number,
): Promise<SlotValidation> {
  const url = new URL(`/doctors/${encodeURIComponent(doctorId)}/slots/validate`, baseUrl);
  url.searchParams.set('start', start);

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json', 'x-request-id': requestId },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new HttpError(503, 'doctors-service is unavailable');
  }

  if (response.status === 404) throw new HttpError(404, 'Doctor not found');
  if (response.status === 400) throw new HttpError(400, 'Invalid doctor id or start time');
  if (!response.ok) throw new HttpError(502, `doctors-service responded with ${response.status}`);
  const result = validation.safeParse(await response.json());
  if (!result.success) throw new HttpError(502, 'doctors-service returned an invalid slot response');
  const { valid, reason, slot, doctor } = result.data;
  if (!valid || !slot || !doctor) return { valid: false, reason: reason ?? 'Invalid slot' };
  return { valid: true, slot, doctor };
}
