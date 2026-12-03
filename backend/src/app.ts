import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import client from 'prom-client';
import { getEnv } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import walletRoutes from './routes/wallet.routes.js';
import botRoutes from './routes/bot.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import holdingsRoutes from './routes/holdings.routes.js';
import priceRoutes from './routes/price.routes.js';
import debugRoutes from './routes/debug.routes.js';
import publicRoutes from './routes/public.routes.js';
import monitorRoutes from './routes/monitor.routes.js';
import adminRoutes from './routes/admin/index.js';
import traderLimitRoutes from './routes/trader/limitRequests.routes.js';
import { requireAuth, requireAdmin, requireRole, requireTrader } from './middleware/auth.middleware.js';
import { AppError } from './utils/errors.js';
import { logger } from './utils/logger.js';

const register = client.register;
let defaultMetricsStarted = false;

/**
 * Builds the Express app (middleware, routes, error handler) without listening or connecting
 * to anything, so it can be exercised by supertest. index.ts wires it to HTTP/socket.io/workers.
 */
export function createApp(): Express {
  const { FRONTEND_ORIGIN, TRUST_PROXY_HOPS, ENABLE_DEBUG_ROUTES } = getEnv();

  // Registering the default metrics twice throws, and createApp() may be called more than once.
  if (!defaultMetricsStarted) {
    client.collectDefaultMetrics();
    defaultMetricsStarted = true;
  }

  const app = express();
  // Trust TRUST_PROXY_HOPS hops of reverse-proxy (nginx / AWS ALB; default 1) so express-rate-limit
  // and req.ip read the real client IP from X-Forwarded-For instead of the proxy IP.
  // Without this, express-rate-limit v7 throws ERR_ERL_UNSET_TRUST_PROXY and
  // all clients share the same rate-limit bucket (the proxy's IP).
  app.set('trust proxy', TRUST_PROXY_HOPS);

  app.use(
    cors({
      origin: FRONTEND_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const generalLimiter = rateLimit({
    windowMs: 60_000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const authLimiter = rateLimit({
    windowMs: 60_000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const holdingsLimiter = rateLimit({
    windowMs: 60_000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const priceLimiter = rateLimit({
    windowMs: 60_000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use(generalLimiter);
  app.get('/api/', (_req, res) => {
    res.status(200).send('DEX BOT Backend API is running');
  });
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'dex-backend',
      timestamp: new Date().toISOString(),
    });
  });
  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  });
  app.use('/api/public', publicRoutes);
  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/admin', requireAuth, requireAdmin, adminRoutes);
  app.use('/api/monitor', requireAuth, requireRole('admin', 'observer'), monitorRoutes);
  app.use('/api/trader/limit-requests', traderLimitRoutes);
  app.use('/api/holdings', holdingsLimiter, holdingsRoutes);
  app.use('/api/price', priceLimiter, priceRoutes);
  // Observers are read-only accounts with no trading access: enforce on the server (the SPA's
  // role gate is cosmetic). Admins and traders pass.
  app.use('/api/wallets', requireAuth, requireTrader, walletRoutes);
  app.use('/api/bots', requireAuth, requireTrader, botRoutes);
  app.use('/api/analytics', requireAuth, requireTrader, analyticsRoutes);

  // Debug routes can decrypt/re-encrypt wallets: explicit opt-in, admin-only, never in production.
  if (ENABLE_DEBUG_ROUTES && process.env.NODE_ENV !== 'production') {
    app.use('/api/debug', requireAuth, requireAdmin, debugRoutes);
  }

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error(
          `${req.method} ${req.path}: ${err.message}${err.stack ? '\n' + err.stack : ''}`
        );
      }
      // 4xx: expected client mistakes (e.g. no cookie on GET /api/auth/me) — do not log as errors
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        ...(err.field ? { field: err.field } : {}),
      });
      return;
    }
    logger.error(
      `${req.method} ${req.path}: ${err.message}${err.stack ? '\n' + err.stack : ''}`
    );
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong' });
  });

  return app;
}
