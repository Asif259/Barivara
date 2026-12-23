import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateReminderDto,
  UpdateReminderDto,
  ReminderQueryDto,
} from './dto';
import { ErrorCode } from '../common/constants/error-codes';
import { Prisma, ReminderStatus, RentStatus } from '@prisma/client';
import { buildOrderBy } from '../common/utils/order-by.util';

const REMINDER_SORT_FIELDS = ['scheduledAt', 'status', 'type', 'channel', 'createdAt'] as const;

@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateReminderDto) {
    // Caller must have a relationship with the tenant regardless of monthlyRentId.
    const tenantAccess = await this.prisma.tenant.findFirst({
      where: {
        id: dto.tenantId,
        deletedAt: null,
        OR: [
          { agreements: { some: { unit: { property: { ownerId: userId } } } } },
          { createdById: userId, agreements: { none: {} } },
        ],
      },
      select: { id: true },
    });

    if (!tenantAccess) {
      throw new ForbiddenException({
        errorCode: ErrorCode.TENANT_ACCESS_DENIED,
        message: 'এই ভাড়াটিয়ার জন্য রিমাইন্ডার তৈরি করার অনুমতি নেই।',
      });
    }

    return this.prisma.$transaction((tx) => this.createReminder(tx, userId, dto));
  }

  private async createReminder(tx: Prisma.TransactionClient, userId: string, dto: CreateReminderDto) {
    if (dto.monthlyRentId) {
      await tx.$queryRaw`SELECT id FROM monthly_rents WHERE id = ${dto.monthlyRentId} FOR UPDATE`;
      const rent = await tx.monthlyRent.findUnique({
        where: { id: dto.monthlyRentId },
        include: {
          agreement: {
            include: {
              unit: {
                include: { property: true },
              },
            },
          },
        },
      });

      if (!rent) {
        throw new NotFoundException({
          errorCode: ErrorCode.MONTHLY_RENT_NOT_FOUND,
          message: 'মাসিক ভাড়ার হিসাব পাওয়া যায়নি।',
        });
      }

      if (rent.agreement.unit.property.ownerId !== userId) {
        throw new ForbiddenException({
          errorCode: ErrorCode.PROPERTY_ACCESS_DENIED,
          message: 'এই সম্পত্তিতে আপনার অ্যাক্সেস নেই।',
        });
      }

      // The rent must belong to the tenant the reminder is addressed to.
      if (rent.agreement.tenantId !== dto.tenantId) {
        throw new ForbiddenException({
          errorCode: ErrorCode.TENANT_ACCESS_DENIED,
          message: 'এই ভাড়ার হিসাব উল্লিখিত ভাড়াটিয়ার নয়।',
        });
      }

      if (rent.status === RentStatus.CANCELLED) {
        throw new ConflictException({ errorCode: ErrorCode.INVALID_STATUS_TRANSITION });
      }

      // Check deduplication for same pending reminder
      const existing = await tx.reminder.findFirst({
        where: {
          monthlyRentId: dto.monthlyRentId,
          type: dto.type,
          status: ReminderStatus.PENDING,
          scheduledAt: new Date(dto.scheduledAt),
        },
      });

      if (existing) {
        throw new ConflictException({
          errorCode: ErrorCode.DUPLICATE_RESOURCE,
          message: 'এই সময়ের জন্য ইতিমধ্যে একটি রিমাইন্ডার নির্ধারিত আছে।',
        });
      }
    }

    const reminder = await tx.reminder.create({
      data: {
        tenantId: dto.tenantId,
        monthlyRentId: dto.monthlyRentId || null,
        type: dto.type || 'UPCOMING_DUE',
        channel: dto.channel || 'IN_APP',
        scheduledAt: new Date(dto.scheduledAt),
        message: dto.message,
        status: ReminderStatus.PENDING,
      },
    });

    return {
      message: 'রিমাইন্ডার সফলভাবে তৈরি করা হয়েছে',
      data: reminder,
    };
  }

  async findAll(userId: string, query: ReminderQueryDto) {
    const where: any = {
      OR: [
        { automationOwnerId: userId },
        { automationKey: null, monthlyRent: { agreement: { unit: { property: { ownerId: userId } } } } },
        { automationKey: null, monthlyRentId: null, tenant: {
          OR: [
            { agreements: { some: { unit: { property: { ownerId: userId } } } } },
            { createdById: userId, agreements: { none: {} } },
          ],
        } },
      ],
    };

    if (query.tenantId) {
      where.tenantId = query.tenantId;
    }

    if (query.monthlyRentId) {
      where.monthlyRentId = query.monthlyRentId;
    }

    if (query.type) {
      where.type = query.type;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.channel) {
      where.channel = query.channel;
    }

    const [total, reminders] = await Promise.all([
      this.prisma.reminder.count({ where }),
      this.prisma.reminder.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy: buildOrderBy(query.sortBy, REMINDER_SORT_FIELDS, query.sortOrder, { scheduledAt: 'desc' }),
        include: {
          tenant: {
            select: { id: true, name: true, phone: true },
          },
          monthlyRent: {
            select: {
              id: true,
              month: true,
              year: true,
              totalAmount: true,
              remainingAmount: true,
              dueDate: true,
              status: true,
            },
          },
        },
      }),
    ]);

    return {
      message: 'রিমাইন্ডারের তালিকা',
      data: reminders,
      meta: {
        page: query.page || 1,
        limit: query.limit || 20,
        total,
        totalPages: Math.ceil(total / (query.limit || 20)),
      },
    };
  }

  async findOne(userId: string, id: string) {
    const reminder = await this.prisma.reminder.findUnique({
      where: { id },
      include: {
        tenant: {
          include: {
            agreements: {
              where: {
                unit: {
                  property: { ownerId: userId },
                },
                deletedAt: null,
              },
              select: { id: true },
            },
          },
        },
        monthlyRent: {
          include: {
            agreement: {
              include: {
                unit: {
                  include: {
                    property: {
                      select: { ownerId: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!reminder) {
      throw new NotFoundException({
        errorCode: ErrorCode.REMINDER_NOT_FOUND,
        message: 'রিমাইন্ডার পাওয়া যায়নি।',
      });
    }

    const isRentOwner = reminder.monthlyRent?.agreement?.unit?.property?.ownerId === userId;
    const isTenantAgreementOwner = (reminder.tenant?.agreements?.length ?? 0) > 0;
    const isTenantCreator = (reminder.tenant as any)?.createdById === userId;

    const allowed = reminder.automationKey ? reminder.automationOwnerId === userId
      : reminder.monthlyRentId ? isRentOwner : isRentOwner || isTenantAgreementOwner || isTenantCreator;
    if (!allowed) {
      throw new ForbiddenException({
        errorCode: ErrorCode.AUTH_FORBIDDEN,
        message: 'এই রিমাইন্ডারে আপনার অ্যাক্সেস নেই।',
      });
    }

    return {
      message: 'রিমাইন্ডারের বিস্তারিত',
      data: reminder,
    };
  }

  async update(userId: string, id: string, dto: UpdateReminderDto) {
    const { data } = await this.findOne(userId, id);
    if (data.automationKey) throw new ConflictException('Automated reminders have an immutable delivery history.');
    const updated = await this.updateManualReminder(id, data.monthlyRentId, {
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.scheduledAt !== undefined && {
        scheduledAt: new Date(dto.scheduledAt),
      }),
      ...(dto.message !== undefined && { message: dto.message }),
    });

    return {
      message: 'রিমাইন্ডার হালনাগাদ করা হয়েছে',
      data: updated,
    };
  }

  async send(userId: string, id: string) {
    const { data } = await this.findOne(userId, id);
    if (data.automationKey) throw new ConflictException('Automated reminders have an immutable delivery history.');
    const updated = await this.updateManualReminder(id, data.monthlyRentId, {
      status: ReminderStatus.SENT,
      sentAt: new Date(),
    });

    return {
      message: 'রিমাইন্ডার সফলভাবে পাঠানো হয়েছে',
      data: updated,
    };
  }

  private async updateManualReminder(id: string, monthlyRentId: string | null, data: Prisma.ReminderUpdateInput) {
    return this.prisma.$transaction(async (tx) => {
      if (monthlyRentId) {
        await tx.$queryRaw`SELECT id FROM monthly_rents WHERE id = ${monthlyRentId} FOR UPDATE`;
        const rent = await tx.monthlyRent.findUnique({ where: { id: monthlyRentId }, select: { status: true } });
        if (rent?.status === RentStatus.CANCELLED) {
          throw new ConflictException({ errorCode: ErrorCode.INVALID_STATUS_TRANSITION });
        }
      }
      return tx.reminder.update({ where: { id }, data });
    });
  }
}
