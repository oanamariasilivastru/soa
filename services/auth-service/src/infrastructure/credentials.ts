import { randomUUID } from 'node:crypto';
import { JWT_AUDIENCE, JWT_ISSUER } from '@clinic/shared/auth';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Credentials } from '../application/auth.js';
import type { AuthConfig } from '../config.js';

export function createCredentials(cfg: AuthConfig): Credentials {
  // Unknown e-mails still incur the cost of a password comparison.
  const dummyHash = bcrypt.hashSync('not-a-real-password', cfg.bcryptRounds);
  return {
    hash: (password) => bcrypt.hash(password, cfg.bcryptRounds),
    matches: (password, hash) => bcrypt.compare(password, hash ?? dummyHash),
    issue(user) {
      const accessToken = jwt.sign({ role: user.role, name: user.name, email: user.email }, cfg.jwtSecret, {
        algorithm: 'HS256',
        subject: user.id,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        expiresIn: cfg.jwtExpiresInSeconds,
        jwtid: randomUUID(),
      });
      return { accessToken, expiresIn: cfg.jwtExpiresInSeconds };
    },
  };
}
