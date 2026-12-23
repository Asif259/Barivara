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
});
