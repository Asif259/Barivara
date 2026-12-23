import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BillingScheduleService } from './billing-schedule.service';

@Injectable()
export class MonthlyBillingScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MonthlyBillingScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly billing: BillingScheduleService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('automation.monthlyBillingEnabled')) return;
    this.timer = setInterval(() => void this.run(), 15 * 60 * 1000);
    void this.run();
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  async run(now = new Date()) {
    if (this.stopping || this.running) return;
    this.running = this.generateDue(now).catch(() => {
      this.logger.error('Scheduled billing scan failed; will retry.');
    });
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }

  private async generateDue(now: Date) {
    let lastId: string | undefined;
    let generated = 0;
    let failed = 0;

    while (!this.stopping) {
      const owners = await this.billing.dueOwners(now, lastId);
      if (!owners.length) break;

      for (const owner of owners) {
        if (this.stopping) break;
        try {
          const result = await this.billing.runOwner(owner.id, now);
          generated += result?.generatedCount ?? 0;
        } catch {
          failed++;
        }
      }
      lastId = owners[owners.length - 1].id;
      if (owners.length < 100) break;
    }

    this.logger.log(`Scheduled billing: ${generated} invoices generated, ${failed} owners failed.`);
  }
}
