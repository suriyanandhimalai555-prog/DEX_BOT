import { Router } from 'express';
import { z } from 'zod';
import * as monitorController from '../controllers/monitor.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { validateQuery } from '../middleware/validate.middleware.js';

const router = Router();

const paging = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
};

const botsQuery = z.object({
  status: z.enum(['draft', 'active', 'paused', 'stopped', 'errored']).optional(),
  ...paging,
});
const usersQuery = z.object({
  role: z.enum(['admin', 'trader', 'observer']).optional(),
  ...paging,
});

// GET only: the monitor is strictly read-only.
router.get('/stats', asyncHandler(monitorController.monitorStats));
router.get('/bots', validateQuery(botsQuery), asyncHandler(monitorController.monitorBots));
router.get('/users', validateQuery(usersQuery), asyncHandler(monitorController.monitorUsers));

export default router;
