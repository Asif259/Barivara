import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ErrorCode } from '../common/constants/error-codes';
import { DateUtil } from '../common/utils/date.util';
import { PrismaService } from '../prisma/prisma.service';
import { BillingScheduleDto } from './dto/billing-schedule.dto';
import { MonthlyRentsService } from './monthly-rents.service';

const scheduleSelect = {
  id: true,
  autoBillingEnabled: true,
  autoBillingDay: true,
  autoBillingPreviousMonth: true,
  autoBillingLastRunMonth: true,
} satisfies Prisma.UserSelect;

type OwnerSchedule = Prisma.UserGetPayload<{ select: typeof scheduleSelect }>;

function calendarMonth(now: Date) {
  return Number(DateUtil.formatDhaka(now, 'yyyyMM'));
}

function billingPeriod(cycle: number, previousMonth: boolean) {
  const year = Math.floor(cycle / 100);
  const month = cycle % 100;
  if (!previousMonth) return { year, month };
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

@Injectable()
export class BillingScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rents: MonthlyRentsService,
    private readonly config: ConfigService,
  ) {}

  private async owner(userId: string) {
    const owner = await this.prisma.user.findFirst({
      where: { id: userId, isActive: true, deletedAt: null },
      select: scheduleSelect,
    });
    if (!owner) throw new NotFoundException(ErrorCode.RESOURCE_NOT_FOUND);
    return owner;
  }

  private nextPeriod(owner: OwnerSchedule, previousMonth: boolean, now: Date) {
    const current = calendarMonth(now);
    // A completed calendar cycle stays completed even when preferences change.
    const last = owner.autoBillingLastRunMonth ?? 0;
    const cycle = Math.max(current, last);
    const next = last >= current
      ? (cycle % 100 === 12 ? (Math.floor(cycle / 100) + 1) * 100 + 1 : cycle + 1)
      : current;
    return billingPeriod(next, previousMonth);
  }

  async get(userId: string) {
    const owner = await this.owner(userId);
    return {
      enabled: owner.autoBillingEnabled,
      day: owner.autoBillingDay,
      previousMonth: owner.autoBillingPreviousMonth,
      lastRunMonth: owner.autoBillingLastRunMonth,
      schedulerAvailable: this.config.get<boolean>('automation.monthlyBillingEnabled') === true,
      nextPeriod: this.nextPeriod(owner, owner.autoBillingPreviousMonth, new Date()),
    };
  }

  async update(userId: string, dto: BillingScheduleDto) {
    const result = await this.prisma.user.updateMany({
      where: { id: userId, isActive: true, deletedAt: null },
      data: {
        autoBillingEnabled: dto.enabled,
        autoBillingDay: dto.day,
        autoBillingPreviousMonth: dto.previousMonth,
      },
    });
    if (!result.count) throw new NotFoundException(ErrorCode.RESOURCE_NOT_FOUND);
    return this.get(userId);
  }

  async preview(userId: string, dto: BillingScheduleDto) {
    const owner = await this.owner(userId);
    const period = this.nextPeriod(owner, dto.previousMonth, new Date());
    return this.rents.preview(userId, { ...period, periodOnly: true });
  }

  async runOwner(userId: string, now: Date) {
    const cycle = calendarMonth(now);
    const day = Number(DateUtil.formatDhaka(now, 'dd'));

    return this.prisma.$transaction(async (tx) => {
      const owner = await tx.user.findFirst({
        where: { id: userId, isActive: true, deletedAt: null, autoBillingEnabled: true },
        select: scheduleSelect,
      });
      if (!owner || owner.autoBillingDay > day || (owner.autoBillingLastRunMonth ?? 0) >= cycle) {
        return null;
      }

      // Claim the calendar cycle atomically. A concurrent scheduler or preference
      // update invalidates this predicate; invoice creation and the claim commit together.
      const claimed = await tx.user.updateMany({
        where: {
          id: userId,
          isActive: true,
          deletedAt: null,
          autoBillingEnabled: true,
          autoBillingDay: owner.autoBillingDay,
          autoBillingPreviousMonth: owner.autoBillingPreviousMonth,
          autoBillingLastRunMonth: owner.autoBillingLastRunMonth,
        },
        data: { autoBillingLastRunMonth: cycle },
      });
      if (!claimed.count) return null;

      const period = billingPeriod(cycle, owner.autoBillingPreviousMonth);
      return this.rents.generateInTransaction(
        tx, userId, { ...period, periodOnly: true }, 'scheduled',
      );
    });
  }

  async dueOwners(now: Date, afterId?: string) {
    const cycle = calendarMonth(now);
    const day = Number(DateUtil.formatDhaka(now, 'dd'));
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        autoBillingEnabled: true,
        autoBillingDay: { lte: day },
        OR: [
          { autoBillingLastRunMonth: null },
          { autoBillingLastRunMonth: { lt: cycle } },
        ],
        ...(afterId && { id: { gt: afterId } }),
      },
      orderBy: { id: 'asc' },
      take: 100,
      select: { id: true },
    });
  }
}
