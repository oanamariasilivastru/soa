import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { buildIcs, parseCalendarAppointment } from '../lib/ics.js';

const badRequest = (message: string): HttpResponseInit => ({ status: 400, jsonBody: { error: { status: 400, message } } });

/**
 * HTTP-triggered function, invoked synchronously by the web server (gateway) to turn an
 * appointment into an iCalendar file. Stateless: same input -> same output.
 */
app.http('calendar', {
  methods: ['POST'],
  authLevel: 'anonymous', // reachable only on the internal Docker network, through the gateway
  route: 'calendar',
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest('Body must be JSON');
    }
    const appointment = parseCalendarAppointment(body);
    if (!appointment) return badRequest('Expected { id, doctorName, specialty, start, end, reason?, status? }');

    context.log(`Generating calendar file for appointment ${appointment.id}`);
    return {
      status: 200,
      headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
      body: buildIcs(appointment),
    };
  },
});
