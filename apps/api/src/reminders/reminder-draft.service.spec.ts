import { ConfigService } from '@nestjs/config';
import { ReminderDraftService, DEFAULT_DRAFT } from './reminder-draft.service';
import { reminderOffset } from './reminder-automation.service';

describe('Reminder drafts and local calendar', () => {
  afterEach(() => jest.restoreAllMocks());

  it('computes offsets by Dhaka calendar days across UTC midnight', () => {
    const due = new Date('2026-12-31T17:59:59.999Z');
    expect(reminderOffset(new Date('2026-12-31T18:00:00Z'), due)).toBe(1);
    expect(reminderOffset(new Date('2026-12-31T00:05:00Z'), due)).toBe(0);
    expect(reminderOffset(new Date('2026-12-28T18:00:00Z'), due)).toBe(-2);
  });

  it('uses a template without a configured API key', async () => {
    const service = new ReminderDraftService(new ConfigService({}));
    expect(await service.generate('friendly')).toEqual({
      ...DEFAULT_DRAFT,
      source: 'template',
    });
  });

  it('returns validated bilingual structured AI output', async () => {
    const service = new ReminderDraftService(
      new ConfigService({
        openai: { apiKey: 'test-key', reminderModel: 'test-model' },
      }),
    );
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              { type: 'output_text', text: JSON.stringify(DEFAULT_DRAFT) },
            ],
          },
        ],
      }),
    } as Response);
    expect(await service.generate('formal')).toEqual({
      ...DEFAULT_DRAFT,
      source: 'ai',
    });
    const request = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(request).toMatchObject({ store: false, model: 'test-model' });
    expect(request.input).toContain('formal');
  });

  it('falls back when the provider supplies unsupported payment facts', async () => {
    const service = new ReminderDraftService(
      new ConfigService({
        openai: { apiKey: 'test-key', reminderModel: 'test-model' },
      }),
    );
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  bn: DEFAULT_DRAFT.bn,
                  en: 'Pay 100 now',
                }),
              },
            ],
          },
        ],
      }),
    } as Response);
    expect(await service.generate('friendly')).toEqual({
      ...DEFAULT_DRAFT,
      source: 'template',
    });
  });

  it('prefers Groq and falls back to Gemini on a rate limit without exposing account data', async () => {
    const config = new ConfigService({
      groq: { apiKey: 'groq-test', reminderModel: 'groq-model' },
      gemini: { apiKey: 'gemini-test', reminderModel: 'gemini-model' },
    });
    const service = new ReminderDraftService(config);
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: false, status: 429 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{
          finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(DEFAULT_DRAFT) }] },
        }] }),
      } as Response);
    expect(await service.generate('friendly')).toEqual({ ...DEFAULT_DRAFT, source: 'ai' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(fetchMock.mock.calls[1][0]).toContain('generativelanguage.googleapis.com');
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ 'x-goog-api-key': 'gemini-test' });
  });

  it('uses the template after invalid Groq output and a Gemini outage', async () => {
    const service = new ReminderDraftService(new ConfigService({
      groq: { apiKey: 'groq-test', reminderModel: 'groq-model' },
      gemini: { apiKey: 'gemini-test', reminderModel: 'gemini-model' },
      openai: { apiKey: 'paid-test', reminderModel: 'paid-model' },
    }));
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ finish_reason: 'stop',
          message: { content: JSON.stringify({ ...DEFAULT_DRAFT, en: 'Pay 100 now' }) },
        }] }),
      } as Response)
      .mockRejectedValueOnce(new Error('offline'));
    expect(await service.generate('formal')).toEqual({ ...DEFAULT_DRAFT, source: 'template' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

});
