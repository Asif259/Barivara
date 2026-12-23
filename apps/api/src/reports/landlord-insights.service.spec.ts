import { ConfigService } from '@nestjs/config';
import { Decimal } from 'decimal.js';
import { LandlordInsightsService } from './landlord-insights.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

describe('LandlordInsightsService', () => {
  const financial = {
    expected: new Decimal('1000.05'), collected: new Decimal('250.01'),
    outstanding: new Decimal('750.04'), overdue: new Decimal('750.04'),
    expenses: new Decimal('300.22'), netCollection: new Decimal('-50.21'),
    collectionRate: new Decimal('25'),
  };
  const report = { data: { financial, counts: { totalRents: 1, overdueCount: 1 } } };
  let config: ConfigService;
  let service: LandlordInsightsService;
  let provider: jest.SpyInstance;
  const property = { findFirst: jest.fn() };
  const reports = { getMonthlyReport: jest.fn() };

  beforeEach(() => {
    config = new ConfigService({ openai: { apiKey: 'test-only', insightsModel: 'test-model' } });
    property.findFirst.mockResolvedValue({ id: 'private-property-id' });
    reports.getMonthlyReport.mockResolvedValue(report);
    const prisma = { $transaction: jest.fn(callback => callback({ property })) };
    service = new LandlordInsightsService(prisma as unknown as PrismaService, reports as unknown as ReportsService, config);
    provider = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ order: ['deficit', 'overdue'] }) }] }],
      }),
    } as Response);
  });

  afterEach(() => jest.restoreAllMocks());

  it('builds deterministic bilingual facts without a provider call', async () => {
    const result = await service.get('private-owner-id', { year: 2026, month: 1 });
    expect(result.source).toBe('standard');
    expect(result.previous).toMatchObject({ year: 2025, month: 12 });
    expect(result.summary.en).toContain('750.04');
    expect(result.summary.bn).toContain('৭৫০.০৪');
    expect(result.findings.map(f => f.id)).toEqual(['overdue', 'deficit']);
    expect(provider).not.toHaveBeenCalled();
  });

  it('uses only condition codes and validates AI ordering', async () => {
    const result = await service.get('private-owner-id', { year: 2026, month: 1, propertyId: 'private-property-id' }, true);
    expect(result.source).toBe('ai');
    expect(result.findings.map(f => f.id)).toEqual(['deficit', 'overdue']);
    const payload = JSON.parse(provider.mock.calls[0][1].body);
    expect(payload.store).toBe(false);
    expect(payload.input).toContain('overdue, deficit');
    expect(JSON.stringify(payload)).not.toMatch(/private-owner-id|private-property-id|750\.04|1000\.05|2026/);
    expect(result.financial.netCollection.toFixed(2)).toBe('-50.21');
  });

  it('returns the full standard summary for invalid AI output and outages', async () => {
    provider.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"order":["overdue","overdue"]}' }] }],
      }),
    });
    expect((await service.get('owner', {}, true)).source).toBe('standard');
    provider.mockRejectedValueOnce(new Error('offline'));
    expect((await service.get('owner', {}, true)).findings.map(f => f.id)).toEqual(['overdue', 'deficit']);
  });

  it('rejects an unowned property before contacting AI', async () => {
    property.findFirst.mockResolvedValueOnce(null);
    await expect(service.get('owner', { propertyId: 'other' }, true)).rejects.toMatchObject({ status: 404 });
    expect(provider).not.toHaveBeenCalled();
  });

  it('falls back from invalid Groq ordering to validated Gemini ordering', async () => {
    config.set('groq.apiKey', 'groq-test');
    config.set('groq.insightsModel', 'groq-model');
    config.set('gemini.apiKey', 'gemini-test');
    config.set('gemini.insightsModel', 'gemini-model');
    provider.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ choices: [{ finish_reason: 'stop',
        message: { content: '{"order":["overdue","overdue"]}' },
      }] }),
    } as Response).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ candidates: [{ finishReason: 'STOP',
        content: { parts: [{ text: '{"order":["deficit","overdue"]}' }] },
      }] }),
    } as Response);
    const result = await service.get('private-owner-id', { propertyId: 'private-property-id' }, true);
    expect(result.aiAvailable).toBe(true);
    expect(result.source).toBe('ai');
    expect(result.findings.map(f => f.id)).toEqual(['deficit', 'overdue']);
    expect(provider).toHaveBeenCalledTimes(2);
    for (const [, options] of provider.mock.calls) {
      expect(options.body).not.toMatch(/private-owner-id|private-property-id|750\.04|1000\.05/);
    }
  });

});
