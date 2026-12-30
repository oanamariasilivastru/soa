import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { ROLES, type AuthUser, type Role } from './contracts.js';
import { HttpError } from './http.js';

export const JWT_ISSUER = 'clinic-auth-service';
export const JWT_AUDIENCE = 'clinic-api';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const isRole = (value: unknown): value is Role => ROLES.some((role) => role === value);

function verifyToken(token: string, secret: string) {
  const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
  if (typeof payload === 'string' || !payload.sub || !isRole(payload.role)) {
    throw new Error('Invalid token claims');
  }
  return {
    id: payload.sub,
    role: payload.role,
    name: String(payload.name ?? ''),
    email: String(payload.email ?? ''),
    expiresAt: typeof payload.exp === 'number' ? payload.exp * 1000 : undefined,
  };
}

// Both the gateway's REST API and its WebSocket handshake require an explicit expiry.
export function verifyExpiringToken(token: string, secret: string): AuthUser & { expiresAt: number } {
  const user = verifyToken(token, secret);
  if (user.expiresAt === undefined) throw new Error('Invalid token claims');
  return { ...user, expiresAt: user.expiresAt };
}

export function authenticate(secret: string, verify: (token: string, secret: string) => AuthUser = verifyToken): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return next(new HttpError(401, 'Missing bearer token'));
    try {
      req.user = verify(header.slice('Bearer '.length).trim(), secret);
    } catch {
      return next(new HttpError(401, 'Invalid or expired token'));
    }
    next();
  };
}

export function authorize(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Authentication required'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, `Forbidden: requires role ${roles.join(' or ')}`));
    }
    next();
  };
}
