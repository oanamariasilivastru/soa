# ClinicFlow architecture

[Project README](../README.md) · [Diagram sources and SVGs](diagrams/) · [Regenerate the diagrams](#regenerate-the-diagrams)

ClinicFlow lets patients book visits, doctors manage their schedules, and administrators monitor
clinic activity. The key design decision is **where a booking becomes final**. A successful response
means that PostgreSQL has committed both the appointment and an event describing it. The patient
does not have to wait for email delivery or for the statistics dashboard to refresh.

| Question | Model |
|---|---|
| Who uses ClinicFlow and what sits outside it? | [C4 level 1: System context](#system-context) |
| Which applications and databases serve a request? | [C4 level 2A: Interactive requests](#interactive-requests) |
| How do other services learn about a booking? | [C4 level 2B: Event and message delivery](#event-and-message-delivery) |
| How is the booking service organized internally? | [C4 level 3: Appointment components](#appointment-components) |
| What can each role do? | [UML use cases](#use-cases) |
| What happens if two patients select the same time? | [UML booking sequence](#booking-sequence) |

## System context

**C4 level 1** treats ClinicFlow as a single system. The email service is external to the clinic's
business logic. In the local deployment, Mailpit captures outgoing messages for inspection instead
of delivering them to real inboxes.

![C4 system context: patients, doctors and administrators interact with ClinicFlow, which sends appointment email.](diagrams/system-overview/c4-context.svg)

[Full-size SVG](diagrams/system-overview/c4-context.svg) · [PlantUML source](diagrams/system-overview/c4-context.puml)

**Reading the C4 views:** dark blue represents people, teal represents the system or its containers,
light green represents components, and grey represents an external system. A dashed boundary identifies
the system or container being examined. Each arrow names the interaction and, where applicable, its protocol.

## Interactive requests

**C4 level 2A** follows browser requests. A C4 container is a running application or a data store,
not necessarily a Docker container. For example, three replicas run the same gateway application,
while one PostgreSQL server hosts four separately owned databases.

![C4 container view: the web application reaches static assets and the gateway through nginx. The gateway calls five services and a calendar function.](diagrams/service-communication/c4-containers.svg)

[Full-size SVG](diagrams/service-communication/c4-containers.svg) · [PlantUML source](diagrams/service-communication/c4-containers.puml)

1. **Browser composition.** The [shell](../frontend/shell/src/shell.ts) reads the
   [manifest](../frontend/shell/mfe-manifest.json) and mounts Web Components by role. Booking,
   appointments and notifications use Lit; administration uses React. The five static origins are
   grouped in the diagram. Each has its own build and can be redeployed independently.
2. **Public boundary.** [nginx](../nginx/nginx.conf) terminates HTTPS on port `8443`, rate-limits
   requests and balances REST and WebSocket traffic across the gateway replicas. The
   [gateway routes](../services/gateway/src/http/routes.ts) check the JWT and role on protected
   endpoints. Internal services verify the token again and enforce access to individual records.
3. **Service ownership.** Services exchange data through APIs or messages, not cross-database joins.
   `auth-service` owns identities, `doctors-service` owns schedules, `appointments-service` owns
   visits, and `notification-service` owns inboxes and reminders. `reporting-service` rebuilds its
   in-memory view from events rather than querying another service's database.

Three [gateway workflows](../services/gateway/src/application/workflows.ts) need more than forwarding:

| Request | Coordination |
|---|---|
| `GET /api/doctors/{id}/slots` | Combine the doctor's schedule with already booked start times. The result is a snapshot, not a reservation. |
| `POST /api/doctors` | Create a login account, then a doctor profile. If profile creation fails, attempt to delete the new account as compensation. |
| `GET /api/appointments/{id}/calendar.ics` | Retrieve the appointment with the caller's permissions, then send only the calendar fields to the [HTTP function](../services/functions/src/functions/calendar.ts), without the bearer token. |

## Event and message delivery

**C4 level 2B** shows the same system from the perspective of data flowing after a commit.
The arrows follow events, commands and notifications, not the direction in which consumers open connections.

![C4 messaging view: Kafka feeds notifications and reporting, Redis distributes live updates, and RabbitMQ feeds the email function.](diagrams/service-communication/c4-messaging.svg)

[Full-size SVG](diagrams/service-communication/c4-messaging.svg) · [PlantUML source](diagrams/service-communication/c4-messaging.puml)

| Channel | What it carries | Why it is used |
|---|---|---|
| Kafka | `appointment.created` and `appointment.cancelled` on `appointments.events` | Facts retained for multiple independent consumers. The doctor ID selects one of three partitions. |
| RabbitMQ | Email commands routed by `clinic.commands` to `email.send` | Each job goes to a worker. Publisher confirms protect the handoff; rejected jobs go to `email.send.dlq` after retries. |
| Redis Pub/Sub | Notifications for `user:<id>` and statistics for `role:ADMIN` | A service can reach the correct browser regardless of which gateway replica owns its socket. |

The [notification consumer](../services/notification-service/src/infrastructure/events.ts) shares one
consumer group across replicas. Its [handler](../services/notification-service/src/application/notifications.ts)
saves inbox entries, schedules or cancels reminders, and queues email in one transaction. Only after
commit does it push updates and wake the email relay. A scheduled job claims due reminders with
`SKIP LOCKED`. The [RabbitMQ-triggered function](../services/functions/src/functions/sendAppointmentEmail.ts)
renders the message and calendar attachment and sends them over SMTP.

The [reporting consumer](../services/reporting-service/src/infrastructure/stream.ts) starts with a new
group and reads the log from the beginning. Its [projection](../services/reporting-service/src/application/projection.ts)
counts bookings and cancellations, groups upcoming visits by clinic-local date, and skips repeated event IDs.
The [gateway](../services/gateway/src/infrastructure/realtime.ts) delivers the resulting updates through
Socket.IO. Redis is not the source of truth: the browser also loads inbox history and statistics over REST.

## Appointment components

**C4 level 3** zooms into `appointments-service`. The arrows show runtime collaboration.
The application defines its repository and transaction interfaces; adapters implement them.
The [composition root](../services/appointments-service/src/app.ts) supplies the concrete dependencies.

![C4 component view: the HTTP router invokes booking use cases, which use domain rules, a schedule client, a repository and an outbox relay.](diagrams/booking-appointment/c4-appointments.svg)

[Full-size SVG](diagrams/booking-appointment/c4-appointments.svg) · [PlantUML source](diagrams/booking-appointment/c4-appointments.puml)

| Component | Responsibility |
|---|---|
| [HTTP router](../services/appointments-service/src/http/routes.ts) | Validate request data, apply access checks and translate results into HTTP responses. |
| [Use cases](../services/appointments-service/src/application/appointments.ts) | Coordinate queries, bookings and cancellations through injected interfaces. |
| [Appointment rules](../services/appointments-service/src/domain/appointment.ts) | Check ownership and cancellation eligibility, and construct event payloads. |
| [Schedule client](../services/appointments-service/src/infrastructure/doctors-client.ts) | Ask `doctors-service` for the authoritative slot and doctor details. |
| [Repository](../services/appointments-service/src/infrastructure/appointments.ts) | Use one database connection for the appointment change and the matching outbox insert. |
| [Outbox relay](../services/appointments-service/src/infrastructure/outbox.ts) | Claim unpublished rows, publish to Kafka and mark them published after acknowledgement. |

If the broker is unavailable, the event remains pending for a later attempt. A crash between broker
acknowledgement and the database update can cause redelivery. This is **at-least-once** delivery,
not exactly once. A stable event ID lets the inbox deduplicate by `(event_id, user_id)` and the
reporting projection skip events it has already applied.

## Use cases

The **UML use-case diagram** describes capabilities, including public REST operations. A hollow
triangle points to the more general actor: patients, doctors and administrators inherit the
account holder's use cases. `<<include>>` means that booking always requires schedule validation.

![UML use cases for a visitor, patient, doctor, administrator and their shared account-holder role.](diagrams/system-overview/uml-use-cases.svg)

[Full-size SVG](diagrams/system-overview/uml-use-cases.svg) · [PlantUML source](diagrams/system-overview/uml-use-cases.puml)

| Actor | Scope and restrictions |
|---|---|
| Visitor | May browse public doctor and availability endpoints. Self-registration creates a patient, never a doctor or administrator. |
| Patient | May book a visit and access only their own appointments. |
| Doctor | May view assigned appointments and change only their own weekly schedule through the API. |
| Administrator | May manage doctor profiles and schedules, access all appointments and view clinic-wide statistics. |

All authenticated users have their own inbox. Calendar downloads follow the same ownership rules
as viewing a visit. An authorized user can cancel a visit only while it is booked and has not started.
See the [REST access table](../README.md#rest-api) and [appointment rules](../services/appointments-service/src/domain/appointment.ts).

## Booking sequence

The **UML sequence diagram** starts after a patient has selected a time. The browser sends
`POST /api/appointments` with `doctorId`, `start` and an optional `reason`. The booking handler
represents the router and use case together; its SQL messages pass through the repository.

![UML sequence for a booking: validate the slot, handle a conflict or commit the booking with its event, then publish independently.](diagrams/booking-appointment/uml-booking.svg)

[Full-size SVG](diagrams/booking-appointment/uml-booking.svg) · [PlantUML source](diagrams/booking-appointment/uml-booking.puml)

The `alt` frames distinguish three outcomes. The `par` frame shows why a slow broker does not
delay the response once the database has committed.

| Result | Reason | Persistent effect |
|---|---|---|
| `422` | The requested time is outside the doctor's valid schedule. | No write is attempted. |
| `409` | Another booking already occupies the same start time for this doctor or patient. | The transaction rolls back. No new event is queued. |
| `201` | The appointment and its `appointment.created` outbox row were committed together. | The visit is booked. Notifications, email and reporting follow independently. |

Two patients can see the same free slot before either submits. Both may pass the schedule check.
The [partial unique indexes](../services/appointments-service/src/infrastructure/schema.ts) on
`(doctor_id, start_time)` and `(patient_id, start_time)` for `BOOKED` rows decide the race.
Cancelling a visit changes its status and queues `appointment.cancelled` in one transaction,
making that start time available again.

## Deployment and verification

The default [Compose deployment](../docker-compose.yml) defines **20 services and 22 containers**:
the gateway has three replicas. The `frontend` network connects nginx, the static origins and
the gateway. The internal `backend` network connects the gateway to business services and
infrastructure. The `tools` network supports local developer interfaces. Kafka UI is omitted from
the C4 request and messaging views because no business workflow depends on it.

The two Azure Functions run in the local Functions host, backed by Azurite. This is a containerized
development deployment, not a claim of cloud deployment or broker redundancy.

Follow the [test instructions](../README.md#tests) to run the [end-to-end checks](../e2e/smoke.ts).
They exercise access control, competing bookings, cross-replica notifications, both function
triggers, the dead-letter queue and doctor onboarding compensation.

## Regenerate the diagrams

Each topic folder pairs editable PlantUML sources with SVGs that GitHub displays directly:
[system overview](diagrams/system-overview/), [service communication](diagrams/service-communication/)
and [booking an appointment](diagrams/booking-appointment/). The [shared style](diagrams/shared/c4-style.iuml)
applies to all C4 views.
From the repository root, run the following in PowerShell with Docker Desktop running:

```powershell
$dir = (Resolve-Path -LiteralPath '.\docs\diagrams').Path
docker run --rm --network none --mount "type=bind,source=$dir,target=/diagrams" `
  -w /diagrams plantuml/plantuml:1.2025.4 -charset UTF-8 -failfast2 -nometadata -tsvg '**/*.puml'
```

The first run may download the renderer image. Rendering uses the bundled C4 library and local
files only. Commit the updated sources and SVGs together.
