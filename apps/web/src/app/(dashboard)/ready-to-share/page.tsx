'use client';

import { useState, useRef, useLayoutEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  RiCheckLine,
  RiDownloadLine,
  RiFileCopyLine,
  RiFileTextLine,
  RiLoader4Line,
  RiMessage2Line,
  RiWhatsappLine,
} from '@remixicon/react';
import { getFileDownloadUrl } from '@/lib/file-upload';
import { GeneralNoticeRecipients, type NoticeRecipient } from '@/components/documents/general-notice-recipients';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { downloadPdf } from '@/components/documents/document-export';
import { toPng } from 'html-to-image';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  CANONICAL_DOCUMENT_WIDTH,
  RentDocument, printImage, dataUrlToBlob,
  waitForRenderReady,
} from '@/components/documents/rent-document';
import { apiClient } from '@/lib/api';
import type { ApiResponse, MonthlyRent, Payment, Property, Tenant } from '@/lib/types';
import { formatCurrency, sortByUnitNumber } from '@/lib/utils';
import { useTranslation } from '@/lib/translations';
import {
  buildGeneralNoticeWhatsAppText,
  buildNoticeWhatsAppText,
  buildReceiptWhatsAppText,
  formatWhatsAppPhone,
  getWhatsAppShareUrl,
  type GeneralNoticeCategory,
} from '@/lib/whatsapp-receipt';
import { useAuthStore } from '@/stores/auth-store';
import { useLanguageStore, type Language } from '@/stores/language-store';
import { cx } from '@/utils/cx';

type ShareKind = 'invoices' | 'general' | 'payments';

interface PreparedDraft {
  id: string;
  kind: 'invoices' | 'payments';
  rent: MonthlyRent;
  payment?: Payment;
  tenantName?: string | null;
  tenantPhone?: string | null;
  unitNumber?: string | null;
  propertyName?: string | null;
  period: Date;
  amount: number;
  phone: string;
  buildMessage: (isEn: boolean, customNotice?: string) => string;
}

const GENERAL_PRESETS: Array<{
  id: string;
  category: GeneralNoticeCategory;
  labelEn: string;
  labelBn: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
}> = [
  {
    id: 'gate-hours',
    category: 'RULES',
    labelEn: 'Gate closing hours',
    labelBn: 'গেট বন্ধের সময়',
    titleEn: 'Updated Main Gate Closing Hours',
    titleBn: 'প্রধান গেট বন্ধের নতুন সময়সূচি',
    bodyEn:
      'For the safety of all residents, the main gate will be locked daily at 11:30 PM and reopened at 5:30 AM.\n\nIf you expect late arrival, please inform the caretaker in advance.',
    bodyBn:
      'সকল বাসিন্দার নিরাপত্তার স্বার্থে প্রতিদিন রাত ১১:৩০টায় প্রধান গেট বন্ধ করা হবে এবং ভোর ৫:৩০টায় খোলা হবে।\n\nদেরিতে ফেরার প্রয়োজন হলে অনুগ্রহ করে আগে থেকেই কেয়ারটেকারকে অবহিত করুন।',
  },
  {
    id: 'water-tank',
    category: 'MAINTENANCE',
    labelEn: 'Water tank cleaning',
    labelBn: 'পানির ট্যাংক পরিষ্কার',
    titleEn: 'Scheduled Water Tank Cleaning',
    titleBn: 'পানির ট্যাংক পরিষ্কারের নোটিশ',
    bodyEn:
      'The rooftop and underground water tanks will be cleaned on the effective date from 10:00 AM to 2:00 PM.\n\nWater supply may be temporarily interrupted during this period. Please store sufficient water beforehand.',
    bodyBn:
      'নির্ধারিত তারিখে সকাল ১০:০০টা থেকে দুপুর ২:০০টা পর্যন্ত ছাদের ও নিচের পানির ট্যাংক পরিষ্কার করা হবে।\n\nএই সময়ে পানি সরবরাহ সাময়িকভাবে বন্ধ থাকতে পারে। অনুগ্রহ করে আগে থেকেই প্রয়োজনীয় পানি সংরক্ষণ করে রাখুন।',
  },
  {
    id: 'waste-rule',
    category: 'ANNOUNCEMENT',
    labelEn: 'Waste & corridor rule',
    labelBn: 'ময়লা ও সিঁড়ি পরিচ্ছন্নতা',
    titleEn: 'Building Cleanliness & Waste Collection',
    titleBn: 'ভবনের পরিচ্ছন্নতা ও বর্জ্য সংগ্রহ নিয়ম',
    bodyEn:
      'Please keep stairs, corridors, and lift lobbies clear of shoes, cartons, and household waste.\n\nHand over sealed garbage bags to the cleaner every morning before 9:00 AM.',
    bodyBn:
      'সিঁড়ি, করিডোর ও লিফট লবিতে জুতা, কার্টন বা ময়লা রাখা থেকে বিরত থাকুন।\n\nপ্রতিদিন সকাল ৯:০০টার আগে পরিচ্ছন্নতাকর্মীর নিকট মুখবন্ধ ব্যাগে বর্জ্য হস্তান্তর করুন।',
  },
];

const CATEGORY_OPTIONS: Array<{
  value: GeneralNoticeCategory;
  labelEn: string;
  labelBn: string;
}> = [
  { value: 'ANNOUNCEMENT', labelEn: 'Announcement', labelBn: 'ঘোষণা' },
  { value: 'RULES', labelEn: 'Rules & Regulations', labelBn: 'নিয়মাবলি ও বিধিমালা' },
  { value: 'MAINTENANCE', labelEn: 'Maintenance', labelBn: 'রক্ষণাবেক্ষণ' },
  { value: 'URGENT', labelEn: 'Urgent', labelBn: 'জরুরি' },
];

function prepareDraft(rent: MonthlyRent, payment?: Payment): PreparedDraft {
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

  const buildMessage = (isEn: boolean, customNotice?: string) =>
    payment
      ? buildReceiptWhatsAppText({
          ...fields,
          isEn,
          amount: payment.amount,
          paymentDate: payment.paymentDate,
          paymentMethod: payment.paymentMethod,
          transactionId: payment.transactionId,
          receiptId: payment.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase(),
        })
      : buildNoticeWhatsAppText({
          ...fields,
          isEn,
          paidAmount: rent.paidAmount,
          dueDate: rent.dueDate,
          notice: customNotice,
        });

  return {
    id: payment?.id ?? rent.id,
    kind: payment ? 'payments' : 'invoices',
    rent,
    payment,
    tenantName: tenant?.name,
    tenantPhone: tenant?.phone,
    unitNumber: fields.unitNumber,
    propertyName: fields.propertyName,
    period: new Date(Date.UTC(rent.year, rent.month - 1, 1)),
    amount: payment?.amount ?? rent.totalAmount,
    phone: formatWhatsAppPhone(tenant?.phone),
    buildMessage,
  };
}

export default function ReadyToSharePage() {
  const ownerId = useAuthStore((state) => state.user?.id);
  return ownerId ? <ShareQueue key={ownerId} ownerId={ownerId} /> : null;
}

function ScaledDocumentPreview({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const update = () => {
      const availableWidth = container.clientWidth;
      if (availableWidth > 0) {
        setScale(Math.min(1, availableWidth / CANONICAL_DOCUMENT_WIDTH));
      }
      setHeight(content.offsetHeight);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(container);
    ro.observe(content);
    return () => ro.disconnect();
  }, [children]);

  return (
    <div ref={containerRef} className="w-full overflow-hidden">
      <div
        className="mx-auto"
        style={{
          width: Math.min(CANONICAL_DOCUMENT_WIDTH, CANONICAL_DOCUMENT_WIDTH * scale),
          height: height ? Math.ceil(height * scale) : 'auto',
          overflow: 'hidden',
        }}
      >
        <div
          ref={contentRef}
          style={{
            width: CANONICAL_DOCUMENT_WIDTH,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function StickyPreview({ heading, children }: {
  heading: React.ReactNode;
  children: React.ReactNode;
}) {
  const fade = useScrollFade();
  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border-button-default bg-background-primary-default p-4 sm:p-5 lg:sticky lg:top-7 lg:max-h-[calc(100dvh-7.5rem)]">
      {heading}
      <div className="relative min-h-0 lg:flex-auto">
        <div onScroll={fade.onScroll} className="space-y-4 lg:h-full lg:overflow-y-auto">
          {children}
        </div>
        <ScrollFade progress={fade.progress} className="hidden lg:block" />
      </div>
    </div>
  );
}

function ShareQueue({ ownerId }: { ownerId: string }) {
  const user = useAuthStore((state) => state.user);
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const en = language === 'en';
  const periodFormat = new Intl.DateTimeFormat(en ? 'en-BD' : 'bn-BD', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });

  const [kind, setKind] = useState<ShareKind>('invoices');
  const [page, setPage] = useState(1);
  const [languageOverride, setLanguageOverride] = useState<{
    appLanguage: Language;
    documentLanguage: Language;
  }>();
  const draftLanguage = languageOverride?.appLanguage === language
    ? languageOverride.documentLanguage
    : language;
  if (languageOverride && languageOverride.appLanguage !== language) {
    setLanguageOverride(undefined);
  }
  const [previewMode, setPreviewMode] = useState<'message' | 'template'>('message');
  const [selectedId, setSelectedId] = useState<string>();
  const [customNotices, setCustomNotices] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [shared, setShared] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`barivara-shared:${ownerId}`) ?? '{}') ?? {};
    } catch {
      return {};
    }
  });

  // General Notice Composer State
  const [generalCategory, setGeneralCategory] = useState<GeneralNoticeCategory>('ANNOUNCEMENT');
  const [generalPropertyId, setGeneralPropertyId] = useState<string>('');
  const [generalRecipient, setGeneralRecipient] = useState<string>('');
  const [removedPhonesByProperty, setRemovedPhonesByProperty] = useState<Record<string, string[]>>({});
  const [downloadedDraft, setDownloadedDraft] = useState<string>();
  const [generalEffectiveDate, setGeneralEffectiveDate] = useState<string>('');
  const [generalPreset, setGeneralPreset] = useState<(typeof GENERAL_PRESETS)[number]>();
  const [customGeneralTitle, setCustomGeneralTitle] = useState<string>();
  const [customGeneralBody, setCustomGeneralBody] = useState<string>();
  const generalTitle = customGeneralTitle
    ?? (draftLanguage === 'en' ? generalPreset?.titleEn : generalPreset?.titleBn)
    ?? '';
  const generalBody = customGeneralBody
    ?? (draftLanguage === 'en' ? generalPreset?.bodyEn : generalPreset?.bodyBn)
    ?? '';
  const ledgerRef=useRef<HTMLDivElement>(null);
  const generalExportRef = useRef<HTMLDivElement>(null);

  const propertiesQuery = useQuery({
    queryKey: ['ready-to-share-properties', ownerId],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiResponse<Property[]>>('/properties?limit=100');
      return data.data ?? [];
    },
    enabled: kind === 'general',
  });

  const selectedProperty =
    propertiesQuery.data?.find((p) => p.id === generalPropertyId) ?? propertiesQuery.data?.[0] ?? null;

  const propertyId = selectedProperty?.id ?? '';
  const removedPhones = removedPhonesByProperty[propertyId] ?? [];
  const recipientsQuery = useQuery({
    queryKey: ['ready-to-share-recipients', ownerId, propertyId],
    enabled: kind === 'general' && Boolean(propertyId),
    queryFn: async ({ signal }) => {
      const recipients: NoticeRecipient[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const { data } = await apiClient.get<ApiResponse<Tenant[]>>('/tenants', {
          params: { propertyId, page, limit: 100 },
          signal,
        });
        for (const tenant of data.data ?? []) {
          const phone = formatWhatsAppPhone(tenant.phone);
          if (tenant.isActive && tenant.currentProperty?.id === propertyId && tenant.currentUnit && phone) {
            recipients.push({ phone, flatNumber: tenant.currentUnit.unitNumber });
          }
        }
        totalPages = data.meta?.totalPages ?? 1;
        page += 1;
      } while (page <= totalPages);

      const byPhone = new Map<string, NoticeRecipient>();
      for (const recipient of sortByUnitNumber(recipients, (item) => item.flatNumber)) {
        const existing = byPhone.get(recipient.phone);
        if (existing) {
          const flats = existing.flatNumber.split(', ');
          if (!flats.includes(recipient.flatNumber)) existing.flatNumber += `, ${recipient.flatNumber}`;
        } else {
          byPhone.set(recipient.phone, recipient);
        }
      }
      return [...byPhone.values()];
    },
  });

  const queue = useQuery({
    queryKey: ['ready-to-share', ownerId, kind, page],
    refetchOnMount: 'always',
    enabled: kind !== 'general',
    queryFn: async () => {
      const params = `page=${page}&limit=20`;
      if (kind === 'payments') {
        const { data } = await apiClient.get<ApiResponse<Payment[]>>(`/payments?${params}&status=COMPLETED`);
        const drafts = (data.data ?? []).flatMap((payment) =>
          payment.status === 'COMPLETED' && payment.monthlyRent && payment.monthlyRent.status !== 'CANCELLED'
            ? [prepareDraft(payment.monthlyRent, payment)]
            : []);
        return {
          drafts: sortByUnitNumber(drafts, (d) => d.unitNumber),
          totalPages: data.meta?.totalPages ?? 1,
        };
      }

      const { data } = await apiClient.get<ApiResponse<MonthlyRent[]>>(`/monthly-rents?${params}`);
      const drafts = (data.data ?? [])
        .filter((rent) => rent.status !== 'CANCELLED')
        .map((rent) => prepareDraft(rent));
      return {
        drafts: sortByUnitNumber(drafts, (d) => d.unitNumber),
        totalPages: data.meta?.totalPages ?? 1,
      };
    },
  });

  const selected = kind !== 'general' ? queue.data?.drafts.find((draft) => draft.id === selectedId) : undefined;
  const signatureId = selected?.payment?.ownerSignatureSnapshotId ?? user?.signatureFileId;
  const signature = useQuery({
    queryKey: ['document-signature', ownerId, signatureId],
    queryFn: () => getFileDownloadUrl(signatureId!),
    enabled: Boolean(signatureId),
    retry: false,
  });
  const sharedKey = (id: string) => `${kind}:${id}`;
  const selectedNotice = selected ? (customNotices[selected.id] ?? '') : '';

  const generalMessageText = buildGeneralNoticeWhatsAppText({
    category: generalCategory,
    title: generalTitle,
    body: generalBody,
    propertyName: selectedProperty?.name,
    recipientLabel: generalRecipient,
    effectiveDate: generalEffectiveDate || null,
    ownerName: user?.name,
    isEn: draftLanguage === 'en',
  });

  const messageText =
    kind === 'general'
      ? generalMessageText
      : selected
        ? selected.buildMessage(draftLanguage === 'en', selectedNotice)
        : '';

  const markShared = (id: string) => {
    const next = { ...shared, [sharedKey(id)]: !shared[sharedKey(id)] };
    setShared(next);
    try {
      localStorage.setItem(`barivara-shared:${ownerId}`, JSON.stringify(next));
    } catch {
      // The current session still reflects the user's selection.
    }
  };

  const handleCopyMessage = async () => {
    if (!messageText) return;
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      toast.success(en ? 'WhatsApp message copied' : 'হোয়াটসঅ্যাপ বার্তা কপি হয়েছে');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(en ? 'Could not copy message' : 'বার্তা কপি করা যায়নি');
    }
  };

  const exportDocument = async (action:'png'|'pdf'|'print'|'share') => {
    const node = kind==='general'?generalExportRef.current:ledgerRef.current;
    if (!node) return;
    try {
      setIsDownloading(true);
      await waitForRenderReady(node);
      const height = node.offsetHeight || node.scrollHeight || 600;
      const dataUrl = await toPng(node, {
        quality: 1,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
        width: CANONICAL_DOCUMENT_WIDTH,
        height,
      });
      const name = 'barivara-'+kind+'-'+Date.now();
      if(action==='pdf') return await downloadPdf(dataUrl,name)
      if(action==='print') return await printImage(dataUrl)
      if(action==='share'){
        const files=[new File([dataUrlToBlob(dataUrl)],name+'.png',{type:'image/png'})]
        if(navigator.canShare?.({files})){
          try {await navigator.share({files}); return} catch(error){
            if(error instanceof Error && error.name==='AbortError')return
          }
        }
        if (selected && kind !== 'general') setDownloadedDraft(`${kind}:${selected.id}`);
        toast.info(en?'Attach the downloaded image in WhatsApp':'ডাউনলোড করা ছবিটি হোয়াটসঅ্যাপে সংযুক্ত করুন')
      }
      const link = document.createElement('a');
      link.download = name+'.png';
      link.href = dataUrl;
      link.click();
    } catch {
      toast.error(en ? 'Could not export document' : 'নথি তৈরি করা যায়নি');
    } finally {
      setIsDownloading(false);
    }
  };

  const busy = isDownloading || signature.isFetching;
  const exportButtons = <>
    <Button variant="outline" disabled={busy} onClick={()=>void exportDocument('png')}>
      {isDownloading?<RiLoader4Line className="size-4 animate-spin"/>:<RiDownloadLine className="size-4"/>} PNG
    </Button>
    <Button variant="outline" disabled={busy} onClick={()=>void exportDocument('pdf')}>PDF ↓</Button>
    <Button variant="outline" disabled={busy} onClick={()=>void exportDocument('print')}>{en?'Print':'প্রিন্ট'}</Button>
  </>

  const applyPreset = (preset: (typeof GENERAL_PRESETS)[number]) => {
    setGeneralCategory(preset.category);
    setGeneralPreset(preset);
    setCustomGeneralTitle(undefined);
    setCustomGeneralBody(undefined);
  };

  const documentLanguageSelect = (
    <select
      className="rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-caption-1-semibold text-text-primary"
      aria-label={en ? 'Document and message language' : 'নথি ও বার্তার ভাষা'}
      value={draftLanguage}
      disabled={isDownloading}
      onChange={(event) => setLanguageOverride({
        appLanguage: language,
        documentLanguage: event.target.value === 'en' ? 'en' : 'bn',
      })}
    >
      <option value="bn">বাংলা</option>
      <option value="en">English</option>
    </select>
  );

  const shareImageButton = (
    <Button disabled={busy} onClick={() => void exportDocument('share')}>
      <RiWhatsappLine className="size-4" />
      {en ? 'Share image via WhatsApp' : 'হোয়াটসঅ্যাপে ছবি শেয়ার'}
    </Button>
  );

  return (
    <section className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-title-2-semibold text-text-primary">{t.readyToShare}</h1>
        <p className="text-body-regular text-text-secondary">
          {en
            ? 'Review rent notices, compose general building announcements, or share payment receipts via WhatsApp.'
            : 'ভাড়ার নোটিশ দেখুন, সাধারণ ঘোষণা তৈরি করুন অথবা পেমেন্ট রশিদ হোয়াটসঅ্যাপে পাঠান।'}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        {([
          { id: 'invoices', label: en ? 'Rent payment notice' : 'ভাড়ার নোটিশ' },
          { id: 'payments', label: en ? 'Payment receipts' : 'পেমেন্টের রশিদ' },
          { id: 'general', label: en ? 'General notice' : 'সাধারণ নোটিশ' },
        ] as const).map((tab) => (
          <Button
            key={tab.id}
            variant={kind === tab.id ? 'default' : 'outline'}
            aria-pressed={kind === tab.id}
            onClick={() => {
              setKind(tab.id);
              setPage(1);
              setSelectedId(undefined);
              if (tab.id === 'general') {
                setPreviewMode('template');
              }
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {kind === 'general' ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start">
          {/* Hidden unscaled 600px export node */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 opacity-0 -z-50"
            style={{ width: CANONICAL_DOCUMENT_WIDTH }}
          >
            <RentDocument signatureUrl={signature.data}
              ref={generalExportRef}
              mode="general-notice"
              category={generalCategory}
              title={generalTitle}
              body={generalBody}
              property={selectedProperty}
              recipientLabel={generalRecipient}
              effectiveDate={generalEffectiveDate || null}
              owner={{ name: user?.name, phone: user?.phone }}
              language={draftLanguage}
            />
          </div>

          {/* Left: Composer Form */}
          <div className="space-y-4 rounded-2xl border border-border-button-default bg-background-primary-default p-4 sm:p-5">
            <div className="space-y-2 pb-3 border-b border-separator-border">
              <h2 className="text-headline-semibold text-text-primary">
                {en ? 'Compose general notice' : 'সাধারণ নোটিশ লিখুন'}
              </h2>
              <p className="text-caption-1-regular text-text-secondary">
                {en
                  ? 'Announcements, maintenance schedules, or updated building rules.'
                  : 'ভবনের ঘোষণা, রক্ষণাবেক্ষণ বা নতুন নিয়মাবলি।'}
              </p>
            </div>

            {/* Starter Presets */}
            <div className="space-y-1.5">
              <span className="block text-caption-1-semibold text-text-secondary">
                {en ? 'Quick templates' : 'দ্রুত টেমপ্লেট'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {GENERAL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="rounded-full border border-border-button-default bg-background-secondary-default px-2.5 py-1 text-caption-1-semibold text-text-secondary hover:border-accent-600 hover:text-text-primary transition-colors"
                  >
                    {en ? preset.labelEn : preset.labelBn}
                  </button>
                ))}
              </div>
            </div>

            {/* Category */}
            <div className="space-y-1.5">
              <label htmlFor="general-category" className="block text-caption-1-semibold text-text-primary">
                {en ? 'Notice type' : 'নোটিশের ধরন'}
              </label>
              <select
                id="general-category"
                value={generalCategory}
                onChange={(e) => setGeneralCategory(e.target.value as GeneralNoticeCategory)}
                className="w-full rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm text-text-primary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {en ? opt.labelEn : opt.labelBn}
                  </option>
                ))}
              </select>
            </div>

            {/* Property */}
            {propertiesQuery.data && propertiesQuery.data.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="general-property" className="block text-caption-1-semibold text-text-primary">
                  {en ? 'Property' : 'বাড়ি / প্রপার্টি'}
                </label>
                <select
                  id="general-property"
                  value={selectedProperty?.id ?? ''}
                  onChange={(e) => setGeneralPropertyId(e.target.value)}
                  className="w-full rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm text-text-primary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
                >
                  {propertiesQuery.data.map((prop) => (
                    <option key={prop.id} value={prop.id}>
                      {prop.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Recipient + Effective Date */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="general-recipient" className="block text-caption-1-semibold text-text-primary">
                  {en ? 'Issued to' : 'প্রাপক'}
                </label>
                <input
                  id="general-recipient"
                  type="text"
                  value={generalRecipient}
                  onChange={(e) => setGeneralRecipient(e.target.value)}
                  placeholder={en ? 'All residents / tenants' : 'সকল ভাড়াটিয়া / বাসিন্দা'}
                  className="w-full rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="general-effective-date" className="block text-caption-1-semibold text-text-primary">
                  {en ? 'Effective date' : 'কার্যকর তারিখ'}
                </label>
                <input
                  id="general-effective-date"
                  type="date"
                  value={generalEffectiveDate}
                  onChange={(e) => setGeneralEffectiveDate(e.target.value)}
                  className="w-full rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm text-text-primary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
                />
              </div>
            </div>

            <GeneralNoticeRecipients
              key={propertyId}
              recipients={recipientsQuery.data ?? []}
              removedPhones={removedPhones}
              onSelectionChange={(excludedPhones) => setRemovedPhonesByProperty((previous) => ({
                ...previous,
                [propertyId]: excludedPhones,
              }))}
              message={previewMode === 'template' ? null : generalMessageText}
              onDownloadImage={() => void exportDocument('png')}
              imageBusy={busy}
              status={propertyId ? recipientsQuery.status : propertiesQuery.status}
              en={en}
            />

            {/* Subject */}
            <div className="space-y-1.5">
              <label htmlFor="general-title" className="block text-caption-1-semibold text-text-primary">
                {en ? 'Subject / Title' : 'বিষয় / শিরোনাম'}
              </label>
              <input
                id="general-title"
                type="text"
                value={generalTitle}
                onChange={(e) => setCustomGeneralTitle(e.target.value)}
                placeholder={en ? 'e.g. Updated main gate closing hours' : 'যেমন: প্রধান গেট বন্ধের নতুন সময়সূচি'}
                className="w-full rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
              />
            </div>

            {/* Body */}
            <div className="space-y-1.5">
              <label htmlFor="general-body" className="block text-caption-1-semibold text-text-primary">
                {en ? 'Message details' : 'বিস্তারিত বিবরণ'}
              </label>
              <textarea
                id="general-body"
                rows={5}
                value={generalBody}
                onChange={(e) => setCustomGeneralBody(e.target.value)}
                placeholder={
                  en
                    ? 'Write the announcement, rule update, or instructions clearly…'
                    : 'ঘোষণা, নিয়মাবলি পরিবর্তন বা প্রয়োজনীয় নির্দেশনা বিস্তারিত লিখুন…'
                }
                className="w-full resize-y rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm leading-relaxed text-text-primary placeholder:text-text-tertiary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
              />
            </div>
          </div>

          {/* Right: Live Preview & Export */}
          <StickyPreview heading={
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-separator-border">
              <div className="min-w-0">
                <h2 className="text-headline-semibold text-text-primary truncate">
                  {en ? 'Notice preview' : 'নোটিশের পূর্বরূপ'}
                </h2>
                <p className="text-caption-1-regular text-text-secondary">
                  {en ? 'Updates live as you compose.' : 'লেখার সাথে সাথে স্বয়ংক্রিয়ভাবে হালনাগাদ হয়।'}
                </p>
              </div>
              {documentLanguageSelect}
            </div>
          }>
            <div className="inline-flex rounded-lg border border-border-button-default bg-background-secondary-default p-1 gap-1">
              <button
                type="button"
                onClick={() => setPreviewMode('template')}
                aria-pressed={previewMode === 'template'}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-caption-1-semibold transition-colors',
                  previewMode === 'template'
                    ? 'bg-background-primary-default text-text-primary shadow-2xs'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <RiFileTextLine className="size-3.5" />
                {en ? 'Notice Template' : 'নোটিশ টেমপ্লেট'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('message')}
                aria-pressed={previewMode === 'message'}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-caption-1-semibold transition-colors',
                  previewMode === 'message'
                    ? 'bg-background-primary-default text-text-primary shadow-2xs'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                <RiMessage2Line className="size-3.5" />
                {en ? 'WhatsApp Text' : 'হোয়াটসঅ্যাপ বার্তা'}
              </button>
            </div>

            {previewMode === 'message' ? (
              <pre className="whitespace-pre-wrap break-words rounded-xl border border-separator-border bg-background-secondary-default p-4 font-sans text-body-regular text-text-primary leading-relaxed">
                {generalMessageText}
              </pre>
            ) : (
              <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3 sm:p-4">
                <ScaledDocumentPreview>
                  <RentDocument signatureUrl={signature.data}
                    mode="general-notice"
                    category={generalCategory}
                    title={generalTitle}
                    body={generalBody}
                    property={selectedProperty}
                    recipientLabel={generalRecipient}
                    effectiveDate={generalEffectiveDate || null}
                    owner={{ name: user?.name, phone: user?.phone }}
                    language={draftLanguage}
                  />
                </ScaledDocumentPreview>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {previewMode === 'template' ? shareImageButton : (
                <a
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 px-3.5 py-2 text-body-medium text-white hover:bg-accent-700 transition-colors"
                  href={getWhatsAppShareUrl(null, generalMessageText)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <RiWhatsappLine className="size-4" />
                  {en ? 'Choose WhatsApp contact or group' : 'হোয়াটসঅ্যাপ পরিচিতি বা গ্রুপ বাছুন'}
                </a>
              )}
              <Button variant="outline" onClick={() => void handleCopyMessage()} className="gap-1.5">
                {copied ? <RiCheckLine className="size-4 text-status-success" /> : <RiFileCopyLine className="size-4" />}
                {copied ? (en ? 'Copied' : 'কপি হয়েছে') : (en ? 'Copy message' : 'বার্তা কপি')}
              </Button>
              {exportButtons}
            </div>
          </StickyPreview>
        </div>
      ) : (
        <>
          {queue.isPending && (
            <p role="status" className="text-body-regular text-text-secondary">
              {en ? 'Loading drafts…' : 'খসড়া লোড হচ্ছে…'}
            </p>
          )}
          {queue.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-border-error-default bg-background-tertiary-error p-3 text-text-error-primary">
              <p className="text-body-medium">{en ? 'Could not load drafts.' : 'খসড়া লোড করা যায়নি।'}</p>
              <Button variant="outline" onClick={() => void queue.refetch()}>
                {en ? 'Retry' : 'আবার চেষ্টা করুন'}
              </Button>
            </div>
          )}
          {!queue.isError && queue.data?.drafts.length === 0 && (
            <p className="text-body-regular text-text-secondary">
              {en ? 'No drafts on this page.' : 'এই পাতায় কোনো খসড়া নেই।'}
            </p>
          )}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start">
            <ul className="space-y-2.5">
              {!queue.isError && queue.data?.drafts.map((draft) => {
                const isSelected = selectedId === draft.id;
                const isShared = Boolean(shared[sharedKey(draft.id)]);
                return (
                  <li key={draft.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedId(draft.id)}
                      className={cx(
                        'flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors bg-background-primary-default',
                        isSelected
                          ? 'border-accent-600 bg-accent-50/40'
                          : 'border-border-button-default hover:border-accent-400',
                      )}
                    >
                      <span className="min-w-0 space-y-0.5">
                        <span className="block font-semibold text-body-medium text-text-primary truncate">
                          {draft.tenantName || (en ? 'Tenant' : 'ভাড়াটিয়া')}
                        </span>
                        <span className="block text-caption-1-regular text-text-secondary tabular-nums">
                          {[draft.unitNumber, periodFormat.format(draft.period), formatCurrency(draft.amount, language)]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        <span className="block text-caption-1-regular text-text-tertiary tabular-nums">
                          {draft.phone
                            ? `+${draft.phone}`
                            : (en ? 'No valid WhatsApp number' : 'সঠিক হোয়াটসঅ্যাপ নম্বর নেই')}
                        </span>
                      </span>
                      <span
                        className={cx(
                          'inline-flex items-center rounded-full px-2.5 py-0.5 text-caption-1-semibold shrink-0',
                          isShared
                            ? 'bg-status-green-background text-status-green-text'
                            : 'bg-background-secondary-default text-text-secondary',
                        )}
                      >
                        {isShared
                          ? (en ? 'Marked shared' : 'শেয়ার করা হয়েছে')
                          : (en ? 'Review draft' : 'খসড়া দেখুন')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {selected && !queue.isError && (
              <StickyPreview heading={
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-separator-border">
                  <div className="min-w-0">
                    <h2 className="text-headline-semibold text-text-primary truncate">
                      {selected.tenantName || (en ? 'Message preview' : 'বার্তার পূর্বরূপ')}
                    </h2>
                    <p className="text-caption-1-regular text-text-secondary">
                      {selected.kind === 'invoices'
                        ? (en ? 'Rent payment notice draft' : 'ভাড়া পরিশোধের নোটিশ খসড়া')
                        : (en ? 'Payment receipt draft' : 'মানি রিসিট খসড়া')}
                    </p>
                  </div>
                  {documentLanguageSelect}
                </div>
              }>
                {/* Preview Mode Switcher */}
                <div className="inline-flex rounded-lg border border-border-button-default bg-background-secondary-default p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('message')}
                    aria-pressed={previewMode === 'message'}
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-caption-1-semibold transition-colors',
                      previewMode === 'message'
                        ? 'bg-background-primary-default text-text-primary shadow-2xs'
                        : 'text-text-secondary hover:text-text-primary',
                    )}
                  >
                    <RiMessage2Line className="size-3.5" />
                    {en ? 'WhatsApp Text' : 'হোয়াটসঅ্যাপ বার্তা'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('template')}
                    aria-pressed={previewMode === 'template'}
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-caption-1-semibold transition-colors',
                      previewMode === 'template'
                        ? 'bg-background-primary-default text-text-primary shadow-2xs'
                        : 'text-text-secondary hover:text-text-primary',
                    )}
                  >
                    <RiFileTextLine className="size-3.5" />
                    {selected.kind === 'invoices'
                      ? (en ? 'Notice Template' : 'নোটিশ টেমপ্লেট')
                      : (en ? 'Receipt Template' : 'রশিদ টেমপ্লেট')}
                  </button>
                </div>

                {/* Custom Notice Field for Rent Notices */}
                {selected.kind === 'invoices' && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="custom-notice-input"
                      className="block text-caption-1-semibold text-text-primary"
                    >
                      {en ? 'Notice / Special Note' : 'বিশেষ নোটিশ / মন্তব্য'}
                      <span className="ml-1.5 font-normal text-text-tertiary">
                        ({en ? 'optional' : 'ঐচ্ছিক'})
                      </span>
                    </label>
                    <textarea
                      id="custom-notice-input"
                      rows={3}
                      value={selectedNotice}
                      onChange={(event) =>
                        setCustomNotices((prev) => ({
                          ...prev,
                          [selected.id]: event.target.value,
                        }))
                      }
                      placeholder={
                        en
                          ? 'Add payment instructions (e.g. bKash number), deadline reminder, or building notice…'
                          : 'বিকাশ নম্বর, পরিশোধের নির্দেশনা বা কোনো বিশেষ নোটিশ লিখুন…'
                      }
                      className="w-full resize-y rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-base sm:text-sm leading-relaxed text-text-primary placeholder:text-text-tertiary focus:border-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-600/20"
                    />
                    <p className="text-caption-1-regular text-text-tertiary">
                      {en
                        ? 'Included automatically in both the WhatsApp message and the notice template preview.'
                        : 'হোয়াটসঅ্যাপ বার্তা এবং নোটিশ টেমপ্লেট উভয় জায়গাতেই স্বয়ংক্রিয়ভাবে যুক্ত হবে।'}
                    </p>
                  </div>
                )}

                {/* Preview Content */}
                {previewMode === 'message' ? (
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-separator-border bg-background-secondary-default p-4 font-sans text-body-regular text-text-primary leading-relaxed">
                    {messageText}
                  </pre>
                ) : (
                  <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3 sm:p-4">
                    <ScaledDocumentPreview>
                      {selected.kind === 'payments' && selected.payment ? (
                        <RentDocument signatureUrl={signature.data} ref={ledgerRef}
                          mode="payment-receipt"
                          property={selected.rent.agreement?.unit?.property}
                          unit={selected.rent.agreement?.unit}
                          tenantName={selected.tenantName}
                          tenantPhone={selected.tenantPhone}
                          owner={selected.payment.owner ?? selected.rent.agreement?.unit?.property?.owner}
                          language={draftLanguage}
                          receiptId={selected.payment.id}
                          paymentDate={selected.payment.paymentDate}
                          paymentMethod={selected.payment.paymentMethod}
                          transactionId={selected.payment.transactionId}
                          amountPaid={selected.payment.amount}
                          month={selected.rent.month}
                          year={selected.rent.year}
                          baseRent={Number(selected.rent.rent)}
                          serviceFee={Number(selected.rent.serviceFee || 0)}
                          parkingFee={Number(selected.rent.parkingFee || 0)}
                          extraCharge={Number(selected.rent.extraCharge || 0)}
                          lateFee={Number(selected.rent.lateFee || 0)}
                          discount={Number(selected.rent.discount || 0)}
                          totalAmount={Number(selected.rent.totalAmount)}
                          remainingAmount={Number(selected.rent.remainingAmount)}
                          note={selected.payment.note}
                        />
                      ) : (
                        <RentDocument signatureUrl={signature.data} ref={ledgerRef}
                          mode="notice"
                          noticeId={selected.rent.id}
                          createdAt={selected.rent.createdAt}
                          month={selected.rent.month}
                          year={selected.rent.year}
                          dueDate={selected.rent.dueDate}
                          property={selected.rent.agreement?.unit?.property}
                          unit={selected.rent.agreement?.unit}
                          tenantName={selected.tenantName}
                          tenantPhone={selected.tenantPhone}
                          owner={selected.rent.agreement?.unit?.property?.owner}
                          language={draftLanguage}
                          baseRent={Number(selected.rent.rent)}
                          serviceFee={Number(selected.rent.serviceFee || 0)}
                          parkingFee={Number(selected.rent.parkingFee || 0)}
                          extraCharge={Number(selected.rent.extraCharge || 0)}
                          lateFee={Number(selected.rent.lateFee || 0)}
                          discount={Number(selected.rent.discount || 0)}
                          totalAmount={Number(selected.rent.totalAmount)}
                          paidAmount={Number(selected.rent.paidAmount || 0)}
                          remainingAmount={Number(selected.rent.remainingAmount)}
                          notice={selectedNotice}
                        />
                      )}
                    </ScaledDocumentPreview><div className="mt-3 flex flex-wrap gap-2">{exportButtons}</div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {previewMode === 'template' && shareImageButton}
                  {selected.phone && (previewMode !== 'template' || downloadedDraft === `${kind}:${selected.id}`) && (
                    <a
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 px-3.5 py-2 text-body-medium text-white hover:bg-accent-700 transition-colors"
                      href={getWhatsAppShareUrl(selected.phone, previewMode === 'template' ? '' : messageText)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <RiWhatsappLine className="size-4" />
                      {en ? 'Open WhatsApp chat' : 'হোয়াটসঅ্যাপ চ্যাট খুলুন'}
                    </a>
                  )}
                  <Button variant="outline" onClick={() => void handleCopyMessage()} className="gap-1.5">
                    {copied ? <RiCheckLine className="size-4 text-status-success" /> : <RiFileCopyLine className="size-4" />}
                    {copied
                      ? (en ? 'Copied' : 'কপি হয়েছে')
                      : (en ? 'Copy message' : 'বার্তা কপি')}
                  </Button>
                  <Button variant="outline" onClick={() => markShared(selected.id)}>
                    {shared[sharedKey(selected.id)]
                      ? (en ? 'Undo shared mark' : 'শেয়ার চিহ্ন সরান')
                      : (en ? 'Mark as shared' : 'শেয়ার হিসেবে চিহ্নিত করুন')}
                  </Button>
                </div>
              </StickyPreview>
            )}
          </div>

          {(page > 1 || (queue.data?.totalPages ?? 1) > 1) && (
            <nav aria-label={en ? 'Draft pages' : 'খসড়ার পাতা'} className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => {
                  setPage(page - 1);
                  setSelectedId(undefined);
                }}
              >
                {en ? 'Previous' : 'আগের পাতা'}
              </Button>
              <span className="text-body-medium tabular-nums">
                {page.toLocaleString(en ? 'en' : 'bn')}
              </span>
              <Button
                variant="outline"
                disabled={page >= (queue.data?.totalPages ?? 1)}
                onClick={() => {
                  setPage(page + 1);
                  setSelectedId(undefined);
                }}
              >
                {en ? 'Next' : 'পরের পাতা'}
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
