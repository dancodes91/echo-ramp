import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { config } from '../config/index.js';
import type { QueueJobPayload, QueueName } from './types.js';

let redis: Redis | null = null;
let bullConnection: Redis | null = null;
const queues = new Map<QueueName, Queue>();

export function isQueueProcessingEnabled(): boolean {
  return config.QUEUE_ENABLED;
}

export function getRedisClient(): Redis {
  if (!redis) {
    redis = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
  }
  return redis;
}

export function getBullConnection(): Redis {
  if (!bullConnection) {
    bullConnection = new Redis(config.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
  }
  return bullConnection;
}

function getQueue(name: QueueName): Queue {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: getBullConnection() });
    queues.set(name, queue);
  }
  return queue;
}

export async function publishEvent(queueName: QueueName, payload: QueueJobPayload): Promise<void> {
  if (!isQueueProcessingEnabled()) {
    const { runJobInline } = await import('./job-runner.js');
    await runJobInline(queueName, payload);
    return;
  }

  const queue = getQueue(queueName);
  const jobOptions =
    queueName === 'webhook-delivery'
      ? {
          attempts: config.WEBHOOK_MAX_ATTEMPTS,
          backoff: { type: 'exponential' as const, delay: config.WEBHOOK_BACKOFF_BASE_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        }
      : {
          attempts: 5,
          backoff: { type: 'exponential' as const, delay: 5_000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        };

  await queue.add(queueName, payload, jobOptions);
}

export async function closeRedis(): Promise<void> {
  for (const queue of queues.values()) {
    await queue.close();
  }
  queues.clear();

  if (bullConnection) {
    await bullConnection.quit();
    bullConnection = null;
  }
  if (redis) {
    await redis.quit();
    redis = null;
  }
}
