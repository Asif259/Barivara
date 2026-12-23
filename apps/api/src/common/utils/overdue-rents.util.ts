import { Prisma, RentStatus } from '@prisma/client';

/** Scope reconciliation to live records belonging to the specified owner. */
export function overdueRentWhere(
  ownerId: string,
  cutoff: Date,
): Prisma.MonthlyRentWhereInput {
  return {
    agreement: {
      deletedAt: null,
      unit: {
        deletedAt: null,
        property: { ownerId, deletedAt: null },
      },
    },
    status: { in: [RentStatus.PENDING, RentStatus.PARTIAL] },
    dueDate: { lt: cutoff },
    remainingAmount: { gt: 0 },
  };
}
