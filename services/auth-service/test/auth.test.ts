import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAuthService, type Credentials, type UserRepository } from '../src/application/auth.js';

function setup() {
  const users: UserRepository = {
    insert: vi.fn(async ({ name, email, role }) => ({ id: 'user', name, email, role, createdAt: '2030-01-01' })),
    findByEmail: vi.fn().mockResolvedValue(undefined),
    findById: vi.fn(),
    remove: vi.fn(),
  };
  const credentials: Credentials = {
    hash: vi.fn().mockResolvedValue('hashed'),
    matches: vi.fn().mockResolvedValue(false),
    issue: vi.fn(),
  };
  return { auth: createAuthService(users, credentials), users, credentials };
}

describe('account policies', () => {
  it('only registers patients and never passes a plaintext password to storage', async () => {
    const { auth, users } = setup();
    const input = { name: 'Patient', email: 'patient@example.com', password: randomUUID(), role: 'ADMIN' };
    const result = await auth.register(input);
    expect(result.role).toBe('PATIENT');
    expect(users.insert).toHaveBeenCalledWith({
      name: input.name, email: input.email, role: 'PATIENT', passwordHash: 'hashed',
    });
  });

  it('still performs a password comparison for an unknown account and does not issue a token', async () => {
    const { auth, credentials } = setup();
    const password = randomUUID();
    await expect(auth.login({ email: 'unknown@example.com', password })).rejects.toMatchObject({
      kind: 'unauthenticated', message: 'Invalid e-mail or password',
    });
    expect(credentials.matches).toHaveBeenCalledWith(password, undefined);
    expect(credentials.issue).not.toHaveBeenCalled();
  });

  it('prevents an admin from deleting their own account', async () => {
    const { auth, users } = setup();
    await expect(auth.removeUser('admin', 'admin')).rejects.toMatchObject({ kind: 'conflict' });
    expect(users.remove).not.toHaveBeenCalled();
  });
});
