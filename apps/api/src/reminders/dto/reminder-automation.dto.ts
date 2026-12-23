import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ReminderDraftDto {
  @IsString()
  @MaxLength(500)
  @Matches(/\S/)
  bn: string;

  @IsString()
  @MaxLength(500)
  @Matches(/\S/)
  en: string;
}

export class ReminderScheduleDto extends ReminderDraftDto {
  @IsBoolean()
  enabled: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(-30, { each: true })
  @Max(30, { each: true })
  offsets: number[];

  @IsInt()
  @Min(0)
  @Max(23)
  hour: number;

  @IsIn(['IN_APP', 'EMAIL'])
  channel: 'IN_APP' | 'EMAIL';

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(350, { each: true })
  approvedRecipients: string[];

  @IsIn(['bn', 'en'])
  language: 'bn' | 'en';
}

export class GenerateReminderDraftDto {
  @IsIn(['friendly', 'formal'])
  tone: 'friendly' | 'formal';
}

export class PreviewReminderDto extends ReminderDraftDto {
  @IsUUID()
  monthlyRentId: string;
}
