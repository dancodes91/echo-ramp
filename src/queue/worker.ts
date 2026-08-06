import { Worker } from 'bullmq';

import { config } from '../config/index.js';
import { getBullConnection } from './client.js';
import { runJob } from './job-runner.js';
import { QUEUE_NAMES } from './types.js';

const workers: Worker[] = [];

export function startWorkers(): void {
  // Ensure Redis is reachable before workers accept jobs
  void getBullConnection().connect().catch((err) => {
    console.error('[worker] Redis connect failed:', err instanceof Error ? err.message : err);
  });

  for (const queueName of Object.values(QUEUE_NAMES)) {
    const worker = new Worker(
      queueName,
      async (job) => {
        await runJob(queueName, job.data);
      },
      {
        connection: getBullConnection(),
        concurrency: queueName === QUEUE_NAMES.WEBHOOK_DELIVERY ? 10 : 5,
      },
    );

    worker.on('failed', (job, err) => {
      console.error(`[worker] ${queueName} job ${job?.id} failed:`, err.message);
    });

    workers.push(worker);
  }

  console.log(`Echo Ramp worker started (${workers.length} queues, redis=${config.REDIS_URL})`);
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
