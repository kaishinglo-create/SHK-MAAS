import { SignJWT, jwtVerify } from 'jose';
import { hasPermission, type Permission, type Role } from '@maas/shared';

export type SessionClaims = { sub: string; role: Role; deviceId: string; email: string };

function key(secret: string) { return new TextEncoder().encode(secret); }

export async function signSession(claims: SessionClaims, secret: string): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(key(secret));
}

export async function verifySession(token: string, secret: string): Promise<SessionClaims> {
  const { payload } = await jwtVerify(token, key(secret));
  return { sub: String(payload.sub), role: payload.role as Role, deviceId: String(payload.deviceId), email: String(payload.email) };
}

export function assertPermission(role: Role, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    const err = new Error('FORBIDDEN');
    (err as any).statusCode = 403;
    throw err;
  }
}

export function auditEvent(action: string, entity: string, entityId?: string, meta?: Record<string, unknown>) {
  return { action, entity, entityId, meta: meta ?? {}, at: new Date().toISOString() };
}
