import { Queue, type JobsOptions } from 'bullmq';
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

export interface PublishEventOptions {
  delay?: number;
  jobId?: string;
}

function defaultJobOptions(queueName: QueueName): JobsOptions {
  if (queueName === 'webhook-delivery') {
    return {
      attempts: config.WEBHOOK_MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: config.WEBHOOK_BACKOFF_BASE_MS },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    };
  }

  if (queueName === 'order-status') {
    return {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    };
  }

  // Deposit + inbound webhook processors — retry on transient failures
  if (
    queueName === 'bcb-deposit' ||
    queueName === 'inbound-sumsub' ||
    queueName === 'inbound-privy' ||
    queueName === 'inbound-honeycoin' ||
    queueName === 'inbound-avenia' ||
    queueName === 'inbound-onmeta' ||
    queueName === 'inbound-bank-aggregator' ||
    queueName === 'inbound-lydiam' ||
    queueName === 'transfer-confirm' ||
    queueName === 'evm-confirm' ||
    queueName === 'privy-action-poll' ||
    queueName === 'rail-order-poll'
  ) {
    return {
      attempts: 8,
      backoff: { type: 'exponential', delay: 3_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    };
  }

  return {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  };
}

export async function publishEvent(
  queueName: QueueName,
  payload: QueueJobPayload,
  options?: PublishEventOptions,
): Promise<void> {
  if (!isQueueProcessingEnabled()) {
    const { runJobInline } = await import('./job-runner.js');
    await runJobInline(queueName, payload);
    return;
  }

  const queue = getQueue(queueName);
  const jobOptions: JobsOptions = {
    ...defaultJobOptions(queueName),
    ...(options?.delay != null ? { delay: options.delay } : {}),
    ...(options?.jobId ? { jobId: options.jobId } : {}),
  };

  try {
    await queue.add(queueName, payload, jobOptions);
  } catch (err) {
    // Duplicate jobId while a prior job is still active/completed — safe to ignore.
    const message = err instanceof Error ? err.message : String(err);
    if (options?.jobId && /job.*exist|duplicate/i.test(message)) {
      return;
    }
    throw err;
  }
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
