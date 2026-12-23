import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, Max, Min } from 'class-validator';

export class BillingScheduleDto {
  @ApiProperty({ default: false })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ minimum: 1, maximum: 28, default: 1 })
  @IsInt()
  @Min(1)
  @Max(28)
  day: number;

  @ApiProperty({ default: true, description: 'Bill the preceding calendar month' })
  @IsBoolean()
  previousMonth: boolean;
}
