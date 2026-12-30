import { authenticate, authorize } from '@clinic/shared/auth';
import { ROLES } from '@clinic/shared/contracts';
import { Router } from 'express';
import { z } from 'zod';
import type { AuthService } from '../application/auth.js';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z
  .string()
  .min(8, 'Password must have at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');
const name = z.string().trim().min(2).max(100);

const registerSchema = z.object({ name, email, password });
const createUserSchema = registerSchema.extend({ role: z.enum(ROLES) });
const loginSchema = z.object({ email: z.string().trim().toLowerCase().max(254), password: z.string().min(1).max(128) });
const idSchema = z.uuid();

export function createAuthRouter(auth: AuthService, jwtSecret: string): Router {
  const router = Router();
  const requireAuth = authenticate(jwtSecret);

  router.post('/register', async (req, res) => {
    const user = await auth.register(registerSchema.parse(req.body));
    res.status(201).json(user);
  });

  router.post('/login', async (req, res) => {
    res.json(await auth.login(loginSchema.parse(req.body)));
  });

  router.get('/users/me', requireAuth, async (req, res) => {
    res.json(await auth.getUser(req.user!.id));
  });

  router.post('/users', requireAuth, authorize('ADMIN'), async (req, res) => {
    const user = await auth.createUser(createUserSchema.parse(req.body));
    res.status(201).json(user);
  });

  router.delete('/users/:id', requireAuth, authorize('ADMIN'), async (req, res) => {
    await auth.removeUser(idSchema.parse(req.params.id), req.user!.id);
    res.status(204).end();
  });

  return router;
}
