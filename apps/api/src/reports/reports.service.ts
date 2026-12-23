import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DateUtil, TIMEZONE_DHAKA } from '../common/utils/date.util';
import { fromZonedTime } from 'date-fns-tz';
import { DecimalUtil } from '../common/utils/decimal.util';
import { Decimal } from 'decimal.js';
import { Prisma, RentStatus } from '@prisma/client';
import { stringify } from 'csv-stringify';
import { ErrorCode } from '../common/constants/error-codes';

/**
 * Neutralises spreadsheet formula injection: a cell that starts with = + - @
 * (or tab/CR) is evaluated as a formula by Excel/Sheets. Prefixing a single
 * quote forces it to be read as text. Applied to free-text fields only.
 */
export function csvSafe(value: string | number): string {
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getMonthlyReport(
    userId: string,
    yearParam?: number,
    monthParam?: number,
    propertyId?: string,
    db: Prisma.TransactionClient = this.prisma,
    now = new Date(),
  ) {
    const nowDhaka = DateUtil.nowInDhaka();
    const year = yearParam || nowDhaka.getFullYear();
    const month = monthParam || nowDhaka.getMonth() + 1;

    const propertyWhere: Prisma.PropertyWhereInput = {
      ownerId: userId,
      deletedAt: null,
      ...(propertyId && { id: propertyId }),
    };

    const unitWhere: Prisma.UnitWhereInput = {
      property: propertyWhere,
      deletedAt: null,
    };

    // Monthly rents
    const monthlyRents = await db.monthlyRent.findMany({
      where: {
        agreement: {
          deletedAt: null,
          tenant: { deletedAt: null },
          unit: unitWhere,
        },
        status: { not: RentStatus.CANCELLED },
        year,
        month,
      },
      include: {
        agreement: {
          include: {
            tenant: { select: { name: true, phone: true } },
            unit: {
              select: {
                unitNumber: true,
                property: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    // Expenses for this month and property
    const first = (y: number, m: number) => fromZonedTime(
      `${y}-${String(m).padStart(2, '0')}-01T00:00:00`,
      TIMEZONE_DHAKA,
    );
    const startDate = first(year, month);
    const nextMonth = first(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1);

    const expenseWhere: Prisma.ExpenseWhereInput = {
      property: propertyWhere,
      deletedAt: null,
      expenseDate: {
        gte: startDate,
        lt: nextMonth,
      },
    };

    const expensesList = await db.expense.findMany({
      where: expenseWhere,
    });
    
    const totalExpense = expensesList.reduce(
      (sum, exp) => sum.plus(DecimalUtil.toDecimal(exp.amount)),
      new Decimal(0),
    );

    let expected = new Decimal(0);
    let collected = new Decimal(0);
    let outstanding = new Decimal(0);
    let overdue = new Decimal(0);

    let paidCount = 0;
    let partialCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;

    for (const rent of monthlyRents) {
      expected = expected.plus(DecimalUtil.toDecimal(rent.totalAmount));
      collected = collected.plus(DecimalUtil.toDecimal(rent.paidAmount));

      const remaining = DecimalUtil.toDecimal(rent.remainingAmount);
      outstanding = outstanding.plus(remaining);
      if (remaining.gt(0) && rent.dueDate < now) {
        overdueCount++;
        overdue = overdue.plus(remaining);
        continue;
      }

      switch (rent.status) {
        case RentStatus.PAID:
          paidCount++;
          break;
        case RentStatus.PARTIAL:
          partialCount++;
          break;
        case RentStatus.PENDING:
          pendingCount++;
          break;
        case RentStatus.OVERDUE:
          // A corrected due date can make a previously overdue invoice current again.
          if (rent.paidAmount.gt(0)) partialCount++;
          else pendingCount++;
          break;
      }
    }

    const totalExpenses = totalExpense;
    const netCollection = collected.minus(totalExpenses);

    return {
      message: `${month}/${year} মাসিক আর্থিক প্রতিবেদন`,
      data: {
        year,
        month,
        propertyId: propertyId || 'ALL',
        financial: {
          expected,
          collected,
          outstanding,
          overdue,
          expenses: totalExpenses,
          netCollection,
          collectionRate: expected.gt(0)
            ? collected.div(expected).mul(100).toDecimalPlaces(2)
            : null,
        },
        counts: {
          totalRents: monthlyRents.length,
          paidCount,
          partialCount,
          pendingCount,
          overdueCount,
        },
        rentDetails: monthlyRents,
        expenseDetails: expensesList,
      },
    };
  }

  async getTenantStatement(userId: string, tenantId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      include: {
        agreements: {
          where: {
            unit: {
              property: { ownerId: userId },
            },
            deletedAt: null,
          },
          include: {
            unit: {
              include: { property: true },
            },
            monthlyRents: {
              where: { status: { not: RentStatus.CANCELLED } },
              orderBy: [{ year: 'desc' }, { month: 'desc' }],
              include: {
                payments: {
                  where: { status: 'COMPLETED' },
                  orderBy: { paymentDate: 'desc' },
                },
              },
            },
          },
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException({
        errorCode: ErrorCode.TENANT_NOT_FOUND,
        message: 'ভাড়াটিয়া পাওয়া যায়নি।',
      });
    }

    if (tenant.agreements.length === 0) {
      throw new ForbiddenException({
        errorCode: ErrorCode.TENANT_ACCESS_DENIED,
        message: 'এই ভাড়াটিয়ার তথ্যে আপনার অ্যাক্সেস নেই।',
      });
    }

    let totalBilled = new Decimal(0);
    let totalPaid = new Decimal(0);
    const statementRecords: any[] = [];

    for (const agreement of tenant.agreements) {
      for (const rent of agreement.monthlyRents) {
        totalBilled = totalBilled.plus(DecimalUtil.toDecimal(rent.totalAmount));
        totalPaid = totalPaid.plus(DecimalUtil.toDecimal(rent.paidAmount));

        statementRecords.push({
          monthlyRentId: rent.id,
          month: rent.month,
          year: rent.year,
          unitNumber: agreement.unit.unitNumber,
          propertyName: agreement.unit.property.name,
          charges: {
            rent: DecimalUtil.toNumber(rent.rent),
            serviceFee: DecimalUtil.toNumber(rent.serviceFee),
            parkingFee: DecimalUtil.toNumber(rent.parkingFee),
            extraCharge: DecimalUtil.toNumber(rent.extraCharge),
            lateFee: DecimalUtil.toNumber(rent.lateFee),
            discount: DecimalUtil.toNumber(rent.discount),
          },
          totalAmount: DecimalUtil.toNumber(rent.totalAmount),
          paidAmount: DecimalUtil.toNumber(rent.paidAmount),
          remainingAmount: DecimalUtil.toNumber(rent.remainingAmount),
          dueDate: rent.dueDate,
          paidDate: rent.paidDate,
          status: rent.status,
          payments: rent.payments.map((p) => ({
            id: p.id,
            amount: DecimalUtil.toNumber(p.amount),
            method: p.paymentMethod,
            paymentDate: p.paymentDate,
            transactionId: p.transactionId,
          })),
        });
      }
    }

    const totalOutstanding = totalBilled.minus(totalPaid);

    return {
      message: 'ভাড়াটিয়া স্টেটমেন্ট',
      data: {
        tenant: {
          id: tenant.id,
          name: tenant.name,
          phone: tenant.phone,
          email: tenant.email,
        },
        summary: {
          totalBilled: totalBilled.toNumber(),
          totalPaid: totalPaid.toNumber(),
          totalOutstanding: (totalOutstanding.isNegative() ? new Decimal(0) : totalOutstanding).toNumber(),
        },
        records: statementRecords,
      },
    };
  }

  async getPropertyFinancial(userId: string, propertyId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId: userId, deletedAt: null },
    });

    if (!property) {
      throw new NotFoundException({
        errorCode: ErrorCode.PROPERTY_NOT_FOUND,
        message: 'বাড়ি পাওয়া যায়নি।',
      });
    }

    // DB aggregate for lifetime rent totals — avoids loading all rent rows into memory
    const rentTotals = await this.prisma.monthlyRent.aggregate({
      where: {
        status: { not: RentStatus.CANCELLED },
        agreement: {
          unit: { propertyId, deletedAt: null },
        },
      },
      _sum: { totalAmount: true, paidAmount: true },
    });

    const totalExpected = DecimalUtil.toDecimal(rentTotals._sum.totalAmount);
    const totalCollected = DecimalUtil.toDecimal(rentTotals._sum.paidAmount);
    const totalOutstanding = DecimalUtil.calculateRemaining(totalExpected, totalCollected);

    // Aggregate lifetime expenses
    const expensesSum = await this.prisma.expense.aggregate({
      where: { propertyId, deletedAt: null },
      _sum: { amount: true },
    });

    const totalExpenses = DecimalUtil.toDecimal(expensesSum._sum.amount || 0);
    const netProfit = totalCollected.minus(totalExpenses);

    return {
      message: 'বাড়ির আর্থিক প্রতিবেদন',
      data: {
        property: {
          id: property.id,
          name: property.name,
          address: property.address,
        },
        totalExpected: totalExpected.toNumber(),
        totalCollected: totalCollected.toNumber(),
        totalOutstanding: (totalOutstanding.isNegative() ? new Decimal(0) : totalOutstanding).toNumber(),
        totalExpenses: totalExpenses.toNumber(),
        netProfit: netProfit.toNumber(),
      },
    };
  }

  async exportMonthlyReportCsv(
    userId: string,
    year?: number,
    month?: number,
    propertyId?: string,
  ): Promise<string> {
    const report = await this.getMonthlyReport(userId, year, month, propertyId);
    const rentDetails = report.data.rentDetails;

    const records: any[] = [];
    records.push([
      'মাস/সাল',
      'বাড়ি',
      'ফ্ল্যাট/ইউনিট',
      'ভাড়াটিয়া',
      'ফোন',
      'মোট বিল (৳)',
      'পরিশোধ (৳)',
      'বকেয়া (৳)',
      'শেষ তারিখ',
      'অবস্থা',
    ]);

    for (const r of rentDetails) {
      records.push([
        `${r.month}/${r.year}`,
        csvSafe(r.agreement?.unit?.property?.name || ''),
        csvSafe(r.agreement?.unit?.unitNumber || ''),
        csvSafe(r.agreement?.tenant?.name || ''),
        r.agreement?.tenant?.phone || '',
        DecimalUtil.toFixed(r.totalAmount),
        DecimalUtil.toFixed(r.paidAmount),
        DecimalUtil.toFixed(r.remainingAmount),
        DateUtil.formatDhaka(r.dueDate, 'yyyy-MM-dd'),
        r.status,
      ]);
    }

    return new Promise((resolve, reject) => {
      stringify(records, (err, output) => {
        if (err) return reject(err);
        resolve(output);
      });
    });
  }
}
