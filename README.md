# ClinicFlow – Clinic Appointments System

A service-oriented system for booking doctor appointments. Patients book slots, doctors see their
schedule, admins manage doctors and watch live statistics, and everyone receives **real-time
notifications**, **e-mails with calendar invitations** and **reminders**.

The system has a **secured REST web server** that uses **5 microservices** internally. It is
**scaled with nginx and Redis-backed WebSockets** and communicates through **RabbitMQ** (message
broker), **Kafka** (event streaming) and **Azure Functions** (FaaS). The **web app** is built as
**micro frontends**, and the whole solution runs in **22 Docker containers** (20 services, the web server
with 3 replicas).

## Requirements → implementation

| Requirement | Points | Where / how |
|---|---|---|
| **Web server** exposing secured REST services, using internally **> 2 microservices** | – | [`services/gateway`](services/gateway) (Node.js + Express 5, TypeScript) in front of **5 microservices**: `auth`, `doctors`, `appointments`, `notification`, `reporting` |
| **Expose a secured REST API** | 1p | HTTPS (TLS at nginx) · JWT bearer tokens (HS256 pinned, `iss`/`aud`/`exp` checked) · bcrypt · role-based access (`PATIENT`/`DOCTOR`/`ADMIN`) → `401`/`403` · services re-verify the JWT and enforce ownership · isolated internal network · rate limiting · zod validation · helmet + CSP |
| **Scalability**: load balancers (nginx) or scalable WebSockets (Redis) | 1p | **Both**: nginx round-robins REST + WebSocket traffic over N stateless gateway replicas (new replicas picked up at runtime); Socket.IO **Redis adapter/emitter** delivers events whichever replica holds the socket |
| **Communication: message broker** (e.g. RabbitMQ) | 1p | **RabbitMQ** command queue `email.send` (exchange `clinic.commands`, publisher confirms, persistent messages) + **dead-letter queue** `email.send.dlq`; fed through a transactional outbox in notification-service |
| **Communication: event streaming** (e.g. Kafka) | 1p | **Apache Kafka 4.4** (KRaft): topic `appointments.events` (3 partitions, key = doctor → per-doctor ordering, infinite retention). Two independent consumer groups: `notification-service` (shared work) and `reporting-service` (**replays the log from offset 0** on every start to rebuild its read model) |
| **Communication: use a FaaS** | 1p | **Azure Functions** runtime (official container) with 2 functions: `sendAppointmentEmail` (**RabbitMQ trigger**, sends e-mail + .ics to the SMTP server) and `calendar` (**HTTP trigger**, called by the web server for `GET /api/appointments/{id}/calendar.ics`) |
| **Web app** consuming the REST services and receiving server-side notifications | 1p | Browser app on https://localhost:8443 – REST via the gateway, server push over **WebSocket (Socket.IO)**: notifications, reminders, live admin statistics |
| **Micro frontend architecture** | 1p | An **app shell** + **4 micro frontends**, each built and deployed **independently in its own container**, composed at runtime as **Web Components** from a manifest; 3 in **Lit**, 1 in **React** (framework-agnostic); they communicate only through a typed event contract; a failing MFE is isolated |
| **Containers** used to deploy the solution | 1p | **Docker Compose**: 20 services / 22 containers, multi-stage images, healthchecks + startup ordering, 3 networks (internal backend), named volumes, `--scale` |
| **Documentation** describing the system | 1p | [C4 and UML models](docs/architecture.md): system context, containers, appointment components, use cases and the booking sequence |

## Architecture

See the [architecture guide](docs/architecture.md) for the C4 and UML diagrams, their
[editable PlantUML sources](docs/diagrams/), and links to the implementation.

```
                         Browser: shell + micro frontends (Web Components)
                                    │ HTTPS :8443  (REST + WebSocket)
                                    ▼
 ┌───────────────────────────────────────────────────────────────────────────────┐
 │ nginx  TLS · load balancer · rate limits · routes /, /mfe/*, /api, /socket.io │
 └──┬───────────┬──────────┬──────────┬──────────┬──────────────────┬────────────┘
    ▼           ▼          ▼          ▼          ▼                  ▼  round-robin
  shell   mfe-booking  mfe-appoint- mfe-notifi-  mfe-admin   ┌──────────────────────┐
 (vanilla) (Lit)       ments (Lit)  cations(Lit) (React)     │ gateway ×3 (web      │◄──► Redis (Socket.IO
                                                             │ server) JWT · RBAC   │      adapter/emitter)
                                                             └──┬───┬───┬───┬───┬───┘        ▲
     ┌──────────────────────────────────────────────────────────┘   │   │   │   └── FaaS ──┐ │
     ▼                ▼                      ▼                       ▼   ▼                 ▼ │
 auth-service   doctors-service ◄──── appointments-service   notification-  reporting-   functions
 users, JWT     schedules, slots      bookings + outbox      service        service      (Azure Functions)
     │                │                      │ produce            ▲  │ emit    ▲ │ emit   ▲   │ SMTP
     ▼                ▼                      ▼                    │  └─────────┼─┴────────┼─► │
 PostgreSQL (one database per service)   ┌───────── Kafka: appointments.events ──┐       │   ▼
                                         │ group notification-service ───────────┘       │  Mailpit
                                         │ group reporting-* (replay from offset 0)       │  (inbox UI)
                                         └────────────────────────────────────────┘       │
                           notification-service ── email outbox ──► RabbitMQ email.send ──┘
                                                                     └► email.send.dlq (poison messages)
```

### Containers

| Container | Role | Data |
|---|---|---|
| `nginx` | Edge: TLS, load balancing, rate limiting, routing to shell / MFEs / API / WebSocket | – |
| `shell` | Micro-frontend host (login, session, the single WebSocket, toasts, composition) | – |
| `mfe-booking` · `mfe-appointments` · `mfe-notifications` · `mfe-admin` | Micro frontends (Lit, Lit, Lit, React), each served by its own nginx | – |
| `gateway` ×3 | **Web server**: secured REST API, RBAC, routing, API composition, orchestration (saga), Socket.IO | stateless |
| `auth-service` | Registration, login, users, JWT issuing | `auth_db` |
| `doctors-service` | Doctors, schedules, slot generation (time zone / DST aware) | `doctors_db` |
| `appointments-service` | Booking/cancelling, no double booking, events to Kafka via **transactional outbox** | `appointments_db` |
| `notification-service` | Kafka consumer → notifications (live push), reminders (cron), e-mail commands → RabbitMQ (outbox) | `notifications_db` |
| `reporting-service` | Kafka **replay** → in-memory statistics (event-sourced read model), live push to admins | in memory |
| `functions` | **FaaS** – Azure Functions host: `sendAppointmentEmail` (RabbitMQ trigger), `calendar` (HTTP) | stateless |
| `kafka` | Event streaming (Apache Kafka 4.4, KRaft) | volume |
| `rabbitmq` | Message broker (+ management UI) | volume |
| `redis` | Socket.IO pub/sub (scalable WebSockets) | volume |
| `postgres` | PostgreSQL 17, one database per service | volume |
| `azurite` | Storage emulator required by the Functions host | volume |
| `mailpit` | SMTP server + inbox UI for the e-mails sent by the function | – |
| `kafka-ui` | Developer UI for topics, messages and consumer groups | – |

### How a booking travels through the system

```
1. patient ── POST /api/appointments ──► nginx ──► gateway #2 (JWT ✓ role PATIENT ✓)
2. gateway ──► appointments-service ──► doctors-service: is the slot in the schedule?
3. appointments-service: INSERT appointment + INSERT outbox row   (one DB transaction) ──► 201
4. outbox relay ──► Kafka topic appointments.events (partition = hash(doctorId))
5a. Kafka group "notification-service" ──► notifications_db + reminder + e-mail outbox (one transaction)
      ├─► Redis emitter ──► gateway #1 (holds the doctor's WebSocket) ──► 🔔 doctor's browser
      └─► RabbitMQ email.send ──► Azure Function sendAppointmentEmail ──► SMTP ──► Mailpit ✉ (+ .ics)
5b. Kafka group "reporting-…" ──► statistics ──► Redis emitter ──► room role:ADMIN ──► 📊 admin dashboard
```

**Why both a message broker and an event stream?** RabbitMQ carries *commands* ("send this
e-mail"): each message is a unit of work for exactly one consumer. It is acknowledged and deleted,
retried by the function trigger, and dead-lettered when it keeps failing. Kafka carries *events*
("an appointment was booked"). They are facts stored in a durable, ordered log that any number of
consumer groups read independently, and that can be **replayed**: reporting-service rebuilds its
whole state from offset 0 at every start.

### Backend code boundaries

The gateway and the five microservices are [npm workspaces](services/package.json). They share a
lockfile and a [Dockerfile](services/Dockerfile), not a process or a database. Each image builds just
the selected workspace and [`@clinic/shared`](services/shared/src). The Azure Functions host keeps
its own build and dependency tree.

| Layer | Responsibility |
|---|---|
| `http/` and incoming Kafka / cron adapters | Authenticate, validate input, call a use case and translate the result to the transport. |
| `application/` | Coordinate use cases and define the interfaces they need. No Express, SQL, network clients or environment access. |
| `domain/` | Keep standalone rules such as slot generation, appointment access and notification recipients, where needed. |
| `infrastructure/` | Implement repositories, transactions, service clients, outbox delivery and broker integrations. |
| `app.ts` and `index.ts` | Wire the implementations to the use cases and manage process startup and shutdown. |

For example, [booking](services/appointments-service/src/application/appointments.ts) uses an injected
slot validator and transaction. The [PostgreSQL adapter](services/appointments-service/src/infrastructure/appointments.ts)
binds the appointment write and event insert to the same connection. Only after commit does the
service wake the Kafka relay. The notification service follows the same rule for live delivery.

Shared code provides contracts and technical helpers (JWT verification, error mapping, request logging,
database and Kafka setup, outbox scheduling). Token issuance stays in auth-service. Services never import
each other's implementations.

### Micro frontends

- The **shell** loads [`mfe-manifest.json`](frontend/shell/mfe-manifest.json) and, for the logged-in user's role,
  dynamically `import()`s each micro frontend's bundle from its own container (`/mfe/<name>/…`, routed by nginx).
  It then mounts the custom element (`<clinic-booking>`, `<clinic-appointments>`, `<clinic-notifications>`,
  `<clinic-admin>`) and hands it the session.
- **Contract** ([`frontend/shared/contracts.ts`](frontend/shared/contracts.ts)): input = the `session` property,
  everything else = typed `window` events (`clinic:notification`, `clinic:stats`, `clinic:appointments-changed`,
  `clinic:toast`, `clinic:unauthorized`, `clinic:realtime`). No MFE imports another.
- **Technology independence**: `mfe-admin` is React 19, the others Lit 3; all are exposed as standard custom
  elements with Shadow DOM style isolation. They share only design tokens (light/dark theme, toggled in the top bar)
  inherited as CSS custom properties, and the component styles in
  [`frontend/shared/components.css`](frontend/shared/components.css), bundled into each MFE.
- **Independent deployment**: change one MFE and run `docker compose up -d --build mfe-booking`; the rest keep running.
- **Fault isolation**: `docker compose stop mfe-admin` replaces only that area with a fallback card (with *Retry*).

## Technologies

Node.js 22 · TypeScript 7 · Express 5 · Socket.IO 4.8 (Redis adapter + emitter) · ioredis · KafkaJS ·
amqplib · Azure Functions v4 (Node.js programming model) · nodemailer · PostgreSQL 17 · Redis 7 ·
Apache Kafka 4.4 · RabbitMQ 4 · nginx · Lit 3 · React 19 · esbuild · jsonwebtoken · bcryptjs · zod 4 ·
helmet · pino · luxon · node-cron · vitest + supertest · Docker Compose · Mailpit · Azurite · Kafka UI.

## Running it

Prerequisite: **Docker Desktop** running (the 22 containers use about 2 GB of RAM; Kafka is the largest).

```powershell
node scripts/generate-env.mjs    # once: creates .env with random secrets (Postgres, JWT, demo accounts, RabbitMQ)
docker compose up -d --build     # first build takes a few minutes
docker compose ps                # wait until everything is "healthy"
```

| URL | What |
|---|---|
| **https://localhost:8443** | The application (self-signed certificate: *Advanced → Continue*) |
| http://localhost:8025 | **Mailpit** – e-mails sent by the FaaS function (with .ics invitations) |
| http://localhost:15672 | **RabbitMQ** management (user/password = `RABBITMQ_USER` / `RABBITMQ_PASSWORD` in `.env`) |
| http://localhost:8081 | **Kafka UI** – topic `appointments.events`, messages, partitions, consumer groups |

The developer UIs listen on 127.0.0.1 only.

**Optional, no certificate warning:** run `powershell -ExecutionPolicy Bypass -File scripts/trust-localhost-cert.ps1`.
It uses [mkcert](https://github.com/FiloSottile/mkcert) to create a local certificate authority, adds it to the
Windows trust store (Windows asks for confirmation once) and issues a `localhost` certificate into `nginx/certs/`
(git-ignored), which nginx uses instead of the self-signed one. After that, https://localhost:8443 opens without a
warning in Edge/Chrome and in the VS Code browser.

Local test accounts are not listed on the login page. Enter the e-mail below and the `DEMO_PASSWORD`
generated in `.env` when the accounts were first created. The [REST Client examples](requests.http)
read that password from the same file and generate a separate password for new test accounts.
The generator leaves an existing `.env` unchanged.

| Role | E-mail |
|---|---|
| Admin | `admin@clinic.local` |
| Doctor | `andrei.popescu@clinic.local`, `maria.ionescu@clinic.local`, `elena.georgescu@clinic.local` |
| Patient | `ana.pop@example.com` (or register a new one) |

Stop: `docker compose down` (keeps data) · full reset: `docker compose down -v`.

## Demo script (presentation)

1. **Web app + notifications + WebSocket scaling**: open the app in two windows (normal + private).
   Log in as the patient and as the doctor. Book a slot as the patient: the doctor's schedule and
   notifications update without a refresh. Cancel as the doctor to see the slot reopen for the patient.
2. **Event streaming**: log in as admin. *Clinic overview* shows booking totals and recent activity.
   Open Kafka UI to see the topic, the messages, their partitions and offsets, and the two consumer
   groups. `docker compose restart reporting-service`: the statistics are rebuilt by replaying the log.
3. **Message broker + FaaS**: after booking, open Mailpit. The confirmation e-mail with the calendar invitation was
   sent by the Azure Function triggered from RabbitMQ (`docker compose logs functions`). Cancel: a cancellation
   e-mail arrives. In RabbitMQ's UI, see the `email.send` queue (1 consumer = the function) and `email.send.dlq`.
4. **FaaS over HTTP**: *Calendar* in *My appointments* downloads an `.ics` file generated by the `calendar` function.
5. **Micro frontends**: open the browser's Network tab to see the bundles loaded from `/mfe/`.
   Run `docker compose stop mfe-admin` and reload as admin: appointments and notifications still work.
   Run `docker compose start mfe-admin` and click *Retry* in the unavailable section.
6. **Secured REST API**: in [`requests.http`](requests.http), no token gives `401`, the wrong role gives `403`,
   and someone else's appointment gives `403`. Many rapid logins give `429`. Only nginx publishes ports:
   `docker compose exec nginx wget -qO- http://auth-service:4001/health` fails.
7. **Load balancing**: run `npm run lb` in `e2e` after installing its dependencies to see the distribution of
   REST requests and WebSocket connections across replicas. To change the replica count, run
   `docker compose up -d --scale gateway=5 --no-recreate` from the project root.

## Tests

```powershell
# From the project root, Node.js 22 or newer; no Docker needed
Push-Location .\services
npm ci
npm run build
npm run typecheck
npm test
# Optional: build or test just one service
npm run build -w appointments-service
npm test -- gateway
Pop-Location

# Azure Functions: iCalendar and e-mail jobs
Push-Location .\services\functions
npm ci
npm test
Pop-Location

# End-to-end against the running stack: 41 checks covering every requirement
Push-Location .\e2e
npm ci
npm run smoke
Pop-Location
```

The workspace tests exercise HTTP authorization and forwarding, doctor onboarding compensation,
account policies, slot generation and DST, appointment transactions, notification delivery, relay
scheduling and Kafka replay. TypeScript project references build `shared` before its consumers.
For local development, build once before `npm run dev -w <service>` and rebuild `shared` after
editing it with `npm run build -w shared`.

## REST API

All endpoints are served by the web server under `https://localhost:8443/api`. Protected endpoints need
`Authorization: Bearer <accessToken>` from `POST /api/auth/login`.

| Method & path | Access | Handled by |
|---|---|---|
| `GET /health` | public | gateway (shows `instance`) |
| `POST /auth/register` | public | auth-service (creates a `PATIENT`) |
| `POST /auth/login` | public | auth-service → `{ accessToken, expiresIn, user }` |
| `GET /auth/me` | any role | auth-service |
| `GET /doctors?specialty=` · `GET /doctors/specialties` · `GET /doctors/{id}` | public | doctors-service |
| `GET /doctors/{id}/slots?date=YYYY-MM-DD` | public | **composition**: doctors-service + appointments-service |
| `POST /doctors` | `ADMIN` | **orchestration (saga)**: auth-service account + doctors-service profile, compensating delete on failure |
| `PUT /doctors/{id}/schedule` | `ADMIN` or the `DOCTOR` themself | doctors-service |
| `DELETE /doctors/{id}` | `ADMIN` | **orchestration**: doctors-service + auth-service |
| `POST /appointments` `{doctorId, start, reason?}` | `PATIENT` | appointments-service (→ doctors-service, → Kafka) |
| `GET /appointments/me?status=` | `PATIENT`, `DOCTOR` | appointments-service |
| `GET /appointments?status=&doctorId=` | `ADMIN` | appointments-service |
| `GET /appointments/{id}` · `PATCH /appointments/{id}/cancel` | owner or `ADMIN` | appointments-service |
| `GET /appointments/{id}/calendar.ics` | owner or `ADMIN` | appointments-service (access) + **FaaS `calendar`** |
| `GET /notifications/me` · `PATCH /notifications/{id}/read` | owner | notification-service |
| `GET /reports/summary` | `ADMIN` | reporting-service (Kafka read model) |

Errors always have the shape `{ "error": { "status": 409, "message": "...", "details": [...] } }`.
Typical codes: `400` validation, `401` missing/invalid token, `403` wrong role/not owner, `404`, `409` slot taken,
`422` time outside the schedule, `429` rate limit, `503`/`504` a microservice is down/slow.

**WebSocket**: Socket.IO at `/socket.io` (WebSocket transport), `io({ transports: ['websocket'], auth: { token } })`.
Rooms `user:<id>` and `role:<ROLE>`. Events: `welcome { instance }`, `notification`, `stats` (admins).

## Reliability and scalability details

- **Stateless web server** (JWT, no sessions): any number of replicas (`GATEWAY_REPLICAS` or `--scale gateway=N`).
  nginx re-resolves Docker DNS every 5 s (`server gateway:3000 resolve`), so replicas join and leave without a reload.
- **WebSockets** use the WebSocket transport only, so no sticky sessions are needed. The Redis adapter fans events
  out across replicas, and the Redis emitter lets the microservices push to users without holding sockets.
- **Transactional outbox** (appointments → Kafka, notification → RabbitMQ): a state change and its message are
  committed together; relays use `FOR UPDATE SKIP LOCKED`, so every replica can run one; delivery is at-least-once.
- **Idempotent consumers**: notifications are unique per `(event_id, user_id)`, and the read model ignores
  redelivered `eventId`s.
- **Kafka**: keyed by doctor, so events for one doctor stay ordered. notification-service replicas share the
  3 partitions in one consumer group; reporting-service uses a fresh group per start to replay the whole log.
- **RabbitMQ**: durable exchange/queues, persistent messages, publisher confirms. The function trigger retries a
  failing message 5 times, then RabbitMQ dead-letters it to `email.send.dlq`.
- **Database guarantees**: partial unique indexes prevent double booking under concurrency; migrations run under
  an advisory lock; reminders are claimed with `SKIP LOCKED`.

## Security measures

- **TLS** at nginx (HTTP → HTTPS redirect); only nginx publishes public ports, and the developer UIs are bound to 127.0.0.1.
- **JWT**: the secret (≥ 32 characters) lives in `.env`. The algorithm is pinned (rejects `alg: none`) and
  `iss`/`aud`/`exp` are validated. WebSocket handshakes use the same token, and sockets close when it expires.
- **RBAC** in the web server, **ownership rules** in the services, and every service verifies the JWT again
  (defense in depth) on an `internal` network that the host and nginx cannot reach.
- The web server doesn't forward the user's token to the FaaS function (least privilege).
- **Passwords**: bcrypt, a password policy, no account enumeration at login, and self-registration only creates patients.
- **Input validation** (zod), 100 kB JSON limit, user input only reaches SQL as query parameters, and HTML escaping
  in the e-mail templates.
- **Headers**: helmet on the API; strict **CSP** on the web app (`script-src 'self'`, `style-src 'self'`, no inline
  code). The micro frontends never insert user data as HTML (Lit and React templates escape it).
- **Rate limiting** in nginx (30 req/s for the API, 30 req/min for login/registration).
- Local secrets belong in `.env` (git-ignored); [`.env.example`](.env.example) leaves them blank.
  Compose passes PostgreSQL and RabbitMQ credentials separately from the server addresses.
  The Functions container builds the RabbitMQ trigger URI at startup. Avoid sharing resolved
  `docker compose config` output; use `docker compose config --quiet` to validate without printing values.

## Project structure

```
├── docker-compose.yml            # 20 services / 22 containers, 3 networks, healthchecks, volumes
├── docs/
│   ├── architecture.md           # C4 and UML views with implementation references
│   └── diagrams/                 # each model includes its PlantUML source and SVG
│       ├── system-overview/      # system context and user roles
│       ├── service-communication/ # API requests and asynchronous delivery
│       ├── booking-appointment/  # appointment components and booking sequence
│       └── shared/               # common C4 styling
├── nginx/                        # edge: TLS, load balancing, rate limits, routing to MFEs/API/WebSocket
├── frontend/
│   ├── shared/                   # MFE contract (events, DTOs), API client, formatting, base styles
│   ├── shell/                    # app shell + mfe-manifest.json (vanilla TypeScript)
│   ├── mfe-booking/              # Lit
│   ├── mfe-appointments/         # Lit
│   ├── mfe-notifications/        # Lit
│   └── mfe-admin/                # React
├── services/
│   ├── shared/                   # contracts, application errors, HTTP/JWT, database, Kafka, relay
│   ├── gateway/                  # REST routing, orchestration, upstream clients, realtime
│   ├── auth-service/
│   ├── doctors-service/          # schedules and slot generation
│   ├── appointments-service/     # outbox -> Kafka producer
│   ├── notification-service/     # Kafka consumer, RabbitMQ publisher, reminders
│   ├── reporting-service/        # Kafka replay read model
│   └── functions/                # FaaS: independent Azure Functions host
├── db/init/                      # one database per service
├── e2e/                          # smoke.ts (41 end-to-end checks), lb.ts (load-balancing demo)
├── requests.http                 # ready-to-send API requests (VS Code REST Client)
└── scripts/generate-env.mjs
```

## Troubleshooting

- **Certificate warning in the browser, or a blank page in the VS Code browser**: the default certificate is
  self-signed. Run `scripts/trust-localhost-cert.ps1` (see *Running it*), or use Edge/Chrome and choose
  *Advanced → Continue*.
- **The first start is slow**: Kafka, RabbitMQ and the Functions host need 20–60 s; `docker compose ps` shows the
  health state. After Docker Desktop restarts, all containers start at once, so the Functions host logs
  `Waiting for RabbitMQ…` until the broker is up (otherwise the RabbitMQ-triggered function would be disabled).
- **Ports 8080/8443/8025/8081/15672 already in use**: change the `ports` in `docker-compose.yml` (for 8443, also in
  the redirect and CSP lines of `nginx/nginx.conf`).
- **`429 Too Many Requests`**: the login rate limit; wait a minute.
- **Clean slate**: `docker compose down -v` deletes all data; the demo data is seeded again on the next start.

# soa
