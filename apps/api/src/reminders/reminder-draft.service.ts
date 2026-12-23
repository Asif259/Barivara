import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateStructuredAi } from '../common/ai/structured-ai';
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
    const result = await generateStructuredAi(this.config, {
      purpose: 'reminder',
      name: 'reminder_draft',
      prompt: `Write a short, respectful, ${tone} rent payment reminder in Bangla and English. Only generic wording requesting payment of outstanding rent. Do not include names, numbers, dates, amounts, deadlines, links, payment instructions, threats, or invented facts. Account details will be appended separately.`,
      maxTokens: 600,
      schema: {
        type: 'object',
        properties: { bn: { type: 'string' }, en: { type: 'string' } },
        required: ['bn', 'en'],
        additionalProperties: false,
      },
    }, (value) => {
      const draft = value as { bn?: unknown; en?: unknown } | null;
      const valid = (text: unknown): text is string =>
        typeof text === 'string' &&
        !!text.trim() &&
        text.length <= 500 &&
        !/[0-9০-৯]|https?:\/\/|www\./i.test(text);
      if (!draft || !valid(draft.bn) || !valid(draft.en) ||
        !/[\u0980-\u09ff]/.test(draft.bn) || !/[a-z]/i.test(draft.en)) return null;
      return { bn: draft.bn, en: draft.en, source: 'ai' as const };
    });
    return result ?? fallback;
  }
}
