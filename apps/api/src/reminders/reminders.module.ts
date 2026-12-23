import { Module } from '@nestjs/common';
import { RemindersService } from './reminders.service';
import { RemindersController } from './reminders.controller';

import { EmailModule } from '../email/email.module';
import { ReminderAutomationService } from './reminder-automation.service';
import { ReminderDraftService } from './reminder-draft.service';
import { ReminderScheduler } from './reminder.scheduler';

@Module({
  imports: [EmailModule],
  controllers: [RemindersController],
  providers: [RemindersService, ReminderAutomationService, ReminderDraftService, ReminderScheduler],
  exports: [RemindersService],
})
export class RemindersModule {}
