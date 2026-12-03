import { isAxiosError } from 'axios';

/** Server-provided `message` when present, otherwise the fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  if (isAxiosError(err)) {
    const msg = (err.response?.data as { message?: string } | undefined)?.message;
    if (msg && typeof msg === 'string') return msg;
  }
  return fallback;
}
