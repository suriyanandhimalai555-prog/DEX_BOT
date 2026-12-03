import type { Request, Response } from 'express';
import { computePlatformStats } from '../../services/platformStats.service.js';

export async function platformStats(_req: Request, res: Response): Promise<void> {
  res.json(await computePlatformStats());
}
