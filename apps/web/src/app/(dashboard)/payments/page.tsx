'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api';
import { useLanguageStore } from '@/stores/language-store';
import { useTranslation } from '@/lib/translations';
import { Payment, Property, ApiResponse } from '@/lib/types';
import { formatCurrency, formatNumber, formatBnDate, sortByUnitNumber } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableSkeleton,
} from '@/components/ui/table';
import {
  MobileDataRow,
  MobileTableSkeleton,
  CompactStatus,
  ResponsiveTableContainer,
} from '@/components/ui/responsive-table';
import {
  BottomSheet,
  BottomSheetContent,
  BottomSheetHeader,
  BottomSheetTitle,
  BottomSheetDescription,
  BottomSheetFooter,
  DetailItem,
} from '@/components/ui/bottom-sheet';
import { PaymentReceiptDialog } from '@/components/payments/payment-receipt-dialog';
import { TenantAvatar } from '@/components/ui/tenant-avatar';
import {
  RiBankCardLine,
  RiFileList3Line,
  RiRestartLine,
  RiSearchLine,
  RiCloseLine,
  RiWallet3Line,
  RiCheckboxCircleLine,
} from '@remixicon/react';

export default function PaymentsPage() {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const isEn = language === 'en';

  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [methodFilter, setMethodFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [propertyFilter, setPropertyFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [detailPayment, setDetailPayment] = useState<Payment | null>(null);

  // 1. Fetch Properties for dropdown
  const { data: properties } = useQuery({
    queryKey: ['properties-payments-filter'],
    queryFn: async () => {
      const res = await apiClient.get<ApiResponse<Property[]>>('/properties?limit=100');
      return res.data?.data || [];
    },
  });

  // 2. Fetch Payments History
  const {
    data: payments,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['payments-history-list', methodFilter, statusFilter, propertyFilter, selectedYear, selectedMonth],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '100' });
      if (methodFilter) params.append('paymentMethod', methodFilter);
      if (statusFilter) params.append('status', statusFilter);
      if (propertyFilter) params.append('propertyId', propertyFilter);
      if (selectedYear) params.append('year', selectedYear);
      if (selectedMonth) params.append('month', selectedMonth);

      const res = await apiClient.get<ApiResponse<Payment[]>>(`/payments?${params.toString()}`);
      return res.data?.data || [];
    },
  });

  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    return Array.from(new Set([2024, 2025, 2026, 2027, currentYear])).sort((a, b) => b - a);
  }, [currentYear]);

  const hasActiveFilters = Boolean(
    selectedMonth || selectedYear || methodFilter || statusFilter || propertyFilter || search
  );

  const handleClearFilters = () => {
    setSelectedMonth('');
    setSelectedYear('');
    setMethodFilter('');
    setStatusFilter('');
    setPropertyFilter('');
    setSearch('');
  };

  const visiblePayments = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = !term
      ? payments || []
      : (payments || []).filter((payment) =>
          [
            payment.monthlyRent?.agreement?.tenant?.name,
            payment.monthlyRent?.agreement?.tenant?.phone,
            payment.monthlyRent?.agreement?.unit?.unitNumber,
            payment.monthlyRent?.agreement?.unit?.property?.name,
            payment.transactionId,
            payment.note,
          ].some((value) => value?.toLowerCase().includes(term))
        );
    return sortByUnitNumber(list, (p) => p.monthlyRent?.agreement?.unit?.unitNumber);
  }, [payments, search]);

  const handleViewReceipt = (payment: Payment) => {
    setSelectedPayment(payment);
    setReceiptOpen(true);
  };

  const handleReversePayment = async (id: string, amount: number) => {
    if (
      !confirm(
        isEn
          ? `Are you sure you want to reverse this payment of ৳${amount}? The tenant's rent balance will be increased back.`
          : `আপনি কি নিশ্চিতভাবে এই ৳${amount} টাকার পেমেন্টটি বাতিল (Reverse) করতে চান? ভাড়ার বকেয়া পুনরায় বৃদ্ধি পাবে।`
      )
    ) {
      return;
    }

    const reversePromise = apiClient.post<ApiResponse<unknown>>(`/payments/${id}/reverse`);

    toast.promise(reversePromise, {
      loading: isEn ? 'Reversing payment...' : 'পেমেন্ট বাতিল (রিভার্স) করা হচ্ছে...',
      success: (res) => {
        refetch();
        return res.data.message || (isEn ? 'Payment reversed successfully' : 'পেমেন্ট সফলভাবে রিভার্স করা হয়েছে');
      },
      error: (error: unknown) => {
        const message =
          typeof error === 'object' && error !== null && 'response' in error
            ? (error as { response?: { data?: { message?: string } } }).response?.data?.message
            : undefined;
        return message || (isEn ? 'Failed to reverse payment' : 'পেমেন্ট বাতিল সম্ভব হয়নি');
      },
    });

    try {
      await reversePromise;
    } catch {
      // toast.promise displays error notification
    }
  };

  const kpiStats = useMemo(() => {
    const list = visiblePayments || [];
    const validPayments = list.filter((p) => p.status !== 'REVERSED');
    const reversedPayments = list.filter((p) => p.status === 'REVERSED');

    const totalCollected = validPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const mfsPayments = validPayments.filter((p) => ['BKASH', 'NAGAD', 'ROCKET'].includes((p.paymentMethod || '').toUpperCase()));
    const mfsAmount = mfsPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const cashBankAmount = totalCollected - mfsAmount;
    const mfsRate = totalCollected > 0 ? Math.round((mfsAmount / totalCollected) * 100) : 0;
    const reversedAmount = reversedPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    return {
      totalCollected,
      validCount: validPayments.length,
      mfsAmount,
      mfsCount: mfsPayments.length,
      mfsRate,
      cashBankAmount,
      cashBankCount: validPayments.length - mfsPayments.length,
      reversedAmount,
      reversedCount: reversedPayments.length,
    };
  }, [visiblePayments]);

  return (
    <div className="space-y-8 pb-8">
      <PageHeader
        title={t.payments}
        description={isEn ? 'Audit trail of all rent collections, methods, and receipts' : 'ভাড়া আদায়ের সকল ট্রানজেকশন, রশিদ এবং পেমেন্ট হিস্ট্রি'}
      />

      {/* Tactical KPI Summary Banner */}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="rounded-3xl border border-border-button-default bg-background-primary-default p-5">
              <div className="space-y-3">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-7 w-20" />
                <Skeleton className="h-3 w-32" />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title={isEn ? 'Total Collections Logged' : 'মোট আদায়কৃত টাকা'}
            value={formatCurrency(kpiStats.totalCollected, language)}
            subtitle={`${formatNumber(kpiStats.validCount, language)} ${isEn ? 'verified payments' : 'টি সফল ট্রানজেকশন'}`}
            icon={RiCheckboxCircleLine}
            valueClassName="text-accent-700"
            iconColor="text-accent-700"
            iconBgColor="bg-accent-50"
          />
          <StatCard
            title={isEn ? 'bKash & MFS Volume' : 'বিকাশ ও ডিজিটাল আদায়'}
            value={formatCurrency(kpiStats.mfsAmount, language)}
            subtitle={`${formatNumber(kpiStats.mfsCount, language)} ${isEn ? 'mobile transactions' : 'টি মোবাইল ব্যাংকিং লেনদেন'}`}
            icon={RiWallet3Line}
            badge={{
              text: `${formatNumber(kpiStats.mfsRate, language)}% ${isEn ? 'MFS' : 'ডিজিটাল'}`,
              variant: 'info',
            }}
            onClick={() => setMethodFilter(methodFilter === 'BKASH' ? '' : 'BKASH')}
          />
          <StatCard
            title={isEn ? 'Cash & Bank Transfers' : 'নগদ ও ব্যাংক ডিপোজিট'}
            value={formatCurrency(kpiStats.cashBankAmount, language)}
            subtitle={`${formatNumber(kpiStats.cashBankCount, language)} ${isEn ? 'manual collections' : 'টি ক্যাশ ও ব্যাংক আদায়'}`}
            icon={RiBankCardLine}
            badge={{
              text: `${formatNumber(100 - kpiStats.mfsRate, language)}%`,
              variant: 'neutral',
            }}
            onClick={() => setMethodFilter(methodFilter === 'CASH' ? '' : 'CASH')}
          />
          <StatCard
            title={isEn ? 'Reversals & Adjustments' : 'বাতিলকৃত ট্রানজেকশন'}
            value={formatCurrency(kpiStats.reversedAmount, language)}
            subtitle={`${formatNumber(kpiStats.reversedCount, language)} ${isEn ? 'reversed entries' : 'টি বাতিল লেনদেন'}`}
            icon={RiRestartLine}
            iconColor={kpiStats.reversedCount > 0 ? 'text-status-warning-foreground' : 'text-text-secondary'}
            iconBgColor={kpiStats.reversedCount > 0 ? 'bg-status-warning-subtle' : 'bg-background-secondary-default'}
            badge={kpiStats.reversedCount > 0 ? {
              text: isEn ? 'Audited' : 'অডিটকৃত',
              variant: 'warning',
            } : {
              text: isEn ? 'Zero' : 'নেই',
              variant: 'success',
            }}
            onClick={() => setStatusFilter(statusFilter === 'REVERSED' ? '' : 'REVERSED')}
          />
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-background-primary-default p-3 rounded-2xl border border-border-button-default">
        {/* Month Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">{isEn ? 'Month:' : 'মাস:'}</span>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-xs font-semibold text-text-primary outline-none"
          >
            <option value="">{isEn ? 'All Months' : 'সকল মাস'}</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {new Date(2026, m - 1).toLocaleString(isEn ? 'en-US' : 'bn-BD', { month: 'long' })}
              </option>
            ))}
          </select>
        </div>

        {/* Year Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">{isEn ? 'Year:' : 'সাল:'}</span>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-xs font-semibold text-text-primary outline-none"
          >
            <option value="">{isEn ? 'All Years' : 'সকল সাল'}</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        {/* Payment Method Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">{t.paymentMethod}:</span>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-xs font-semibold text-text-primary outline-none"
          >
            <option value="">{t.all}</option>
            <option value="CASH">Cash (নগদ)</option>
            <option value="BKASH">bKash (বিকাশ)</option>
            <option value="NAGAD">Nagad (নগদ)</option>
            <option value="ROCKET">Rocket (রকেট)</option>
            <option value="BANK">Bank Transfer (ব্যাংক)</option>
            <option value="CARD">Card (কার্ড)</option>
            <option value="OTHER">Other (অন্যান্য)</option>
          </select>
        </div>

        {/* Status Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">{t.status}:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-xs font-semibold text-text-primary outline-none"
          >
            <option value="">{t.all}</option>
            <option value="COMPLETED">{isEn ? 'Completed' : 'পরিশোধিত (Completed)'}</option>
            <option value="REVERSED">{isEn ? 'Reversed' : 'রিভার্সড (Reversed)'}</option>
          </select>
        </div>

        {/* Property Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-text-secondary">{t.properties}:</span>
          <select
            value={propertyFilter}
            onChange={(e) => setPropertyFilter(e.target.value)}
            className="h-9 rounded-lg border border-border-button-default bg-background-primary-default px-3 text-xs font-semibold text-text-primary outline-none max-w-[180px]"
          >
            <option value="">{isEn ? 'All Properties' : 'সকল বাড়ি'}</option>
            {properties?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Reset Active Filters */}
        {hasActiveFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearFilters}
            className="h-9 px-2.5 text-xs text-text-secondary hover:text-text-primary ml-auto cursor-pointer"
          >
            <RiCloseLine className="w-3.5 h-3.5 mr-1" />
            {isEn ? 'Reset' : 'রিসেট'}
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <RiSearchLine className="absolute left-3.5 top-3 h-4 w-4 text-text-placeholder" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isEn ? 'Search tenant, phone, unit, property, or transaction' : 'ভাড়াটিয়া, ফোন, ইউনিট, বাড়ি বা ট্রানজেকশন খুঁজুন'} className="pl-10" />
        </div>
        <p className="text-xs text-text-secondary">{visiblePayments.length} {isEn ? 'payments' : 'টি পেমেন্ট'}</p>
      </div>

      {/* Payments Responsive Table Container */}
      {isLoading ? (
        <ResponsiveTableContainer>
          <div className="hidden md:block">
            <Table className="min-w-[950px]">
              <TableHeader>
                <TableRow>
                  <TableHead align="left" className="min-w-[105px]">{t.date}</TableHead>
                  <TableHead className="min-w-[220px]">{t.tenantName}</TableHead>
                  <TableHead className="min-w-[120px]">{t.unitNumber}</TableHead>
                  <TableHead align="right" className="min-w-[110px]">{t.amount}</TableHead>
                  <TableHead align="center" className="min-w-[100px]">{t.paymentMethod}</TableHead>
                  <TableHead align="left" className="min-w-[120px]">{t.transactionId}</TableHead>
                  <TableHead align="center" className="min-w-[100px]">{t.status}</TableHead>
                  <TableHead align="right" className="min-w-[150px]">{t.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableSkeleton columns={8} rows={5} />
              </TableBody>
            </Table>
          </div>
          <div className="block md:hidden">
            <MobileTableSkeleton rows={5} />
          </div>
        </ResponsiveTableContainer>
      ) : visiblePayments.length > 0 ? (
        <ResponsiveTableContainer>
          {/* Desktop Table View */}
          <div className="hidden md:block">
            <Table className="min-w-[950px]">
              <TableHeader>
                <TableRow>
                  <TableHead align="left" className="min-w-[105px]">{t.date}</TableHead>
                  <TableHead className="min-w-[220px]">{t.tenantName}</TableHead>
                  <TableHead className="min-w-[120px]">{t.unitNumber}</TableHead>
                  <TableHead align="right" className="min-w-[110px]">{t.amount}</TableHead>
                  <TableHead align="center" className="min-w-[100px]">{t.paymentMethod}</TableHead>
                  <TableHead align="left" className="min-w-[120px]">{t.transactionId}</TableHead>
                  <TableHead align="center" className="min-w-[100px]">{t.status}</TableHead>
                  <TableHead align="right" className="min-w-[150px]">{t.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiblePayments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell align="left" className="text-xs text-text-secondary whitespace-nowrap">
                      {formatBnDate(payment.paymentDate, language)}
                    </TableCell>
                    <TableCell className="min-w-[220px]">
                      <div className="flex items-center gap-2.5">
                        <TenantAvatar
                          profilePictureId={payment.monthlyRent?.agreement?.tenant?.profilePictureId}
                          name={payment.monthlyRent?.agreement?.tenant?.name || 'Tenant'}
                          size="sm"
                          onClick={() => payment.monthlyRent?.agreement?.tenant?.id && window.open(`/tenants/${payment.monthlyRent.agreement.tenant.id}`, '_blank')}
                          ariaLabel={isEn ? 'View tenant profile' : 'ভাড়াটিয়ার প্রোফাইল দেখুন'}
                        />
                        <div className="min-w-0 max-w-[160px]">
                          <p className="truncate font-medium text-text-primary text-sm" title={payment.monthlyRent?.agreement?.tenant?.name || 'Tenant'}>
                            {payment.monthlyRent?.agreement?.tenant?.name || 'Tenant'}
                          </p>
                          <p className="truncate text-xs text-text-secondary" title={payment.monthlyRent?.agreement?.tenant?.phone || ''}>
                            {payment.monthlyRent?.agreement?.tenant?.phone || '—'}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[120px]">
                      <div className="min-w-0">
                        <span className="font-semibold text-text-primary block">
                          {payment.monthlyRent?.agreement?.unit?.unitNumber || '—'}
                        </span>
                        <span className="block text-xs text-text-secondary truncate max-w-[130px]" title={payment.monthlyRent?.agreement?.unit?.property?.name || ''}>
                          {payment.monthlyRent?.agreement?.unit?.property?.name || '—'}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell align="right" className="font-semibold text-accent-600 text-sm whitespace-nowrap">
                      {formatCurrency(payment.amount, language)}
                    </TableCell>
                    <TableCell align="center">
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-background-secondary-default text-text-secondary border border-border-button-default whitespace-nowrap">
                        {payment.paymentMethod || '—'}
                      </span>
                    </TableCell>
                    <TableCell align="left" className="font-mono text-xs text-text-secondary whitespace-nowrap">
                      {payment.transactionId || '—'}
                    </TableCell>
                    <TableCell align="center">
                      <StatusBadge status={payment.status} lang={language} />
                    </TableCell>
                    <TableCell align="right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleViewReceipt(payment)}
                          className="h-8 gap-1.5 text-xs px-2.5 rounded-lg text-text-secondary hover:text-accent-700 hover:bg-accent-50"
                        >
                          <RiFileList3Line className="w-3.5 h-3.5 text-accent-600" />
                          <span>{t.receipt || (isEn ? 'Receipt' : 'মানি রিসিট')}</span>
                        </Button>

                        {payment.status === 'COMPLETED' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleReversePayment(payment.id, payment.amount)}
                            className="h-8 text-xs text-text-error-primary hover:bg-status-danger-subtle gap-1 px-2"
                            title={t.reversePayment}
                          >
                            <RiRestartLine className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Reverse' : 'রিভার্স'}</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile 2-Line Row Representation */}
          <div className="block md:hidden divide-y divide-separator-border">
            {visiblePayments.map((payment) => {
              const statusVariant =
                payment.status === 'COMPLETED'
                  ? 'success'
                  : payment.status === 'REVERSED'
                  ? 'danger'
                  : 'warning';

              const statusLabel =
                payment.status === 'COMPLETED'
                  ? (isEn ? 'Paid' : 'পরিশোধিত')
                  : payment.status === 'REVERSED'
                  ? (isEn ? 'Reversed' : 'রিভার্সড')
                  : (isEn ? 'Pending' : 'অপেক্ষমাণ');

              return (
                <MobileDataRow
                  key={payment.id}
                  onClick={() => setDetailPayment(payment)}
                  showChevron
                  identity={
                    <div className="flex items-center gap-2">
                      <TenantAvatar
                        profilePictureId={payment.monthlyRent?.agreement?.tenant?.profilePictureId}
                        name={payment.monthlyRent?.agreement?.tenant?.name || 'Tenant'}
                        size="sm"
                      />
                      <span className="font-semibold text-sm text-text-primary truncate">
                        {payment.monthlyRent?.agreement?.tenant?.name || 'Tenant'}
                      </span>
                    </div>
                  }
                  value={formatCurrency(payment.amount, language)}
                  stateAndDetail={
                    <>
                      <CompactStatus label={statusLabel} variant={statusVariant} />
                      <span className="text-text-tertiary">·</span>
                      <span>{isEn ? `Paid ${formatBnDate(payment.paymentDate, language)}` : `পরিশোধ ${formatBnDate(payment.paymentDate, language)}`}</span>
                      {payment.monthlyRent?.agreement?.unit?.unitNumber && (
                        <>
                          <span className="text-text-tertiary">·</span>
                          <span>Unit {payment.monthlyRent.agreement.unit.unitNumber}</span>
                        </>
                      )}
                    </>
                  }
                  action={
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewReceipt(payment);
                      }}
                      className="h-8 min-h-[40px] px-2.5 text-xs text-accent-700 border-border-button-default hover:bg-accent-50 gap-1"
                    >
                      <RiFileList3Line className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Receipt' : 'রিসিট'}</span>
                    </Button>
                  }
                />
              );
            })}
          </div>
        </ResponsiveTableContainer>
      ) : (
        <Card className="rounded-3xl border border-border-button-default bg-background-primary-default">
          <CardContent className="p-0">
            <EmptyState
              icon={RiBankCardLine}
              title={isEn ? 'No Payment Transactions' : 'কোনো পেমেন্ট রেকর্ড পাওয়া যায়নি'}
              description={isEn ? 'Recorded rent payments will appear here' : 'ভাড়া আদায় করলে তার ট্রানজেকশন তালিকা এখানে দেখতে পাবেন'}
            />
          </CardContent>
        </Card>
      )}

      {/* Row Details Bottom Sheet on Mobile */}
      <BottomSheet open={!!detailPayment} onOpenChange={(open) => !open && setDetailPayment(null)}>
        {detailPayment && (
          <BottomSheetContent>
            <BottomSheetHeader>
              <BottomSheetTitle>
                {detailPayment.monthlyRent?.agreement?.tenant?.name || 'Payment Details'}
              </BottomSheetTitle>
              <BottomSheetDescription>
                {detailPayment.monthlyRent?.agreement?.unit?.property?.name ? `${detailPayment.monthlyRent.agreement.unit.property.name} · ` : ''}
                Unit {detailPayment.monthlyRent?.agreement?.unit?.unitNumber || '—'}
              </BottomSheetDescription>
            </BottomSheetHeader>

            <div className="py-2">
              <DetailItem
                label={isEn ? 'Payment Amount' : 'পরিশোধের পরিমাণ'}
                value={formatCurrency(detailPayment.amount, language)}
                isNumeric
                highlight
              />
              <DetailItem
                label={isEn ? 'Payment Date' : 'পরিশোধের তারিখ'}
                value={formatBnDate(detailPayment.paymentDate, language)}
              />
              <DetailItem
                label={isEn ? 'Payment Method' : 'পেমেন্ট পদ্ধতি'}
                value={detailPayment.paymentMethod || '—'}
              />
              <DetailItem
                label={isEn ? 'Transaction ID' : 'ট্রানজেকশন আইডি'}
                value={detailPayment.transactionId || '—'}
              />
              <DetailItem
                label={isEn ? 'Status' : 'অবস্থা'}
                value={<StatusBadge status={detailPayment.status} lang={language} />}
              />
              {detailPayment.monthlyRent?.agreement?.tenant?.phone && (
                <DetailItem
                  label={isEn ? 'Phone' : 'ফোন'}
                  value={detailPayment.monthlyRent.agreement.tenant.phone}
                />
              )}
            </div>

            <BottomSheetFooter>
              <Button
                onClick={() => {
                  const p = detailPayment;
                  setDetailPayment(null);
                  handleViewReceipt(p);
                }}
                className="w-full sm:w-auto bg-accent-600 hover:bg-accent-700 min-h-[44px] text-white"
              >
                <RiFileList3Line className="w-4 h-4 mr-2" />
                {t.receipt || (isEn ? 'View Receipt' : 'মানি রিসিট')}
              </Button>

              {detailPayment.status === 'COMPLETED' && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const id = detailPayment.id;
                    const amount = detailPayment.amount;
                    setDetailPayment(null);
                    handleReversePayment(id, amount);
                  }}
                  className="w-full sm:w-auto min-h-[44px] text-text-error-primary hover:bg-status-danger-subtle border-status-danger-subtle"
                >
                  <RiRestartLine className="w-4 h-4 mr-2" />
                  {isEn ? 'Reverse Payment' : 'রিভার্স করুন'}
                </Button>
              )}
            </BottomSheetFooter>
          </BottomSheetContent>
        )}
      </BottomSheet>

      {/* Payment Receipt Modal */}
      <PaymentReceiptDialog
        payment={selectedPayment}
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
      />
    </div>
  );
}
