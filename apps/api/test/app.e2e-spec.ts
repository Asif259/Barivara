import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { PrismaService } from '../src/prisma/prisma.service';
import { RentStatus } from '@prisma/client';
import { OverdueRentScheduler } from '../src/monthly-rents/overdue-rent.scheduler';
import { MonthlyRentsService } from '../src/monthly-rents/monthly-rents.service';
import { BillingScheduleService } from '../src/monthly-rents/billing-schedule.service';
import { MonthlyBillingScheduler } from '../src/monthly-rents/monthly-billing.scheduler';
import { ReminderAutomationService } from '../src/reminders/reminder-automation.service';
import { EmailService } from '../src/email/email.service';
import { DateUtil } from '../src/common/utils/date.util';

describe('BariVara Core Milestone Flow (e2e)', () => {
  // Allow time for the real PostgreSQL transactions in CI.
  jest.setTimeout(30000);

  let app: INestApplication;
  let prisma: PrismaService;

  const now = DateUtil.nowInDhaka();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const previousMonth = new Date(Date.UTC(year, month - 2, 1, 12));
  const periodQuery = `year=${year}&month=${month}`;

  let ownerToken: string;
  let userBToken: string;
  let propertyId: string;
  let unitId: string;
  let tenantId: string;
  let monthlyRentId: string;
  let secondPaymentId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());

    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    // Clean up test data if prisma is connected
    try {
      if (ownerToken) {
        await prisma.user.deleteMany({
          where: { email: { in: ['e2e.owner@barivara.com', 'user.b@barivara.com'] } },
        });
      }
    } catch {
      // Ignore cleanup error if db not available
    }
    await app?.close();
  });

  it('1. GET /api/v1/health should return ok', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBeDefined();
  });

  it('2. POST /api/v1/auth/register should register Owner A', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'BariVara')
      .send({
        name: 'Asif Test Owner',
        email: 'e2e.owner@barivara.com',
        phone: '01700112233',
        password: 'Password123!',
      });

    if (res.status === 201) {
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toBeDefined();
      ownerToken = res.body.data.accessToken;
    } else if (res.status === 409) {
      // If user exists, login
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'BariVara')
        .send({
          identifier: 'e2e.owner@barivara.com',
          password: 'Password123!',
        })
        .expect(200);
      ownerToken = loginRes.body.data.accessToken;
    }
    expect(ownerToken).toBeDefined();
  });

  it('3. POST /api/v1/properties should create a new property for Owner A', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'E2E Green View Tower',
        address: 'House 10, Road 5, Dhanmondi, Dhaka',
        city: 'Dhaka',
        district: 'Dhaka',
        totalFloors: 5,
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBeDefined();
    propertyId = res.body.data.id;
  });

  it('4. POST /api/v1/properties/:propertyId/units should create a unit', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/properties/${propertyId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitNumber: '4A',
        floor: 4,
        unitType: 'APARTMENT',
        bedrooms: 3,
        bathrooms: 2,
        monthlyBaseRent: 20000,
        defaultServiceFee: 3000,
        defaultParkingFee: 2000,
        defaultExtraCharge: 500,
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.status).toBe('VACANT');
    unitId = res.body.data.id;
  });

  it('5. POST /api/v1/tenants should create a tenant', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Kamal Hossain',
        phone: '01899112233',
        email: 'kamal.test@example.com',
        occupation: 'Software Engineer',
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBeDefined();
    tenantId = res.body.data.id;
  });

  it('6. POST /api/v1/rental-agreements should create agreement and set unit to OCCUPIED', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/rental-agreements')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        tenantId,
        unitId,
        monthlyRent: 20000,
        serviceFee: 3000,
        parkingFee: 2000,
        extraCharge: 500,
        dueDay: 5,
        securityDeposit: 40000,
        startDate: previousMonth.toISOString(),
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBeDefined();
    expect(res.body.data.status).toBe('ACTIVE');

    // Verify unit status is now OCCUPIED
    const unitRes = await request(app.getHttpServer())
      .get(`/api/v1/units/${unitId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(unitRes.body.data.status).toBe('OCCUPIED');
  });

  it('7. POST /api/v1/monthly-rents/generate should generate current-month rent (৳25,500 total)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/monthly-rents/generate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        year,
        month,
        propertyId,
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.generatedCount).toBeGreaterThanOrEqual(1);

    // Retrieve generated monthly rent
    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/monthly-rents?propertyId=${propertyId}&${periodQuery}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(listRes.body.data.length).toBeGreaterThanOrEqual(1);
    const rent = listRes.body.data[0];
    monthlyRentId = rent.id;

    expect(rent.totalAmount).toBe(25500);
    expect(rent.paidAmount).toBe(0);
    expect(rent.remainingAmount).toBe(25500);
    expect(rent.status).toBe('PENDING');
  });

  it('8. POST /api/v1/payments - Record ৳20,000 partial payment -> total=25,500, paid=20,000, remaining=5,500, status=PARTIAL', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        monthlyRentId,
        amount: 20000,
        paymentMethod: 'CASH',
        note: 'Monthly partial rent',
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    const monthlyRent = res.body.data.monthlyRent;
    expect(monthlyRent.totalAmount).toBe(25500);
    expect(monthlyRent.paidAmount).toBe(20000);
    expect(monthlyRent.remainingAmount).toBe(5500);
    expect(monthlyRent.status).toBe('PARTIAL');
  });

  it('9. POST /api/v1/payments - Record remaining ৳5,500 -> total=25,500, paid=25,500, remaining=0, status=PAID', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        monthlyRentId,
        amount: 5500,
        paymentMethod: 'BKASH',
        transactionId: 'BKASH-E2E-001',
        note: 'Monthly final payment',
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    secondPaymentId = res.body.data.payment.id;
    const monthlyRent = res.body.data.monthlyRent;
    expect(monthlyRent.totalAmount).toBe(25500);
    expect(monthlyRent.paidAmount).toBe(25500);
    expect(monthlyRent.remainingAmount).toBe(0);
    expect(monthlyRent.status).toBe('PAID');
    expect(monthlyRent.paidDate).toBeDefined();
  });

  it('10. GET /api/v1/dashboard/overview should reflect collected ৳25,500 and 1 PAID unit', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/dashboard/overview?propertyId=${propertyId}&${periodQuery}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(res.body.success).toBe(true);
    const data = res.body.data;
    expect(data.currentMonth.expected).toBe(25500);
    expect(data.currentMonth.collected).toBe(25500);
    expect(data.currentMonth.outstanding).toBe(0);
    expect(data.currentMonth.paidCount).toBe(1);
  });

  it('11. POST /api/v1/payments/:id/reverse should reverse second payment and restore PARTIAL status', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/payments/${secondPaymentId}/reverse`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    expect(res.body.success).toBe(true);
    const monthlyRent = res.body.data.monthlyRent;
    expect(monthlyRent.totalAmount).toBe(25500);
    expect(monthlyRent.paidAmount).toBe(20000);
    expect(monthlyRent.remainingAmount).toBe(5500);
    expect(monthlyRent.status).toBe('PARTIAL');
  });

  it('12. Authorization Isolation: User B cannot access User A property or record payment for User A rent', async () => {
    // Register User B
    const userBRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Requested-With', 'BariVara')
      .send({
        name: 'User B',
        email: 'user.b@barivara.com',
        phone: '01600112233',
        password: 'Password123!',
      });

    if (userBRes.status === 201) {
      userBToken = userBRes.body.data.accessToken;
    } else {
      const loginB = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Requested-With', 'BariVara')
        .send({ identifier: 'user.b@barivara.com', password: 'Password123!' });
      userBToken = loginB.body.data.accessToken;
    }

    // User B attempts to access User A's property -> Forbidden / Denied
    await request(app.getHttpServer())
      .get(`/api/v1/properties/${propertyId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    // User B attempts to record payment on User A's rent -> Forbidden / Denied
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        monthlyRentId,
        amount: 1000,
        paymentMethod: 'CASH',
      })
      .expect(403);
  });
  it('13. Reconciles only overdue unpaid rents and preserves concurrent payment totals', async () => {
    const scheduler = app.get(OverdueRentScheduler);
    const rents = app.get(MonthlyRentsService);
    const existing = await prisma.monthlyRent.findUniqueOrThrow({
      where: { id: monthlyRentId },
    });
    const cutoff = new Date();
    const overdueDate = new Date(cutoff.getTime() - 60_000);
    const statuses = [
      { status: RentStatus.PENDING, remainingAmount: 100, dueDate: overdueDate },
      { status: RentStatus.PARTIAL, remainingAmount: 50, dueDate: overdueDate },
      { status: RentStatus.PAID, remainingAmount: 0, dueDate: overdueDate },
      { status: RentStatus.CANCELLED, remainingAmount: 100, dueDate: overdueDate },
      { status: RentStatus.PENDING, remainingAmount: 100, dueDate: cutoff },
    ];
    const records = await Promise.all(statuses.map((entry, index) =>
      prisma.monthlyRent.create({
        data: {
          agreementId: existing.agreementId,
          year: 2000,
          month: index + 1,
          rent: 100,
          totalAmount: 100,
          paidAmount: entry.status === RentStatus.CANCELLED ? 0 : 100 - entry.remainingAmount,
          ...entry,
        },
      }),
    ));
    const userB = await prisma.user.findUniqueOrThrow({
      where: { email: 'user.b@barivara.com' },
    });

    expect((await rents.refreshOverdueStatuses(userB.id, cutoff)).count).toBe(0);
    await prisma.monthlyRent.update({
      where: { id: monthlyRentId },
      data: { dueDate: overdueDate },
    });

    const payment = request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ monthlyRentId, amount: 5500, paymentMethod: 'CASH' })
      .expect(201);
    await Promise.all([scheduler.run(cutoff), payment]);

    const updated = await prisma.monthlyRent.findMany({
      where: { id: { in: records.map((record) => record.id) } },
      orderBy: { month: 'asc' },
    });
    expect(updated.map((rent) => rent.status)).toEqual([
      RentStatus.OVERDUE, RentStatus.OVERDUE, RentStatus.PAID,
      RentStatus.CANCELLED, RentStatus.PENDING,
    ]);
    expect(updated.map((rent) => Number(rent.remainingAmount))).toEqual([100, 50, 0, 100, 100]);
    const paid = await prisma.monthlyRent.findUniqueOrThrow({ where: { id: monthlyRentId } });
    expect(paid.status).toBe(RentStatus.PAID);
    expect(Number(paid.paidAmount)).toBe(25500);
    expect(Number(paid.remainingAmount)).toBe(0);

    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'e2e.owner@barivara.com' } });
    expect((await rents.refreshOverdueStatuses(owner.id, cutoff)).count).toBe(0);
  });

  it('14. Previews and schedules one monthly invoice with atomic retries and owner isolation', async () => {
    const billing = app.get(BillingScheduleService);
    const rents = app.get(MonthlyRentsService);
    const scheduler = app.get(MonthlyBillingScheduler);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'e2e.owner@barivara.com' } });
    const userB = await prisma.user.findUniqueOrThrow({ where: { email: 'user.b@barivara.com' } });
    const agreement = await prisma.monthlyRent.findUniqueOrThrow({ where: { id: monthlyRentId } });
    const endpoint = '/api/v1/monthly-rents';
    const preferences = { enabled: true, day: 5, previousMonth: false };
    const runDate = new Date(Date.UTC(year, month, 5, 0));
    const next = { year: runDate.getUTCFullYear(), month: runDate.getUTCMonth() + 1, periodOnly: true };
    const cycle = next.year * 100 + next.month;
    const before = await prisma.monthlyRent.count({ where: { agreementId: agreement.agreementId } });

    await request(app.getHttpServer()).get(endpoint + '/billing-schedule')
      .set('Authorization', `Bearer ${ownerToken}`).expect(200)
      .expect(({ body }) => expect(body.data).toMatchObject({ enabled: false, day: 1, previousMonth: true }));
    await request(app.getHttpServer()).patch(endpoint + '/billing-schedule')
      .set('Authorization', `Bearer ${ownerToken}`).send({ ...preferences, day: 29 }).expect(400);
    await request(app.getHttpServer()).patch(endpoint + '/billing-schedule')
      .set('Authorization', `Bearer ${ownerToken}`).send(preferences).expect(200);
    await request(app.getHttpServer()).get(endpoint + '/billing-schedule')
      .set('Authorization', `Bearer ${userBToken}`).expect(200)
      .expect(({ body }) => expect(body.data.enabled).toBe(false));
    await request(app.getHttpServer()).post(endpoint + '/billing-schedule/preview')
      .set('Authorization', `Bearer ${ownerToken}`).send(preferences).expect(201)
      .expect(({ body }) => expect(body.data).toMatchObject({ year, month, periodOnly: true, existingCount: 1 }));
    await request(app.getHttpServer()).post(endpoint + '/preview')
      .set('Authorization', `Bearer ${ownerToken}`).send(next).expect(201)
      .expect(({ body }) => expect(body.data).toMatchObject({
        ...next, invoiceCount: 1, existingCount: 0, totalAmount: 25500,
      }));
    await request(app.getHttpServer()).post(endpoint + '/preview')
      .set('Authorization', `Bearer ${userBToken}`).send({ ...next, propertyId }).expect(201)
      .expect(({ body }) => expect(body.data).toMatchObject({ invoiceCount: 0, totalAmount: 0 }));
    expect(await prisma.monthlyRent.count({ where: { agreementId: agreement.agreementId } })).toBe(before);
    expect(await billing.runOwner(owner.id, new Date(Date.UTC(year, month, 4, 0)))).toBeNull();
    expect(await billing.runOwner(userB.id, runDate)).toBeNull();

    const failure = jest.spyOn(rents, 'generateInTransaction').mockRejectedValueOnce(new Error('Simulated failure'));
    await expect(billing.runOwner(owner.id, runDate)).rejects.toThrow('Simulated failure');
    failure.mockRestore();
    expect((await billing.get(owner.id)).lastRunMonth).toBeNull();

    await Promise.all([scheduler.run(runDate), billing.runOwner(owner.id, runDate)]);
    expect((await billing.get(owner.id)).lastRunMonth).toBe(cycle);
    expect(await billing.runOwner(owner.id, runDate)).toBeNull();
    expect(await prisma.monthlyRent.count({ where: { agreementId: agreement.agreementId } })).toBe(before + 1);
    const invoice = await prisma.monthlyRent.findUniqueOrThrow({
      where: { agreementId_year_month: { agreementId: agreement.agreementId, year: next.year, month: next.month } },
    });
    expect(Number(invoice.totalAmount)).toBe(25500);
    await request(app.getHttpServer()).post(endpoint + '/preview')
      .set('Authorization', `Bearer ${ownerToken}`).send(next).expect(201)
      .expect(({ body }) => expect(body.data).toMatchObject({ invoiceCount: 0, existingCount: 1, totalAmount: 0 }));
    await request(app.getHttpServer()).post(endpoint + '/generate')
      .set('Authorization', `Bearer ${ownerToken}`).send(next).expect(201)
      .expect(({ body }) => expect(body.data.generatedCount).toBe(0));
    const audits = await prisma.auditLog.findMany({
      where: { userId: owner.id, action: 'RENT_GENERATED', metadata: { path: ['source'], equals: 'scheduled' } },
    });
    expect(audits).toHaveLength(1);
  });

  it('15. Generates bilingual drafts and schedules one reminder per invoice offset with owner isolation', async () => {
    const base = '/api/v1/reminders/automation';
    const automation = app.get(ReminderAutomationService);
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'e2e.owner@barivara.com' } });
    const original = await prisma.monthlyRent.findUniqueOrThrow({ where: { id: monthlyRentId } });
    const runDate = new Date();
    const invoice = await prisma.monthlyRent.create({
      data: { agreementId: original.agreementId, year: 2001, month: 1, rent: 1000,
        totalAmount: 1000, paidAmount: 250, remainingAmount: 750, status: 'PARTIAL', dueDate: runDate },
    });
    await request(app.getHttpServer()).get(base).set('Authorization', `Bearer ${ownerToken}`).expect(200)
      .expect(({ body }) => expect(body.data).toMatchObject({ enabled: false, offsets: [-3, 0, 3] }));
    const drafts = await request(app.getHttpServer()).post(base + '/drafts')
      .set('Authorization', `Bearer ${ownerToken}`).send({ tone: 'friendly' }).expect(201);
    expect(drafts.body.data.source).toBe('template');
    const { bn, en } = drafts.body.data;
    const prefs = { enabled: true, offsets: [0], hour: 0, channel: 'IN_APP', language: 'en', bn, en, approvedRecipients: [] };
    await request(app.getHttpServer()).patch(base).set('Authorization', `Bearer ${ownerToken}`)
      .send({ ...prefs, offsets: [0, 0] }).expect(400);
    await request(app.getHttpServer()).patch(base).set('Authorization', `Bearer ${ownerToken}`).send(prefs).expect(200);
    const preview = { monthlyRentId: invoice.id, bn, en };
    await request(app.getHttpServer()).post(base + '/preview').set('Authorization', `Bearer ${ownerToken}`)
      .send(preview).expect(201).expect(({ body }) => {
        expect(body.data.en).toContain('750.00');
        expect(body.data.bn).toContain('৭৫০.০০');
      });
    await request(app.getHttpServer()).post(base + '/preview').set('Authorization', `Bearer ${userBToken}`).send(preview).expect(404);
    await Promise.all([automation.run(runDate), automation.run(runDate)]);
    const records = await prisma.reminder.findMany({ where: { monthlyRentId: invoice.id } });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 'SENT', channel: 'IN_APP', automationOwnerId: owner.id });
    expect(records[0].message).toContain('750.00');
    expect(await prisma.reminder.count({ where: { monthlyRentId, automationKey: { not: null } } })).toBe(0);
    await request(app.getHttpServer()).get(base + '/history').set('Authorization', `Bearer ${userBToken}`)
      .expect(200).expect(({ body }) => expect(body.data).toEqual([]));
    await request(app.getHttpServer()).get('/api/v1/reminders/' + records[0].id)
      .set('Authorization', `Bearer ${userBToken}`).expect(403);
    await request(app.getHttpServer()).patch('/api/v1/reminders/' + records[0].id)
      .set('Authorization', `Bearer ${ownerToken}`).send({ status: 'PENDING' }).expect(409);

    // Mock the transport: only explicitly approved tenant email is accepted.
    const email = app.get(EmailService);
    const availability = jest.spyOn(email, 'remindersAvailable', 'get').mockReturnValue(true);
    const send = jest.spyOn(email, 'sendRentReminder').mockResolvedValue(true);
    try {
      await prisma.tenant.update({ where: { id: tenantId }, data: { email: 'tenant@example.invalid' } });
      const next = new Date(runDate.getTime() + 86400000);
      const nextInvoice = await prisma.monthlyRent.create({
        data: { agreementId: original.agreementId, year: 2001, month: 2, rent: 100,
          totalAmount: 100, remainingAmount: 100, dueDate: next },
      });
      await request(app.getHttpServer()).patch(base).set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...prefs, channel: 'EMAIL' }).expect(400);
      await request(app.getHttpServer()).patch(base).set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...prefs, channel: 'EMAIL', approvedRecipients: [`${tenantId}:tenant@example.invalid`] }).expect(200);
      await Promise.all([automation.run(next), automation.run(next)]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith('tenant@example.invalid', expect.any(String), expect.stringContaining('100.00'));
      expect(await prisma.reminder.findFirst({ where: { monthlyRentId: nextInvoice.id } })).toMatchObject({ status: 'SENT', channel: 'EMAIL' });
      await prisma.tenant.update({ where: { id: tenantId }, data: { email: 'changed@example.invalid' } });
      const later = new Date(next.getTime() + 86400000);
      await prisma.monthlyRent.create({
        data: { agreementId: original.agreementId, year: 2001, month: 3, rent: 100,
          totalAmount: 100, remainingAmount: 100, dueDate: later },
      });
      await automation.run(later);
      expect(send).toHaveBeenCalledTimes(1);

      // Explicitly re-approve the changed email; ambiguous delivery must not be replayed.
      await request(app.getHttpServer()).patch(base).set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...prefs, channel: 'EMAIL', approvedRecipients: [`${tenantId}:changed@example.invalid`] }).expect(200);
      send.mockResolvedValueOnce(false);
      await automation.run(later);
      await automation.run(later);
      expect(send).toHaveBeenCalledTimes(2);
      expect(await prisma.reminder.findFirst({ where: { automationOwnerId: owner.id,
        status: 'FAILED', deliveryError: 'DELIVERY_UNCONFIRMED' } })).not.toBeNull();
    } finally {
      availability.mockRestore();
      send.mockRestore();
    }
  });

  it('16. Summarizes accurate bilingual financial records for the selected owner and Dhaka period', async () => {
    const original = await prisma.monthlyRent.findUniqueOrThrow({ where: { id: monthlyRentId } });
    await prisma.monthlyRent.createMany({ data: [
      { agreementId: original.agreementId, year: 2002, month: 1, rent: '1000.05',
        totalAmount: '1000.05', paidAmount: '250.01', remainingAmount: '750.04',
        dueDate: new Date('2002-02-10T17:59:59.999Z'), status: 'PARTIAL' },
      { agreementId: original.agreementId, year: 2001, month: 12, rent: 200,
        totalAmount: 200, paidAmount: 200, remainingAmount: 0,
        dueDate: new Date('2002-01-10T17:59:59.999Z'), status: 'PAID' },
      { agreementId: original.agreementId, year: 2002, month: 2, rent: 999,
        totalAmount: 999, remainingAmount: 999, dueDate: new Date('2002-03-10T17:59:59.999Z'), status: 'CANCELLED' },
    ] });
    await prisma.expense.createMany({ data: [
      { propertyId, category: 'MAINTENANCE', amount: '300.22', expenseDate: new Date('2001-12-31T18:00:00.000Z') },
      { propertyId, category: 'MAINTENANCE', amount: '99.99', expenseDate: new Date('2002-01-31T18:00:00.000Z') },
      { propertyId, category: 'MAINTENANCE', amount: '60', expenseDate: new Date('2002-01-15T00:00:00.000Z'), deletedAt: new Date() },
    ] });
    const path = '/api/v1/reports/monthly/insights';
    const query = `?year=2002&month=1&propertyId=${propertyId}`;
    const res = await request(app.getHttpServer()).get(path + query)
      .set('Authorization', `Bearer ${ownerToken}`).expect(200);
    expect(res.body.data).toMatchObject({
      source: 'standard', aiAvailable: false,
      financial: { expected: 1000.05, collected: 250.01, outstanding: 750.04,
        overdue: 750.04, expenses: 300.22, netCollection: -50.21, collectionRate: 25 },
      counts: { totalRents: 1, overdueCount: 1 },
      previous: { year: 2001, month: 12, financial: { collectionRate: 100 } },
    });
    expect(res.body.data.summary.bn).toContain('৭৫০.০৪');
    expect(res.body.data.summary.en).toContain('750.04');
    expect(res.body.data.findings.map((f: { id: string }) => f.id)).toEqual(['overdue', 'deficit', 'collection_decline']);
    await request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${ownerToken}`)
      .send({ year: 2002, month: 1, propertyId }).expect(201)
      .expect(({ body }) => expect(body.data.source).toBe('standard'));
    await request(app.getHttpServer()).get(path + query)
      .set('Authorization', `Bearer ${userBToken}`).expect(404);
    await request(app.getHttpServer()).get(path + '?year=2002&month=1')
      .set('Authorization', `Bearer ${userBToken}`).expect(200)
      .expect(({ body }) => expect(body.data.financial.expected).toBe(0));
    await request(app.getHttpServer()).get(path + '?year=2002&month=2')
      .set('Authorization', `Bearer ${ownerToken}`).expect(200)
      .expect(({ body }) => expect(body.data).toMatchObject({
        financial: { expected: 0, collectionRate: null, expenses: 99.99 },
        counts: { totalRents: 0 },
      }));
    await request(app.getHttpServer()).get('/api/v1/reports/monthly' + query)
      .set('Authorization', `Bearer ${ownerToken}`).expect(200)
      .expect(({ body }) => expect(body.data.financial).toEqual(res.body.data.financial));
    await request(app.getHttpServer()).get(path + '?month=13')
      .set('Authorization', `Bearer ${ownerToken}`).expect(400);
  });

  it('17. Cancels only invoices without payment history and retains the audit record', async () => {
    const original = await prisma.monthlyRent.findUniqueOrThrow({ where: { id: monthlyRentId } });
    const makeInvoice = (invoiceMonth: number) => prisma.monthlyRent.create({
      data: {
        agreementId: original.agreementId, year: 2003, month: invoiceMonth,
        rent: 100, totalAmount: 100, remainingAmount: 100, dueDate: new Date('2003-04-10'),
      },
    });
    const invoice = await makeInvoice(1);
    const endpoint = '/api/v1/monthly-rents';
    const auth = { Authorization: `Bearer ${ownerToken}` };
    const reminder = await prisma.reminder.create({
      data: {
        tenantId, monthlyRentId: invoice.id, type: 'OVERDUE',
        scheduledAt: new Date(), message: 'Test reminder',
      },
    });
    await request(app.getHttpServer()).delete(`${endpoint}/${invoice.id}`)
      .set('Authorization', `Bearer ${userBToken}`).expect(403);
    await request(app.getHttpServer()).delete(`${endpoint}/${invoice.id}`).set(auth).expect(200);
    await request(app.getHttpServer()).delete(`${endpoint}/${invoice.id}`).set(auth).expect(200);
    expect(await prisma.monthlyRent.findUnique({ where: { id: invoice.id } }))
      .toMatchObject({ status: 'CANCELLED', totalAmount: invoice.totalAmount });
    expect(await prisma.reminder.findUnique({ where: { id: reminder.id } }))
      .toMatchObject({ status: 'CANCELLED' });
    await request(app.getHttpServer()).post('/api/v1/reminders').set(auth)
      .send({ tenantId, monthlyRentId: invoice.id, scheduledAt: new Date().toISOString(), message: 'Test reminder' }).expect(409);
    await request(app.getHttpServer()).patch(`/api/v1/reminders/${reminder.id}`).set(auth)
      .send({ status: 'PENDING' }).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/reminders/${reminder.id}/send`).set(auth).expect(409);
    expect(await prisma.auditLog.count({ where: { entityId: invoice.id, action: 'DELETE' } })).toBe(1);
    await request(app.getHttpServer()).get(endpoint + '?year=2003&month=1').set(auth).expect(200)
      .expect(({ body }) => expect(body.data).toHaveLength(0));
    await request(app.getHttpServer()).get(endpoint + '?year=2003&month=1&status=CANCELLED').set(auth).expect(200)
      .expect(({ body }) => expect(body.data[0].id).toBe(invoice.id));
    await request(app.getHttpServer()).get(endpoint + '/outstanding?year=2003&status=CANCELLED').set(auth).expect(200)
      .expect(({ body }) => expect(body.data).toHaveLength(0));
    await request(app.getHttpServer()).patch(`${endpoint}/${invoice.id}`).set(auth)
      .send({ rent: 200 }).expect(409);
    await request(app.getHttpServer()).post(`${endpoint}/${invoice.id}/calculate-status`).set(auth).expect(409);
    await request(app.getHttpServer()).post('/api/v1/payments').set(auth)
      .send({ monthlyRentId: invoice.id, amount: 50, paymentMethod: 'CASH' }).expect(400);
    await request(app.getHttpServer()).get('/api/v1/reports/monthly?year=2003&month=1').set(auth).expect(200)
      .expect(({ body }) => expect(body.data.financial.expected).toBe(0));
    await request(app.getHttpServer()).delete(`${endpoint}/${monthlyRentId}`).set(auth).expect(409);

    const nextDate = new Date(Date.UTC(year, month, 5));
    const next = { year: nextDate.getUTCFullYear(), month: nextDate.getUTCMonth() + 1, periodOnly: true };
    const scheduledInvoice = await prisma.monthlyRent.findUniqueOrThrow({
      where: { agreementId_year_month: { agreementId: original.agreementId, year: next.year, month: next.month } },
    });
    await request(app.getHttpServer()).delete(`${endpoint}/${scheduledInvoice.id}`).set(auth).expect(200);
    await request(app.getHttpServer()).post(`${endpoint}/preview`).set(auth).send(next).expect(201)
      .expect(({ body }) => expect(body.data).toMatchObject({ invoiceCount: 0, existingCount: 1 }));
    await request(app.getHttpServer()).post(`${endpoint}/generate`).set(auth).send(next).expect(201)
      .expect(({ body }) => expect(body.data.generatedCount).toBe(0));

    const reversed = await makeInvoice(2);
    const payment = await request(app.getHttpServer()).post('/api/v1/payments').set(auth)
      .send({ monthlyRentId: reversed.id, amount: 100, paymentMethod: 'CASH' }).expect(201);
    await request(app.getHttpServer()).post(`/api/v1/payments/${payment.body.data.payment.id}/reverse`).set(auth)
      .send({ reason: 'Test reversal' }).expect(201);
    await request(app.getHttpServer()).delete(`${endpoint}/${reversed.id}`).set(auth).expect(409);

    const competing = await makeInvoice(3);
    const [deletion, collection] = await Promise.all([
      request(app.getHttpServer()).delete(`${endpoint}/${competing.id}`).set(auth),
      request(app.getHttpServer()).post('/api/v1/payments').set(auth)
        .send({ monthlyRentId: competing.id, amount: 100, paymentMethod: 'CASH' }),
    ]);
    expect(Number(deletion.status === 200) + Number(collection.status === 201)).toBe(1);
    const final = await prisma.monthlyRent.findUniqueOrThrow({
      where: { id: competing.id }, include: { payments: true },
    });
    expect(final.status === 'CANCELLED' ? final.payments.length : Number(final.paidAmount)).toBe(
      final.status === 'CANCELLED' ? 0 : 100,
    );
  });

  it('revokes one device or all devices and protects the refresh cookie', async () => {
    const server = app.getHttpServer();
    const login = () => request(server).post('/api/v1/auth/login')
      .set('X-Requested-With', 'BariVara')
      .send({ identifier: 'e2e.owner@barivara.com', password: 'Password123!' }).expect(200);
    const first = await login();
    const second = await login();
    const cookie = (response: typeof first) => (response.headers['set-cookie'] as unknown as string[])[0];
    const firstCookie = cookie(first).split(';')[0];
    const secondCookie = cookie(second).split(';')[0];
    expect(firstCookie).not.toEqual(secondCookie);
    expect(cookie(first)).toMatch(/HttpOnly/i);
    expect(cookie(first)).toMatch(/SameSite=Strict/i);
    expect(first.body.data.refreshToken).toBeUndefined();

    const sessionPost = (action: string, sessionCookie: string) =>
      request(server).post('/api/v1/auth/' + action)
        .set('X-Requested-With', 'BariVara').set('Cookie', sessionCookie);
    const profile = (response: typeof first) => request(server).get('/api/v1/auth/me')
      .set('Authorization', 'Bearer ' + response.body.data.accessToken);

    await request(server).post('/api/v1/auth/refresh').set('Cookie', secondCookie).expect(403);
    await sessionPost('refresh', '').send({ refreshToken: secondCookie }).expect(401);
    const refreshed = await sessionPost('refresh', secondCookie).expect(200);
    expect(refreshed.body.data.user.id).toBe(second.body.data.user.id);
    expect(refreshed.body.data.refreshToken).toBeUndefined();

    const signedOut = await sessionPost('logout', firstCookie).expect(200);
    expect(cookie(signedOut)).toMatch(/^(__Host-)?bv-refresh=;/);
    await sessionPost('refresh', firstCookie).expect(401);
    await profile(first).expect(401);
    await profile(second).expect(200);
    await sessionPost('refresh', secondCookie).expect(200);

    const third = await login();
    await sessionPost('logout-all', secondCookie).expect(200);
    await profile(second).expect(401);
    await profile(third).expect(401);
    await sessionPost('refresh', secondCookie).expect(401);
    await sessionPost('refresh', cookie(third).split(';')[0]).expect(401);
    await request(server).get('/api/v1/auth/me').set('Authorization', 'Bearer ' + userBToken).expect(200);
    await profile(await login()).expect(200);
  });

});
