import { Worker } from 'bullmq';

import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { getBullConnection, scheduleRailReconcile } from './client.js';
import { runJob } from './job-runner.js';
import { QUEUE_NAMES } from './types.js';

const log = logger.child({ name: 'worker' });
const workers: Worker[] = [];

export function startWorkers(): void {
  void getBullConnection().connect().catch((err) => {
    log.error({ err }, 'redis_connect_failed');
  });

  for (const queueName of Object.values(QUEUE_NAMES)) {
    const worker = new Worker(
      queueName,
      async (job) => {
        await runJob(queueName, job.data);
      },
      {
        connection: getBullConnection(),
        concurrency:
          queueName === QUEUE_NAMES.WEBHOOK_DELIVERY
            ? 10
            : queueName === QUEUE_NAMES.RAIL_RECONCILE
              ? 1
              : 5,
      },
    );

    worker.on('failed', (job, err) => {
      log.error({ err, queueName, jobId: job?.id }, 'job_failed');
    });

    workers.push(worker);
  }

  void scheduleRailReconcile().catch((err) => {
    log.error({ err }, 'rail_reconcile_schedule_failed');
  });

  log.info(
    { queues: workers.length, redis: config.REDIS_URL },
    'echo_ramp_worker_started',
  );
}

async function shutdown(): Promise<void> {
  await Promise.all(workers.map((worker) => worker.close()));
  const { closeRedis } = await import('./client.js');
  await closeRedis();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});

startWorkers();
