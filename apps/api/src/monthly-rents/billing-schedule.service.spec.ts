import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BillingScheduleService } from './billing-schedule.service';
import { MonthlyRentsService } from './monthly-rents.service';

describe('BillingScheduleService', () => {
  it('claims the January cycle at midnight in Dhaka and bills December', async () => {
    const user = {
      id: 'owner',
      autoBillingEnabled: true,
      autoBillingDay: 1,
      autoBillingPreviousMonth: true,
      autoBillingLastRunMonth: 202612,
    };
    const tx = {
      user: {
        findFirst: jest.fn().mockResolvedValue(user),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const rents = { generateInTransaction: jest.fn().mockResolvedValue({ generatedCount: 1 }) };
    const service = new BillingScheduleService(
      prisma as unknown as PrismaService,
      rents as unknown as MonthlyRentsService,
      new ConfigService(),
    );

    expect(await service.runOwner(user.id, new Date('2026-12-31T17:59:59Z'))).toBeNull();
    expect(tx.user.updateMany).not.toHaveBeenCalled();
    await service.runOwner(user.id, new Date('2026-12-31T18:00:00Z'));
    expect(tx.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { autoBillingLastRunMonth: 202701 },
    }));
    expect(rents.generateInTransaction).toHaveBeenCalledWith(
      tx, user.id, { year: 2026, month: 12, periodOnly: true }, 'scheduled',
    );
  });
});
