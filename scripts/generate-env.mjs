// Creates .env from .env.example with freshly generated secrets.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '.env');

if (existsSync(target) && !process.argv.includes('--force')) {
  console.log('.env already exists (use --force to overwrite)');
  process.exit(0);
}

const secret = (bytes) => randomBytes(bytes).toString('hex');
const content = readFileSync(join(root, '.env.example'), 'utf8')
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${secret(16)}`)
  .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret(32)}`)
  .replace(/^DEMO_PASSWORD=.*$/m, `DEMO_PASSWORD=${secret(16)}`)
  .replace(/^RABBITMQ_PASSWORD=.*$/m, `RABBITMQ_PASSWORD=${secret(16)}`);

writeFileSync(target, content);
console.log('Created .env with random POSTGRES_PASSWORD, JWT_SECRET, DEMO_PASSWORD and RABBITMQ_PASSWORD');
