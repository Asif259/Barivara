import { Module } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { LandlordInsightsService } from './landlord-insights.service';
import { ReportsController } from './reports.controller';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, LandlordInsightsService],
  exports: [ReportsService],
})
export class ReportsModule {}
