import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { DateUtil } from '../common/utils/date.util';
import { ErrorCode } from '../common/constants/error-codes';
import { PrismaService } from '../prisma/prisma.service';
import { MonthlyReportQueryDto } from './dto/monthly-report-query.dto';
import { ReportsService } from './reports.service';

type Translation = { bn: string; en: string };
type Finding = {
  id: string;
  title: Translation;
  detail: Translation;
  source: 'rents' | 'expenses' | 'reports';
};

function money(value: Decimal, bn = false) {
  const formatted = value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d)\.)/g, ',');
  return '৳' + (bn ? formatted.replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[Number(digit)]) : formatted);
}

@Injectable()
export class LandlordInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
    private readonly config: ConfigService,
  ) {}

  async get(ownerId: string, query: MonthlyReportQueryDto, assist = false) {
    const now = new Date();
    const dhaka = DateUtil.nowInDhaka();
    const year = query.year ?? dhaka.getFullYear();
    const month = query.month ?? dhaka.getMonth() + 1;
    const previous = { year: month === 1 ? year - 1 : year, month: month === 1 ? 12 : month - 1 };
    const [current, prior] = await this.prisma.$transaction(async (db) => {
      if (query.propertyId && !await db.property.findFirst({
        where: { id: query.propertyId, ownerId, deletedAt: null },
        select: { id: true },
      })) {
        throw new NotFoundException({ errorCode: ErrorCode.PROPERTY_NOT_FOUND, message: 'বাড়ি পাওয়া যায়নি।' });
      }
      return Promise.all([
        this.reports.getMonthlyReport(ownerId, year, month, query.propertyId, db, now),
        this.reports.getMonthlyReport(ownerId, previous.year, previous.month, query.propertyId, db, now),
      ]);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    const { financial: f, counts } = current.data;
    const old = prior.data.financial;
    const findings: Finding[] = [];
    if (counts.totalRents === 0) {
      findings.push({
        id: 'no_invoices', source: 'rents',
        title: { en: 'No rent invoices', bn: 'ভাড়ার বিল নেই' },
        detail: { en: 'Review billing for the selected period before assessing collection performance.', bn: 'ভাড়া আদায়ের অবস্থা মূল্যায়নের আগে নির্বাচিত মাসের বিল যাচাই করুন।' },
      });
    }
    if (f.overdue.gt(0)) findings.push({
      id: 'overdue', source: 'rents',
      title: { en: 'Follow up on overdue rent', bn: 'মেয়াদোত্তীর্ণ ভাড়া আদায়ে যোগাযোগ করুন' },
      detail: {
        en: `${money(f.overdue)} remains overdue across ${counts.overdueCount} invoices. Review unpaid invoices and reminders.`,
        bn: `${money(f.overdue, true)} মেয়াদোত্তীর্ণ ভাড়া বাকি আছে (${String(counts.overdueCount).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[Number(d)])}টি বিল)। বকেয়া বিল ও রিমাইন্ডার যাচাই করুন।`,
      },
    });
    if (f.netCollection.lt(0)) findings.push({
      id: 'deficit', source: 'expenses',
      title: { en: 'Expenses exceed collections', bn: 'আদায়ের চেয়ে ব্যয় বেশি' },
      detail: { en: `Recorded expenses exceed collections by ${money(f.netCollection.abs())}. Review expenses and rent collections.`, bn: `আদায়ের চেয়ে নথিভুক্ত ব্যয় ${money(f.netCollection.abs(), true)} বেশি। ব্যয় ও ভাড়া আদায় যাচাই করুন।` },
    });
    const remainingCurrent = f.outstanding.minus(f.overdue);
    if (remainingCurrent.gt(0)) findings.push({
      id: 'outstanding', source: 'rents',
      title: { en: 'Track upcoming balances', bn: 'বাকি ভাড়ার হিসাব রাখুন' },
      detail: { en: `${money(remainingCurrent)} remains outstanding before or on its due date. Review upcoming payments.`, bn: `${money(remainingCurrent, true)} ভাড়া এখনও বাকি, যার পরিশোধের সময় শেষ হয়নি। আসন্ন পরিশোধগুলো যাচাই করুন।` },
    });
    if (f.expected.gt(0) && f.outstanding.eq(0)) findings.push({
      id: 'cleared', source: 'rents',
      title: { en: 'Rent balances cleared', bn: 'ভাড়ার বকেয়া পরিশোধিত' },
      detail: { en: 'All billed rent balances for the selected period are cleared.', bn: 'নির্বাচিত মাসের সব ভাড়ার বকেয়া পরিশোধিত হয়েছে।' },
    });
    if (f.collectionRate !== null && old.collectionRate !== null && f.collectionRate.lt(old.collectionRate)) findings.push({
      id: 'collection_decline', source: 'reports',
      title: { en: 'Collection rate is lower', bn: 'ভাড়া আদায়ের হার কমেছে' },
      detail: { en: 'The selected billing period has a lower current collection rate than the preceding period. Review the timing of unpaid invoices.', bn: 'আগের মাসের তুলনায় নির্বাচিত মাসের বর্তমান ভাড়া আদায়ের হার কম। বকেয়া বিলের পরিশোধের সময় যাচাই করুন।' },
    });
    if (f.expenses.gt(old.expenses) && old.expenses.gt(0)) findings.push({
      id: 'expense_increase', source: 'expenses',
      title: { en: 'Expenses increased', bn: 'ব্যয় বেড়েছে' },
      detail: { en: `Recorded expenses are ${money(f.expenses.minus(old.expenses))} higher than the preceding period. Review the expense ledger.`, bn: `আগের মাসের তুলনায় নথিভুক্ত ব্যয় ${money(f.expenses.minus(old.expenses), true)} বেশি। ব্যয়ের খাতা যাচাই করুন।` },
    });
    const aiAvailable = !!this.config.get<string>('openai.apiKey');
    const ranked = assist && findings.length > 1 && aiAvailable
      ? await this.prioritize(findings)
      : null;
    return {
      year, month, propertyId: query.propertyId ?? null, generatedAt: now,
      financial: f, counts,
      summary: {
        en: `Of ${money(f.expected)} billed for this period, ${money(f.collected)} has been collected and ${money(f.outstanding)} remains outstanding. Recorded expenses are ${money(f.expenses)}.`,
        bn: `এই মাসের মোট বিল ${money(f.expected, true)}। এর মধ্যে ${money(f.collected, true)} আদায় হয়েছে এবং ${money(f.outstanding, true)} বাকি রয়েছে। নথিভুক্ত ব্যয় ${money(f.expenses, true)}।`,
      },
      previous: { ...previous, financial: old, counts: prior.data.counts },
      findings: ranked ?? findings,
      source: ranked ? 'ai' : 'standard',
      aiAvailable,
    };
  }

  private async prioritize(findings: Finding[]): Promise<Finding[] | null> {
    const ids = findings.map(finding => finding.id);
    try {
      // Only generic condition codes cross the provider boundary. All text and
      // amounts are rendered locally, and the model cannot add or remove facts.
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.get<string>('openai.apiKey')}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          model: this.config.get<string>('openai.insightsModel'),
          store: false,
          input: `Rank these generic rental-management conditions in practical action order. Prioritize missing invoices and overdue balances, then expense review. Return each code exactly once: ${ids.join(', ')}.`,
          max_output_tokens: 250,
          text: { format: {
            type: 'json_schema', name: 'landlord_priorities', strict: true,
            schema: {
              type: 'object',
              properties: { order: { type: 'array', items: { type: 'string', enum: ids } } },
              required: ['order'], additionalProperties: false,
            },
          } },
        }),
      });
      if (!response.ok) return null;
      const result = await response.json();
      if (result.status !== 'completed') return null;
      const output = result.output?.find((item: { type: string }) => item.type === 'message')
        ?.content?.find((item: { type: string }) => item.type === 'output_text')?.text;
      const order: unknown = JSON.parse(output).order;
      if (!Array.isArray(order) || order.length !== ids.length ||
          new Set(order).size !== ids.length || order.some(id => !ids.includes(id))) return null;
      return order.map(id => findings.find(finding => finding.id === id)!);
    } catch {
      return null;
    }
  }
}
