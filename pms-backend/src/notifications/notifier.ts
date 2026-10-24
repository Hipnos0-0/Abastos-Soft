// src/notifications/notifier.ts
import { NotificationUtil } from '../utils/notification_util';
import { HttpClient, HttpClientBuilder } from '../utils/http_client_builder';

export interface NotificationMessage {
  recipients: string[];
  subject: string;
  html: string;
}

export interface INotifier {
  readonly name: string;
  notify(message: NotificationMessage): Promise<void>;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

export const htmlToText = (html: string): string =>
  html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);

export class EmailNotifierAdapter implements INotifier {
  public readonly name = 'email';

  public async notify(message: NotificationMessage): Promise<void> {
    await NotificationUtil.enqueueEmails(message.recipients, message.subject, message.html);
  }
}

export class WebhookNotifierAdapter implements INotifier {
  public readonly name = 'webhook';

  constructor(private readonly client: HttpClient, private readonly path: string) {}

  public async notify(message: NotificationMessage): Promise<void> {
    await this.client.post(
      this.path,
      { subject: message.subject, text: htmlToText(message.html), recipientsCount: message.recipients.length },
      { retry: true }
    );
  }
}

export const createWebhookNotifier = (webhookUrl: string): WebhookNotifierAdapter => {
  const url = new URL(webhookUrl);
  const client = new HttpClientBuilder().setBaseUrl(url.origin).setTimeout(3000).setRetries(2, 300).build();
  return new WebhookNotifierAdapter(client, `${url.pathname}${url.search}`);
};

let notifiers: INotifier[] | null = null;

export const getNotifiers = (): INotifier[] => {
  if (!notifiers) {
    notifiers = [new EmailNotifierAdapter()];
    if (process.env.NOTIFY_WEBHOOK_URL) {
      notifiers.push(createWebhookNotifier(process.env.NOTIFY_WEBHOOK_URL));
    }
  }
  return notifiers;
};

export const resetNotifiers = (): void => {
  notifiers = null;
};

export const notifyAll = async (message: NotificationMessage, channels: INotifier[] = getNotifiers()): Promise<void> => {
  if (message.recipients.length === 0) return;

  const results = await Promise.allSettled(channels.map((channel) => channel.notify(message)));
  const failures = results.flatMap((result, index) =>
    result.status === 'rejected' ? [`${channels[index].name}: ${result.reason?.message ?? result.reason}`] : []
  );
  if (failures.length > 0) {
    throw new Error(failures.join('; '));
  }
};
