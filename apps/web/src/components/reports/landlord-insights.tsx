'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RiArrowRightUpLine, RiSparkling2Line, RiRefreshLine } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiClient } from '@/lib/api';
import { ApiResponse, LandlordInsights as Insights } from '@/lib/types';
import { formatCurrency, formatNumber } from '@/lib/utils';
import { useTranslation } from '@/lib/translations';
import { useLanguageStore } from '@/stores/language-store';
import { useAuthStore } from '@/stores/auth-store';

type Period = { year: number; month: number; propertyId?: string };

export function LandlordInsights(period: Period) {
  const ownerId = useAuthStore(state => state.user?.id);
  return <InsightsPanel key={JSON.stringify([ownerId, period.year, period.month, period.propertyId])} {...period} />;
}

function InsightsPanel({ year, month, propertyId }: Period) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const ownerId = useAuthStore(state => state.user?.id);
  const queryClient = useQueryClient();
  const [fallback, setFallback] = useState(false);
  const key = ['landlord-insights', ownerId, year, month, propertyId];
  const params = { year, month, ...(propertyId ? { propertyId } : {}) };
  const query = useQuery({
    queryKey: key,
    enabled: !!ownerId,
    queryFn: async () => {
      const response = await apiClient.get<ApiResponse<Insights>>('/reports/monthly/insights', { params });
      return response.data.data;
    },
    staleTime: 30000,
  });
  const prioritize = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<ApiResponse<Insights>>('/reports/monthly/insights', params);
      return response.data.data;
    },
    onSuccess: result => {
      queryClient.setQueryData(key, result);
      setFallback(result.source !== 'ai');
    },
  });
  const insight = query.data;
  const locale = language === 'bn' ? 'bn-BD' : 'en-GB';
  const monthLabel = (y: number, m: number) => new Intl.DateTimeFormat(locale, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
  const percent = (value: number | null) => value === null ? '—' : formatNumber(value, language) + '%';
  const links = {
    rents: t.insightsRentLedger,
    expenses: t.insightsExpenseLedger,
    reports: t.insightsReport,
  };

  return (
    <section aria-labelledby="landlord-insights-title" className="rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="landlord-insights-title" className="text-title-3-semibold text-text-primary flex items-center gap-2">
            <RiSparkling2Line aria-hidden className="size-5 text-accent-700" />
            {t.insightsTitle}
          </h2>
          <p className="mt-1 text-body-2-regular text-text-secondary">
            {monthLabel(year, month)} · {insight?.source === 'ai' ? t.insightsAi : t.insightsStandard}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leadingIcon={RiRefreshLine} disabled={query.isFetching || prioritize.isPending}
            onClick={() => { setFallback(false); prioritize.reset(); void query.refetch(); }}>
            {t.insightsRefresh}
          </Button>
          {insight?.aiAvailable && insight.findings.length > 1 && (
            <Button leadingIcon={RiSparkling2Line} disabled={prioritize.isPending || query.isFetching}
              onClick={() => { setFallback(false); prioritize.mutate(); }}>
              {prioritize.isPending ? t.insightsLoading : t.insightsPrioritize}
            </Button>
          )}
        </div>
      </div>
      {query.isLoading && <div className="mt-5 grid gap-3 sm:grid-cols-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>}
      {query.isError && <div role="alert" className="mt-4 text-body-medium text-text-error-primary">{t.insightsError}</div>}
      {insight && (
        <div className="mt-5 flex flex-col gap-5">
          <p className="text-body-regular text-text-primary">{insight.summary[language]}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: t.insightsRate, value: percent(insight.financial.collectionRate), previous: percent(insight.previous.financial.collectionRate) },
              { label: t.insightsOverdue, value: formatCurrency(insight.financial.overdue, language), previous: formatCurrency(insight.previous.financial.overdue, language) },
              { label: t.insightsExpenses, value: formatCurrency(insight.financial.expenses, language), previous: formatCurrency(insight.previous.financial.expenses, language) },
              { label: t.insightsNet, value: formatCurrency(insight.financial.netCollection, language), previous: formatCurrency(insight.previous.financial.netCollection, language) },
            ].map(metric => (
              <div key={metric.label} className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
                <p className="text-body-2-medium text-text-secondary">{metric.label}</p>
                <p className="mt-2 text-title-3-semibold tabular-nums text-text-primary">{metric.value}</p>
                <p className="mt-1 text-caption-1-regular text-text-tertiary tabular-nums">{t.insightsPrevious} · {metric.previous}</p>
              </div>
            ))}
          </div>
          <div aria-live="polite" className="divide-y divide-separator-border">
            {insight.findings.map(finding => (
              <div key={finding.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-body-medium text-text-primary">{finding.title[language]}</h3>
                  <p className="mt-1 text-body-2-regular text-text-secondary">{finding.detail[language]}</p>
                </div>
                <Link href={finding.source === 'reports' ? '#report-breakdown' : '/' + finding.source} className="inline-flex shrink-0 items-center gap-1 text-body-2-medium text-accent-700 hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                  {links[finding.source]} <RiArrowRightUpLine aria-hidden className="size-4" />
                </Link>
              </div>
            ))}
            {!insight.findings.length && <p className="text-body-2-regular text-text-secondary">{t.insightsNoFindings}</p>}
          </div>
          <div className="flex flex-col gap-1 border-t border-separator-border pt-3 text-caption-1-regular text-text-tertiary">
            <p>{t.insightsBasis}</p>
            <p>{t.insightsAsOf} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' }).format(new Date(insight.generatedAt))}</p>
            <p>{insight.aiAvailable ? t.insightsPrivacy : t.insightsUnavailable}</p>
            {fallback && insight.source !== 'ai' && <p role="status">{t.insightsFallback}</p>}
            {prioritize.isError && <p role="alert" className="text-text-error-primary">{t.insightsAiFailed}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
