'use client';

import { formatCurrency, formatNumber } from '@/lib/utils';
import { useTranslation } from '@/lib/translations';
import { useLanguageStore } from '@/stores/language-store';

export interface BillingPreviewData {
  year: number;
  month: number;
  periodOnly: boolean;
  invoiceCount: number;
  existingCount: number;
  totalAmount: number;
  invoices: {
    agreementId: string;
    year: number;
    month: number;
    propertyName: string;
    unitNumber: string;
    totalAmount: number;
    dueDate: string;
  }[];
}

export function BillingPreview({ preview }: { preview: BillingPreviewData }) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const locale = language === 'bn' ? 'bn-BD' : 'en-GB';
  const monthLabel = (year: number, month: number) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(year, month - 1, 1)));

  return (
    <section aria-live="polite" className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body-medium text-text-primary">{t.billingPreview}</h3>
        <span className="text-caption-1-regular text-text-secondary">{monthLabel(preview.year, preview.month)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-caption-1-regular text-text-secondary">{t.billingPreviewNew}</dt>
          <dd className="text-title-3-semibold text-text-primary">{formatNumber(preview.invoiceCount, language)}</dd>
        </div>
        <div>
          <dt className="text-caption-1-regular text-text-secondary">{t.billingPreviewExisting}</dt>
          <dd className="text-title-3-semibold text-text-primary">{formatNumber(preview.existingCount, language)}</dd>
        </div>
        <div className="col-span-2 border-t border-separator-border pt-3">
          <dt className="text-caption-1-regular text-text-secondary">{t.billingPreviewTotal}</dt>
          <dd className="text-title-2-medium text-text-primary">{formatCurrency(preview.totalAmount, language)}</dd>
        </div>
      </dl>
      {preview.invoices.length > 0 ? (
        <details className="text-body-2-regular text-text-secondary">
          <summary className="cursor-pointer text-body-2-medium text-text-primary">{t.billingPreviewDetails}</summary>
          <ul className="mt-2 divide-y divide-separator-border">
            {preview.invoices.map((invoice) => (
              <li key={`${invoice.agreementId}-${invoice.year}-${invoice.month}`} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <p className="text-body-2-medium text-text-primary">{invoice.propertyName} · {invoice.unitNumber}</p>
                  <p className="text-caption-1-regular text-text-secondary">
                    {monthLabel(invoice.year, invoice.month)} · {t.billingDueDate} {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Dhaka' }).format(new Date(invoice.dueDate))}
                  </p>
                </div>
                <span className="shrink-0 text-body-2-medium text-text-primary">{formatCurrency(invoice.totalAmount, language)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : <p className="text-body-2-regular text-text-secondary">{t.billingPreviewEmpty}</p>}
      <p className="text-caption-1-regular text-text-tertiary">{t.billingPreviewNote}</p>
    </section>
  );
}
