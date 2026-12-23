import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MonthlyRentsService } from './monthly-rents.service';
import { OverdueRentScheduler } from './overdue-rent.scheduler';

describe('OverdueRentScheduler', () => {
  const cutoff = new Date('2026-01-01T00:00:00Z');
  let scheduler: OverdueRentScheduler;
  let findMany: jest.Mock;
  let refresh: jest.Mock;
  let getConfig: jest.Mock;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([{ id: 'owner-a' }, { id: 'owner-b' }]);
    refresh = jest.fn().mockResolvedValue({ count: 1 });
    getConfig = jest.fn().mockReturnValue(false);
    scheduler = new OverdueRentScheduler(
      { user: { findMany } } as unknown as PrismaService,
      { refreshOverdueStatuses: refresh } as unknown as MonthlyRentsService,
      { get: getConfig } as unknown as ConfigService,
    );
  });

  afterEach(async () => {
    await scheduler.onModuleDestroy();
    jest.useRealTimers();
  });

  it('does not start automatically when disabled', () => {
    scheduler.onApplicationBootstrap();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('runs on startup and every 15 minutes when enabled, then stops', async () => {
    jest.useFakeTimers();
    getConfig.mockReturnValue(true);

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(findMany).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(findMany).toHaveBeenCalledTimes(2);

    await scheduler.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('uses a fixed cutoff and paginates active owners with live properties', async () => {
    const owners = Array.from({ length: 100 }, (_, index) => ({
      id: `owner-${String(index).padStart(3, '0')}`,
    }));
    findMany.mockReset().mockResolvedValueOnce(owners).mockResolvedValueOnce([{ id: 'owner-z' }]);

    await scheduler.run(cutoff);

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        isActive: true,
        deletedAt: null,
        properties: { some: { deletedAt: null } },
      },
      orderBy: { id: 'asc' },
      select: { id: true },
      take: 100,
    });
    expect(findMany.mock.calls[1][0].where.id).toEqual({ gt: 'owner-099' });
    expect(refresh).toHaveBeenCalledTimes(101);
    expect(refresh).toHaveBeenLastCalledWith('owner-z', cutoff);
  });

  it('continues after an owner fails and retries on the next run', async () => {
    refresh.mockRejectedValueOnce(new Error('database unavailable'));

    await scheduler.run(cutoff);
    await scheduler.run(cutoff);

    expect(refresh.mock.calls).toEqual([
      ['owner-a', cutoff], ['owner-b', cutoff],
      ['owner-a', cutoff], ['owner-b', cutoff],
    ]);
  });

  it('skips an overlapping run and recovers after a database failure', async () => {
    let rejectQuery: (error: Error) => void = () => undefined;
    findMany.mockImplementationOnce(() => new Promise((_, reject) => {
      rejectQuery = reject;
    }));
    const first = scheduler.run(cutoff);

    await scheduler.run(cutoff);
    expect(findMany).toHaveBeenCalledTimes(1);
    rejectQuery(new Error('database unavailable'));
    await first;

    await scheduler.run(cutoff);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
