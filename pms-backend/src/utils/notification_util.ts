// src/utils/notification_util.ts
import { Queue, JobsOptions } from 'bullmq';

const redisUrl = new URL(process.env.REDIS_URL || 'redis://127.0.0.1:6379');

export const REDIS_CONNECTION = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379)
};

export const EMAIL_QUEUE = 'emailQueue';
export const DEAD_LETTER_QUEUE = 'emailDeadLetter';

const EMAIL_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: 100,
  removeOnFail: 500
};

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));

export class NotificationUtil {
  private static queue: Queue | null = null;

  private static getQueue(): Queue {
    if (!NotificationUtil.queue) {
      NotificationUtil.queue = new Queue(EMAIL_QUEUE, {
        connection: { ...REDIS_CONNECTION, enableOfflineQueue: false },
        prefix: process.env.QUEUE_PREFIX || undefined
      });
    }
    return NotificationUtil.queue;
  }

  public static async enqueueEmails(recipients: string[], subject: string, html: string): Promise<void> {
    if (recipients.length === 0) return;

    await NotificationUtil.getQueue().addBulk(
      recipients.map((to) => ({ name: 'sendEmail', data: { to, subject, html }, opts: EMAIL_JOB_OPTIONS }))
    );
  }
}
