import { loadEnv } from './config/env.js';

loadEnv();

import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { getEnv } from './config/env.js';
import { attachSocketIo } from './socket/txStream.js';
import { socketAuth } from './socket/socketAuth.js';
import { bnbPriceService } from './services/bnbPrice.service.js';
import { limitSyncService } from './services/limitSync.service.js';
import { seedDefaultAdminIfEmpty } from './utils/seedAdmin.js';
import { createBullmqConnection } from './config/bullmqRedis.js';
import { logger } from './utils/logger.js';

const app = createApp();
const httpServer = createServer(app);

const { PORT, FRONTEND_ORIGIN } = getEnv();

const io = new Server(httpServer, {
  cors: {
    origin: FRONTEND_ORIGIN,
    credentials: true,
  },
});

attachSocketIo(io);

// Same validation as HTTP (signature + DB lookup, isActive, tokenVersion).
io.use(socketAuth);

io.on('connection', (socket) => {
  const uid = socket.data.userId as string | undefined;
  if (uid) {
    void socket.join(`user:${uid}`);
  }
});

async function main(): Promise<void> {
  await connectDb();
  await seedDefaultAdminIfEmpty();

  bnbPriceService.setOnPriceUpdated(() => {
    void limitSyncService.syncAllLimits();
  });
  bnbPriceService.startPolling();

  logger.info({ message: 'Starting background worker diagnostics' });
  const probe = createBullmqConnection();
  try {
    const ping = await probe.ping();
    logger.info({ message: 'Redis PING (BullMQ probe connection)', result: ping });
  } catch (err: unknown) {
    logger.error({
      message: 'Redis PING failed at startup — bot jobs will not run until Redis is reachable',
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    await probe.quit();
  }

  const shouldStartExecutionWorker =
    process.env.NODE_ENV === 'production'
      ? process.env.RUN_EXECUTION_WORKER === 'true'
      : process.env.RUN_EXECUTION_WORKER !== 'false';

  if (shouldStartExecutionWorker) {
    const { startExecutionWorker } = await import('./workers/execution.worker.js');
    await startExecutionWorker();
    logger.info({ message: 'Execution worker started in API process' });
  } else {
    logger.info({
      message:
        'Execution worker not started in API process (production default). Run `npm run worker:execution` or set RUN_EXECUTION_WORKER=true.',
    });
  }

  httpServer.listen(PORT, () => {
    logger.info(`API listening on port ${PORT}`);
  });
}

main().catch((err: unknown) => {
  logger.error(err instanceof Error ? err.stack ?? err.message : String(err));
  process.exit(1);
});
