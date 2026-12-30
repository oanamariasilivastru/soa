/**
 * Live demo of the load balancing: REST requests and WebSocket connections are spread by nginx
 * across all gateway replicas.
 *
 *   npm run lb             (optional: REQUESTS=60 SOCKETS=12 npm run lb)
 */
import { BASE_URL, call, connect, DEMO_PASSWORD, login } from './common.js';

const REQUESTS = Number(process.env.REQUESTS ?? 30);
const SOCKETS = Number(process.env.SOCKETS ?? 9);

function printDistribution(title: string, counts: Map<string, number>) {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  console.log(`\n${title}`);
  for (const [instance, count] of [...counts.entries()].sort()) {
    console.log(`  ${instance.padEnd(14)} ${'#'.repeat(Math.round((count / total) * 40)).padEnd(40)} ${count}`);
  }
}

async function main() {
  console.log(`Load balancing demo against ${BASE_URL}`);

  const rest = new Map<string, number>();
  await Promise.all(
    Array.from({ length: REQUESTS }, async () => {
      const res = await call('/health');
      const instance = res.headers.get('x-instance-id') ?? 'unknown';
      rest.set(instance, (rest.get(instance) ?? 0) + 1);
    }),
  );
  printDistribution(`REST: ${REQUESTS} requests to /api/health`, rest);

  const { accessToken } = await login('ana.pop@example.com', DEMO_PASSWORD);
  const ws = new Map<string, number>();
  const connections = await Promise.all(Array.from({ length: SOCKETS }, () => connect(accessToken)));
  for (const c of connections) ws.set(c.instance, (ws.get(c.instance) ?? 0) + 1);
  printDistribution(`WebSocket: ${SOCKETS} connections`, ws);
  for (const c of connections) c.socket.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
