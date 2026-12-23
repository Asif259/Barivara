import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MonthlyRentsService } from './monthly-rents.service';

const INTERVAL_MS = 15 * 60 * 1000;
const OWNER_BATCH_SIZE = 100;

@Injectable()
export class OverdueRentScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(OverdueRentScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rents: MonthlyRentsService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<boolean>('automation.overdueRentsEnabled') !== true) {
      return;
    }

    this.timer = setInterval(() => this.run(), INTERVAL_MS);
    void this.run();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  async run(cutoff = new Date()): Promise<void> {
    if (this.stopping || this.running) return;

    this.running = this.reconcile(cutoff).catch(() => {
      this.logger.error('Overdue rent reconciliation failed; will retry.');
    });
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }

  private async reconcile(cutoff: Date): Promise<void> {
    let lastOwnerId: string | undefined;
    let updated = 0;
    let failed = 0;

    while (!this.stopping) {
      const owners = await this.prisma.user.findMany({
        where: {
          isActive: true,
          deletedAt: null,
          properties: { some: { deletedAt: null } },
          ...(lastOwnerId && { id: { gt: lastOwnerId } }),
        },
        orderBy: { id: 'asc' },
        take: OWNER_BATCH_SIZE,
        select: { id: true },
      });

      for (const owner of owners) {
        if (this.stopping) break;
        try {
          const result = await this.rents.refreshOverdueStatuses(owner.id, cutoff);
          updated += result.count;
        } catch {
          failed++;
        }
      }

      if (owners.length < OWNER_BATCH_SIZE) break;
      lastOwnerId = owners[owners.length - 1].id;
    }

    this.logger.log(`Overdue rent reconciliation: ${updated} updated, ${failed} owners failed.`);
  }
}
