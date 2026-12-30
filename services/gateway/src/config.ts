import { hostname } from 'node:os';
import { required, requiredJwtSecret } from '@clinic/shared/config';

export interface ServiceTarget {
  name: string;
  url: string;
}

export interface GatewayConfig {
  port: number;
  jwtSecret: string;
  redisUrl: string;
  instanceId: string;
  requestTimeoutMs: number;
  services: {
    auth: ServiceTarget;
    doctors: ServiceTarget;
    appointments: ServiceTarget;
    notifications: ServiceTarget;
    reporting: ServiceTarget;
    /** FaaS (Azure Functions host) */
    functions: ServiceTarget;
  };
}

export function loadConfig(): GatewayConfig {
  const jwtSecret = requiredJwtSecret();
  return {
    port: Number(process.env.PORT ?? 3000),
    jwtSecret,
    redisUrl: required('REDIS_URL'),
    instanceId: process.env.INSTANCE_ID ?? hostname(),
    // Above the services' own 3 s timeouts, with headroom for a busy laptop running the whole stack.
    requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS ?? 10000),
    services: {
      auth: { name: 'auth-service', url: required('AUTH_SERVICE_URL') },
      doctors: { name: 'doctors-service', url: required('DOCTORS_SERVICE_URL') },
      appointments: { name: 'appointments-service', url: required('APPOINTMENTS_SERVICE_URL') },
      notifications: { name: 'notification-service', url: required('NOTIFICATION_SERVICE_URL') },
      reporting: { name: 'reporting-service', url: required('REPORTING_SERVICE_URL') },
      functions: { name: 'functions', url: required('FUNCTIONS_URL') },
    },
  };
}
