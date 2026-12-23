import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAiAvailable } from '../common/ai/structured-ai';
import { Prisma } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { isEmail } from 'class-validator';
import { DateUtil, TIMEZONE_DHAKA } from '../common/utils/date.util';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  PreviewReminderDto,
  ReminderScheduleDto,
} from './dto/reminder-automation.dto';
import { DEFAULT_DRAFT } from './reminder-draft.service';

const ownerSelect = {
  id: true,
  remindersEnabled: true,
  reminderOffsets: true,
  reminderHour: true,
  reminderDelivery: true,
  reminderLanguage: true,
  reminderDraftBn: true,
  reminderDraftEn: true,
  reminderEmailRecipients: true,
} satisfies Prisma.UserSelect;

const rentInclude = {
  agreement: {
    include: {
      tenant: { select: { id: true, name: true, email: true } },
      unit: { include: { property: { select: { name: true } } } },
    },
  },
} satisfies Prisma.MonthlyRentInclude;

type Rent = Prisma.MonthlyRentGetPayload<{ include: typeof rentInclude }>;
type Owner = Prisma.UserGetPayload<{ select: typeof ownerSelect }>;
const DAY_MS = 86400000;

export function reminderOffset(now: Date, due: Date) {
  const today = Date.parse(
    DateUtil.formatDhaka(now, 'yyyy-MM-dd') + 'T00:00:00Z',
  );
  const dueDay = Date.parse(
    DateUtil.formatDhaka(due, 'yyyy-MM-dd') + 'T00:00:00Z',
  );
  return (today - dueDay) / DAY_MS;
}

function formatDraft(rent: Rent, wording: string, language: string) {
  const bn = language === 'bn';
  const digits = (value: string) =>
    bn
      ? value.replace(/[0-9]/g, (digit) => '০১২৩৪৫৬৭৮৯'[Number(digit)])
      : value;
  const period = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(rent.year, rent.month - 1, 1)));
  const due = new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
    dateStyle: 'long',
    timeZone: TIMEZONE_DHAKA,
  }).format(rent.dueDate);
  const { tenant, unit } = rent.agreement;
  return [
    bn ? `প্রিয় ${tenant.name},` : `Dear ${tenant.name},`,
    wording,
    `${bn ? 'সম্পত্তি' : 'Property'}: ${unit.property.name}, ${unit.unitNumber}`,
    `${bn ? 'ভাড়ার মাস' : 'Rent period'}: ${period}`,
    `${bn ? 'বকেয়া' : 'Outstanding balance'}: ৳${digits(rent.remainingAmount.toFixed(2))}`,
    `${bn ? 'পরিশোধের তারিখ' : 'Due date'}: ${due}`,
  ].join('\n');
}

function eligibleRent(
  ownerId: string,
  now: Date,
): Prisma.MonthlyRentWhereInput {
  return {
    status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] },
    remainingAmount: { gt: 0 },
    agreement: {
      status: 'ACTIVE',
      deletedAt: null,
      startDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gte: now } }],
      tenant: { isActive: true, deletedAt: null },
      unit: {
        deletedAt: null,
        property: { ownerId, isActive: true, deletedAt: null },
      },
    },
  };
}

@Injectable()
export class ReminderAutomationService {
  private readonly logger = new Logger(ReminderAutomationService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly email: EmailService,
  ) {}

  private async recipients(userId: string) {
    const tenants = await this.prisma.tenant.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        email: { not: null },
        agreements: {
          some: {
            status: 'ACTIVE',
            deletedAt: null,
            unit: {
              deletedAt: null,
              property: { ownerId: userId, isActive: true, deletedAt: null },
            },
          },
        },
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });
    return tenants.flatMap((tenant) => {
      const email = tenant.email?.trim();
      return email && isEmail(email)
        ? [{ name: tenant.name, email, key: `${tenant.id}:${email}` }]
        : [];
    });
  }

  async get(userId: string) {
    const owner = await this.prisma.user.findFirst({
      where: { id: userId, isActive: true, deletedAt: null },
      select: ownerSelect,
    });
    if (!owner) throw new NotFoundException('Owner not found');
    const recipients = await this.recipients(userId);
    return {
      recipients,
      approvedRecipients: owner.reminderEmailRecipients.filter((key) =>
        recipients.some((recipient) => recipient.key === key),
      ),
      enabled: owner.remindersEnabled,
      offsets: owner.reminderOffsets,
      hour: owner.reminderHour,
      channel: owner.reminderDelivery,
      language: owner.reminderLanguage,
      bn: owner.reminderDraftBn ?? DEFAULT_DRAFT.bn,
      en: owner.reminderDraftEn ?? DEFAULT_DRAFT.en,
      schedulerAvailable:
        this.config.get<boolean>('automation.remindersEnabled') === true,
      emailAvailable: this.email.remindersAvailable,
      aiAvailable: isAiAvailable(this.config),
    };
  }

  async update(userId: string, dto: ReminderScheduleDto) {
    if (
      dto.enabled &&
      dto.channel === 'EMAIL' &&
      !this.email.remindersAvailable
    ) {
      throw new BadRequestException('Email delivery is not configured');
    }
    const recipients = await this.recipients(userId);
    const valid = new Set(recipients.map((recipient) => recipient.key));
    if (dto.approvedRecipients.some((recipient) => !valid.has(recipient)))
      throw new BadRequestException(
        'Recipient list changed. Reload preferences.',
      );
    if (
      dto.enabled &&
      dto.channel === 'EMAIL' &&
      !dto.approvedRecipients.length
    )
      throw new BadRequestException('Approve at least one email recipient');
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, isActive: true, deletedAt: null },
      data: {
        remindersEnabled: dto.enabled,
        reminderOffsets: [...dto.offsets].sort((a, b) => a - b),
        reminderHour: dto.hour,
        reminderDelivery: dto.channel,
        reminderLanguage: dto.language,
        reminderEmailRecipients: dto.approvedRecipients,
        reminderDraftBn: dto.bn.trim(),
        reminderDraftEn: dto.en.trim(),
      },
    });
    if (!updated.count) throw new NotFoundException('Owner not found');
    return this.get(userId);
  }

  async preview(userId: string, dto: PreviewReminderDto) {
    const rent = await this.prisma.monthlyRent.findFirst({
      where: { id: dto.monthlyRentId, ...eligibleRent(userId, new Date()) },
      include: rentInclude,
    });
    if (!rent) throw new NotFoundException('Eligible unpaid invoice not found');
    return {
      bn: formatDraft(rent, dto.bn, 'bn'),
      en: formatDraft(rent, dto.en, 'en'),
    };
  }

  async history(userId: string) {
    return this.prisma.reminder.findMany({
      where: { automationOwnerId: userId },
      select: {
        id: true,
        scheduledAt: true,
        sentAt: true,
        message: true,
        status: true,
        channel: true,
        deliveryError: true,
        tenant: { select: { name: true } },
      },
      orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
  }

  async run(now: Date) {
    // A crashed process may have submitted an email before recording its outcome.
    // Never automatically replay that delivery.
    await this.prisma.reminder.updateMany({
      where: {
        automationKey: { not: null },
        status: 'PENDING',
        deliveryClaimedAt: { lt: new Date(now.getTime() - 600000) },
      },
      data: { status: 'FAILED', deliveryError: 'DELIVERY_UNCONFIRMED' },
    });

    const hour = Number(DateUtil.formatDhaka(now, 'HH'));
    const today = DateUtil.formatDhaka(now, 'yyyy-MM-dd');
    const start = fromZonedTime(today + 'T00:00:00', TIMEZONE_DHAKA);
    const owners = await this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        remindersEnabled: true,
        reminderHour: { lte: hour },
      },
      select: ownerSelect,
    });
    let failed = 0;
    for (const owner of owners) {
      try {
        const rents = await this.prisma.monthlyRent.findMany({
          where: {
            ...eligibleRent(owner.id, now),
            OR: owner.reminderOffsets.map((offset) => ({
              dueDate: {
                gte: new Date(start.getTime() - offset * DAY_MS),
                lt: new Date(start.getTime() + (1 - offset) * DAY_MS),
              },
              reminders: {
                none: { automationKey: { endsWith: `:${offset}` } },
              },
            })),
          },
          select: { id: true },
        });
        for (const rent of rents) {
          try {
            await this.deliver(owner.id, rent.id, now);
          } catch {
            failed++;
          }
        }
      } catch {
        failed++;
      }
    }
    if (failed)
      this.logger.warn(
        `Reminder scan had ${failed} failures; unclaimed deliveries will be reconsidered on the next scan.`,
      );
  }

  private async deliver(ownerId: string, rentId: string, now: Date) {
    const claim = await this.prisma.$transaction(async (tx) => {
      // Serialize reminder claims with invoice cancellation.
      await tx.$queryRaw`SELECT id FROM monthly_rents WHERE id = ${rentId} FOR UPDATE`;
      // Read current preferences and outstanding amount immediately before claiming.
      const owner = await tx.user.findFirst({
        where: {
          id: ownerId,
          remindersEnabled: true,
          isActive: true,
          deletedAt: null,
        },
        select: ownerSelect,
      });
      const rent = await tx.monthlyRent.findFirst({
        where: { id: rentId, ...eligibleRent(ownerId, now) },
        include: rentInclude,
      });
      if (
        !owner ||
        !rent ||
        owner.reminderHour > Number(DateUtil.formatDhaka(now, 'HH'))
      )
        return null;
      const offset = reminderOffset(now, rent.dueDate);
      if (!owner.reminderOffsets.includes(offset)) return null;
      const key = `${rent.id}:${offset}`;
      const message = this.message(rent, owner);
      const channel = owner.reminderDelivery;
      const emailAddress = rent.agreement.tenant.email?.trim();
      if (
        channel === 'EMAIL' &&
        (!emailAddress ||
          !isEmail(emailAddress) ||
          !owner.reminderEmailRecipients.includes(
            `${rent.agreement.tenant.id}:${emailAddress}`,
          ))
      )
        return null;
      const emailError =
        channel === 'EMAIL' && !this.email.remindersAvailable
          ? 'EMAIL_UNAVAILABLE'
          : null;
      const delivered = channel === 'IN_APP';
      const scheduledAt = fromZonedTime(
        DateUtil.formatDhaka(now, 'yyyy-MM-dd') +
          `T${String(owner.reminderHour).padStart(2, '0')}:00:00`,
        TIMEZONE_DHAKA,
      );
      const result = await tx.reminder.createMany({
        data: [
          {
            automationKey: key,
            automationOwnerId: ownerId,
            monthlyRentId: rent.id,
            tenantId: rent.agreement.tenant.id,
            type:
              offset < 0
                ? 'UPCOMING_DUE'
                : offset === 0
                  ? 'DUE_TODAY'
                  : 'OVERDUE',
            channel,
            scheduledAt,
            message,
            deliveryClaimedAt: now,
            status: delivered ? 'SENT' : emailError ? 'FAILED' : 'PENDING',
            sentAt: delivered ? now : null,
            deliveryError: emailError,
          },
        ],
        skipDuplicates: true,
      });
      return result.count && channel === 'EMAIL' && !emailError && emailAddress
        ? { key, emailAddress }
        : null;
    });
    if (!claim) return;

    const [owner, rent] = await Promise.all([
      this.prisma.user.findFirst({
        where: {
          id: ownerId,
          remindersEnabled: true,
          isActive: true,
          deletedAt: null,
        },
        select: ownerSelect,
      }),
      this.prisma.monthlyRent.findFirst({
        where: { id: rentId, ...eligibleRent(ownerId, now) },
        include: rentInclude,
      }),
    ]);
    if (
      !owner ||
      !rent ||
      owner.reminderDelivery !== 'EMAIL' ||
      owner.reminderHour > Number(DateUtil.formatDhaka(now, 'HH')) ||
      !owner.reminderOffsets.includes(reminderOffset(now, rent.dueDate)) ||
      claim.key !== `${rent.id}:${reminderOffset(now, rent.dueDate)}` ||
      rent.agreement.tenant.email?.trim() !== claim.emailAddress ||
      !owner.reminderEmailRecipients.includes(
        `${rent.agreement.tenant.id}:${claim.emailAddress}`,
      )
    ) {
      await this.prisma.reminder.updateMany({
        where: { automationKey: claim.key, status: 'PENDING' },
        data: { status: 'CANCELLED', deliveryError: 'ELIGIBILITY_CHANGED' },
      });
      return;
    }
    const message = this.message(rent, owner);
    const current = await this.prisma.reminder.updateMany({
      where: { automationKey: claim.key, status: 'PENDING' },
      data: { message },
    });
    if (!current.count) return;
    const accepted = await this.email.sendRentReminder(
      claim.emailAddress,
      owner.reminderLanguage === 'bn'
        ? 'বাড়িভাড়া পরিশোধের রিমাইন্ডার'
        : 'Rent payment reminder',
      message,
    );
    await this.prisma.reminder.updateMany({
      where: { automationKey: claim.key, status: 'PENDING' },
      data: {
        status: accepted ? 'SENT' : 'FAILED',
        sentAt: accepted ? new Date() : null,
        deliveryError: accepted ? null : 'DELIVERY_UNCONFIRMED',
      },
    });
  }

  private message(rent: Rent, owner: Owner) {
    const wording =
      owner.reminderLanguage === 'bn'
        ? (owner.reminderDraftBn ?? DEFAULT_DRAFT.bn)
        : (owner.reminderDraftEn ?? DEFAULT_DRAFT.en);
    return formatDraft(rent, wording, owner.reminderLanguage);
  }
}
