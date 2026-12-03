import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import * as usersController from '../../controllers/admin/users.controller.js';
import * as limitRequestsController from '../../controllers/admin/limitRequests.controller.js';
import * as statsController from '../../controllers/admin/stats.controller.js';
import * as botsController from '../../controllers/admin/bots.controller.js';
import * as logsController from '../../controllers/admin/logs.controller.js';
import * as walletKeysController from '../../controllers/admin/walletKeys.controller.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validateBody, validateQuery } from '../../middleware/validate.middleware.js';
import { requireRecentReauth } from '../../middleware/adminReauth.middleware.js';
import { clientIp, logAudit } from '../../services/auditLog.service.js';
import { AppError } from '../../utils/errors.js';
import { isUuid } from '../../utils/ids.js';

const router = Router();

// Reject malformed ids up front (400) instead of letting Postgres reject the uuid cast (500).
router.param('userId', (_req, _res, next, userId: string) => {
  if (!isUuid(userId)) {
    next(new AppError('VALIDATION_ERROR', 'Invalid user id', 400));
    return;
  }
  next();
});

// Re-auth: 5 failed attempts per minute per admin (successful attempts are not counted).
const reauthLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId ?? 'anonymous',
  handler: (req, res) => {
    void logAudit('ADMIN_REAUTH_RATE_LIMITED', { userId: req.userId, ipAddress: clientIp(req) }).catch(
      () => undefined
    );
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: 'Too many re-authentication attempts. Try again in a minute.',
    });
  },
});

const revealLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.userId ?? 'anonymous',
  message: { error: 'RATE_LIMITED', message: 'Too many key reveal requests. Slow down.' },
});

const walletKeysQuery = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.post(
  '/reauth',
  reauthLimiter,
  validateBody(
    z.object({
      password: z.string().min(1).max(200),
      totpCode: z.string().regex(/^\d{6}$/, 'must be 6 digits').optional(),
    })
  ),
  asyncHandler(walletKeysController.reauth)
);
router.get(
  '/wallet-keys',
  validateQuery(walletKeysQuery),
  asyncHandler(walletKeysController.listWalletKeys)
);
router.post(
  '/wallet-keys/:walletId/reveal',
  revealLimiter,
  requireRecentReauth,
  asyncHandler(walletKeysController.revealWalletKey)
);

const usersQuery = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(['admin', 'trader', 'observer']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.get('/users', validateQuery(usersQuery), asyncHandler(usersController.listUsers));
router.get('/users/:userId', asyncHandler(usersController.getUser));
router.post('/users/:userId/activate', asyncHandler(usersController.activateUser));
router.post('/users/:userId/deactivate', asyncHandler(usersController.deactivateUser));
router.patch(
  '/users/:userId/role',
  validateBody(z.object({ role: z.enum(['admin', 'trader', 'observer']) })),
  asyncHandler(usersController.setUserRole)
);
router.patch(
  '/users/:userId/limit',
  validateBody(z.object({ tradeLimitUSD: z.number().positive() })),
  asyncHandler(usersController.overrideUserLimit)
);

router.get('/limit-requests', asyncHandler(limitRequestsController.listLimitRequests));
router.get(
  '/limit-requests/pending/count',
  asyncHandler(limitRequestsController.pendingCount)
);
router.post(
  '/limit-requests/:id/approve',
  validateBody(z.object({ adminNote: z.string().optional() })),
  asyncHandler(limitRequestsController.approveRequest)
);
router.post(
  '/limit-requests/:id/reject',
  validateBody(z.object({ adminNote: z.string().min(10) })),
  asyncHandler(limitRequestsController.rejectRequest)
);

router.get('/stats', asyncHandler(statsController.platformStats));
router.get('/bots', asyncHandler(botsController.listAllBots));
router.get('/logs', asyncHandler(logsController.listLogs));

export default router;
