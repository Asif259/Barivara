'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/api';
import type { ApiResponse, MonthlyRent, Payment } from '@/lib/types';
import { formatCurrency } from '@/lib/utils';
import { useTranslation } from '@/lib/translations';
import {
  buildNoticeWhatsAppText,
  buildReceiptWhatsAppText,
  formatWhatsAppPhone,
  getWhatsAppShareUrl,
} from '@/lib/whatsapp-receipt';
import { useAuthStore } from '@/stores/auth-store';
import { useLanguageStore } from '@/stores/language-store';

function prepareDraft(rent: MonthlyRent, payment?: Payment) {
  const tenant = rent.agreement?.tenant;
  const fields = {
    tenantName: tenant?.name,
    unitNumber: rent.agreement?.unit?.unitNumber,
    propertyName: rent.agreement?.unit?.property?.name,
    month: rent.month,
    year: rent.year,
    totalAmount: rent.totalAmount,
    remainingAmount: rent.remainingAmount,
  };
  const message = (isEn: boolean) => payment
    ? buildReceiptWhatsAppText({
        ...fields,
        isEn,
        amount: payment.amount,
        paymentDate: payment.paymentDate,
        paymentMethod: payment.paymentMethod,
        transactionId: payment.transactionId,
        receiptId: payment.id.slice(0, 8).toUpperCase(),
      })
    : buildNoticeWhatsAppText({
        ...fields,
        isEn,
        paidAmount: rent.paidAmount,
        dueDate: rent.dueDate,
      });

  return {
    id: payment?.id ?? rent.id,
    tenantName: tenant?.name,
    unitNumber: fields.unitNumber,
    period: new Date(Date.UTC(rent.year, rent.month - 1, 1)),
    amount: payment?.amount ?? rent.totalAmount,
    phone: formatWhatsAppPhone(tenant?.phone),
    messages: { bn: message(false), en: message(true) },
  };
}

export default function ReadyToSharePage() {
  const ownerId = useAuthStore((state) => state.user?.id);
  return ownerId ? <ShareQueue key={ownerId} ownerId={ownerId} /> : null;
}

function ShareQueue({ ownerId }: { ownerId: string }) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const en = language === 'en';
  const periodFormat = new Intl.DateTimeFormat(en ? 'en-BD' : 'bn-BD', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
  const [kind, setKind] = useState<'invoices' | 'payments'>('invoices');
  const [page, setPage] = useState(1);
  const [draftLanguage, setDraftLanguage] = useState(language);
  const [selectedId, setSelectedId] = useState<string>();
  const [shared, setShared] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`barivara-shared:${ownerId}`) ?? '{}') ?? {};
    } catch {
      return {};
    }
  });

  const queue = useQuery({
    queryKey: ['ready-to-share', ownerId, kind, page],
    refetchOnMount: 'always',
    queryFn: async () => {
      const params = `page=${page}&limit=20&sortBy=createdAt&sortOrder=desc`;
      if (kind === 'payments') {
        const { data } = await apiClient.get<ApiResponse<Payment[]>>(`/payments?${params}&status=COMPLETED`);
        return {
          drafts: (data.data ?? []).flatMap((payment) =>
            payment.status === 'COMPLETED' && payment.monthlyRent && payment.monthlyRent.status !== 'CANCELLED'
              ? [prepareDraft(payment.monthlyRent, payment)]
              : []),
          totalPages: data.meta?.totalPages ?? 1,
        };
      }

      const { data } = await apiClient.get<ApiResponse<MonthlyRent[]>>(`/monthly-rents?${params}`);
      return {
        drafts: (data.data ?? []).filter((rent) => rent.status !== 'CANCELLED').map((rent) => prepareDraft(rent)),
        totalPages: data.meta?.totalPages ?? 1,
      };
    },
  });

  const selected = queue.data?.drafts.find((draft) => draft.id === selectedId);
  const sharedKey = (id: string) => `${kind}:${id}`;
  const markShared = (id: string) => {
    const next = { ...shared, [sharedKey(id)]: !shared[sharedKey(id)] };
    setShared(next);
    try {
      localStorage.setItem(`barivara-shared:${ownerId}`, JSON.stringify(next));
    } catch {
      // The current session still reflects the user's selection.
    }
  };

  return (
    <section className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">{t.readyToShare}</h1>
        <p className="text-sm text-text-secondary">
          {en ? 'Review the draft and send it from WhatsApp.' : 'খসড়া দেখে হোয়াটসঅ্যাপ থেকে পাঠান।'}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {(['invoices', 'payments'] as const).map((type) => (
          <Button key={type} variant={kind === type ? 'default' : 'outline'} aria-pressed={kind === type}
            onClick={() => { setKind(type); setPage(1); setSelectedId(undefined); }}>
            {type === 'invoices' ? t.monthlyRents : (en ? 'Payment receipts' : 'পেমেন্টের রশিদ')}
          </Button>
        ))}
      </div>

      {queue.isPending && <p role="status">{en ? 'Loading drafts…' : 'খসড়া লোড হচ্ছে…'}</p>}
      {queue.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p>{en ? 'Could not load drafts.' : 'খসড়া লোড করা যায়নি।'}</p>
          <Button variant="outline" onClick={() => void queue.refetch()}>{en ? 'Retry' : 'আবার চেষ্টা করুন'}</Button>
        </div>
      )}
      {!queue.isError && queue.data?.drafts.length === 0 && <p>{en ? 'No drafts on this page.' : 'এই পাতায় কোনো খসড়া নেই।'}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <ul className="space-y-2">
          {!queue.isError && queue.data?.drafts.map((draft) => (
            <li key={draft.id}>
              <button type="button" aria-pressed={selectedId === draft.id}
                onClick={() => setSelectedId(draft.id)}
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left hover:border-accent-500 aria-pressed:border-accent-500">
                <span>
                  <span className="block font-medium">{draft.tenantName || (en ? 'Tenant' : 'ভাড়াটিয়া')}</span>
                  <span className="block text-sm text-text-secondary">
                    {[draft.unitNumber, periodFormat.format(draft.period), formatCurrency(draft.amount, language)].filter(Boolean).join(' · ')}
                  </span>
                  <span className="block text-sm text-text-secondary">{draft.phone ? `+${draft.phone}` : (en ? 'No valid WhatsApp number' : 'সঠিক হোয়াটসঅ্যাপ নম্বর নেই')}</span>
                </span>
                <span className="text-sm">{shared[sharedKey(draft.id)] ? (en ? 'Marked shared' : 'শেয়ার করা হয়েছে') : (en ? 'Review draft' : 'খসড়া দেখুন')}</span>
              </button>
            </li>
          ))}
        </ul>

        {selected && !queue.isError && (
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{selected.tenantName || (en ? 'Message preview' : 'বার্তার পূর্বরূপ')}</h2>
              <select className="rounded-md border bg-background-full p-2 text-sm"
                aria-label={en ? 'Message language' : 'বার্তার ভাষা'}
                value={draftLanguage} onChange={(event) => setDraftLanguage(event.target.value === 'en' ? 'en' : 'bn')}>
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </select>
            </div>
            <p className="whitespace-pre-wrap break-words rounded-md border p-3 text-sm">{selected.messages[draftLanguage]}</p>
            <div className="flex flex-wrap gap-2">
              {selected.phone && (
                <a className="inline-flex items-center rounded-lg border px-3 py-2 text-sm font-medium hover:border-accent-500"
                  href={getWhatsAppShareUrl(selected.phone, selected.messages[draftLanguage])} target="_blank" rel="noopener noreferrer">
                  {en ? 'Open WhatsApp' : 'হোয়াটসঅ্যাপ খুলুন'}
                </a>
              )}
              <Button variant="outline" onClick={() => markShared(selected.id)}>
                {shared[sharedKey(selected.id)] ? (en ? 'Undo shared mark' : 'শেয়ার চিহ্ন সরান') : (en ? 'Mark as shared' : 'শেয়ার হিসেবে চিহ্নিত করুন')}
              </Button>
            </div>
          </div>
        )}
      </div>

      {(page > 1 || (queue.data?.totalPages ?? 1) > 1) && (
        <nav aria-label={en ? 'Draft pages' : 'খসড়ার পাতা'} className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={page === 1} onClick={() => { setPage(page - 1); setSelectedId(undefined); }}>{en ? 'Previous' : 'আগের পাতা'}</Button>
          <span>{page.toLocaleString(en ? 'en' : 'bn')}</span>
          <Button variant="outline" disabled={page >= (queue.data?.totalPages ?? 1)} onClick={() => { setPage(page + 1); setSelectedId(undefined); }}>{en ? 'Next' : 'পরের পাতা'}</Button>
        </nav>
      )}
    </section>
  );
}
