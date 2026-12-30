import type { AuthUser, Role } from '@clinic/shared/contracts';
import { ApplicationError } from '@clinic/shared/errors';

export interface User extends AuthUser {
  createdAt: string;
}

interface Registration {
  name: string;
  email: string;
  password: string;
}

export interface UserRepository {
  insert(input: { name: string; email: string; role: Role; passwordHash: string }): Promise<User | undefined>;
  findByEmail(email: string): Promise<{ user: User; passwordHash: string } | undefined>;
  findById(id: string): Promise<User | undefined>;
  remove(id: string): Promise<boolean>;
}

export interface Credentials {
  hash(password: string): Promise<string>;
  matches(password: string, hash: string | undefined): Promise<boolean>;
  issue(user: AuthUser): { accessToken: string; expiresIn: number };
}

export function createAuthService(users: UserRepository, credentials: Credentials) {
  async function createUser({ name, email, password, role }: Registration & { role: Role }) {
    const passwordHash = await credentials.hash(password);
    const user = await users.insert({ name, email, role, passwordHash });
    if (!user) throw new ApplicationError('conflict', 'An account with this e-mail already exists');
    return user;
  }

  return {
    createUser,
    register(input: Registration) {
      return createUser({ ...input, role: 'PATIENT' });
    },

    async login(input: { email: string; password: string }) {
      const record = await users.findByEmail(input.email);
      const valid = await credentials.matches(input.password, record?.passwordHash);
      if (!record || !valid) throw new ApplicationError('unauthenticated', 'Invalid e-mail or password');
      const { accessToken, expiresIn } = credentials.issue(record.user);
      return { accessToken, tokenType: 'Bearer', expiresIn, user: record.user };
    },

    async getUser(id: string) {
      const user = await users.findById(id);
      if (!user) throw new ApplicationError('notFound', 'User not found');
      return user;
    },

    async removeUser(id: string, actorId: string) {
      if (id === actorId) throw new ApplicationError('conflict', 'You cannot delete your own account');
      if (!(await users.remove(id))) throw new ApplicationError('notFound', 'User not found');
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
