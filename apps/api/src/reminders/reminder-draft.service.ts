import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GenerateReminderDraftDto } from './dto/reminder-automation.dto';

export const DEFAULT_DRAFT = {
  bn: 'আপনার মাসিক ভাড়ার বকেয়া পরিশোধের জন্য বিনীত অনুরোধ জানাচ্ছি। ইতিমধ্যে পরিশোধ করে থাকলে অনুগ্রহ করে জানাবেন। ধন্যবাদ।',
  en: 'Kindly arrange payment of your outstanding rent. If you have already paid, please let us know. Thank you.',
};

@Injectable()
export class ReminderDraftService {
  constructor(private readonly config: ConfigService) {}

  async generate(tone: GenerateReminderDraftDto['tone']) {
    const fallback = { ...DEFAULT_DRAFT, source: 'template' as const };
    const key = this.config.get<string>('openai.apiKey');
    if (!key) return fallback;

    try {
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model: this.config.get<string>('openai.reminderModel'),
          store: false,
          input: `Write a short, respectful, ${tone} rent payment reminder in Bangla and English. Only generic wording requesting payment of outstanding rent. Do not include names, numbers, dates, amounts, deadlines, links, payment instructions, threats, or invented facts. Account details will be appended separately.`,
          max_output_tokens: 600,
          text: {
            format: {
              type: 'json_schema',
              name: 'reminder_draft',
              strict: true,
              schema: {
                type: 'object',
                properties: { bn: { type: 'string' }, en: { type: 'string' } },
                required: ['bn', 'en'],
                additionalProperties: false,
              },
            },
          },
        }),
      });
      if (!response.ok) return fallback;
      const result = await response.json();
      if (result.status !== 'completed') return fallback;
      const content = result.output?.find(
        (item: { type: string }) => item.type === 'message',
      )?.content;
      const output = content?.find(
        (item: { type: string }) => item.type === 'output_text',
      )?.text;
      const draft = JSON.parse(output);
      const valid = (value: unknown): value is string =>
        typeof value === 'string' &&
        !!value.trim() &&
        value.length <= 500 &&
        !/[0-9০-৯]|https?:\/\/|www\./i.test(value);
      if (
        !valid(draft.bn) ||
        !valid(draft.en) ||
        !/[\u0980-\u09ff]/.test(draft.bn) ||
        !/[a-z]/i.test(draft.en)
      )
        return fallback;
      return { bn: draft.bn, en: draft.en, source: 'ai' as const };
    } catch {
      return fallback;
    }
  }
}
