import { Module } from '@nestjs/common';
import { MonthlyRentsService } from './monthly-rents.service';
import { OverdueRentScheduler } from './overdue-rent.scheduler';
import { BillingScheduleService } from './billing-schedule.service';
import { MonthlyBillingScheduler } from './monthly-billing.scheduler';
import { MonthlyRentsController } from './monthly-rents.controller';

@Module({
  controllers: [MonthlyRentsController],
  providers: [MonthlyRentsService, OverdueRentScheduler, BillingScheduleService, MonthlyBillingScheduler],
  exports: [MonthlyRentsService],
})
export class MonthlyRentsModule {}
