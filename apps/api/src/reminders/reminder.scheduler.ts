import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReminderAutomationService } from './reminder-automation.service';

@Injectable()
export class ReminderScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ReminderScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly automation: ReminderAutomationService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('automation.remindersEnabled')) return;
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
    this.running = this.automation
      .run(now)
      .catch(() => this.logger.error('Reminder scan failed; will retry.'));
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }
}
