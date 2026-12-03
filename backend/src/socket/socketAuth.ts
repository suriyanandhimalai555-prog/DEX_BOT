import { parse as parseCookie } from 'cookie';
import * as authService from '../services/auth.service.js';

/** Minimal socket shape used by the auth middleware (keeps it unit-testable with a fake). */
export interface AuthableSocket {
  handshake: {
    headers: { cookie?: string; authorization?: string };
    auth?: unknown;
  };
  data: Record<string, unknown>;
}

/**
 * Socket.io handshake auth. Uses the same validation as HTTP (signature + DB lookup, isActive,
 * tokenVersion) so deactivated users and revoked sessions cannot open sockets.
 */
export async function socketAuth(
  socket: AuthableSocket,
  next: (err?: Error) => void
): Promise<void> {
  try {
    const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
    const auth = (socket.handshake.auth ?? {}) as { token?: unknown };
    const header = socket.handshake.headers.authorization;
    const token =
      (typeof auth.token === 'string' ? auth.token : undefined) ||
      (typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : undefined) ||
      cookies.accessToken;
    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }
    const user = await authService.validateToken(token);
    socket.data.userId = user.id;
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
}
