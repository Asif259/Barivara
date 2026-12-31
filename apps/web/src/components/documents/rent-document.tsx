'use client';

import React, { forwardRef } from 'react';
import { useAuthStore } from '@/stores/auth-store';
import { takaWords } from '@/lib/taka-words';
import Image from 'next/image';
import { formatCurrency, formatBnDate } from '@/lib/utils';

export const CANONICAL_DOCUMENT_WIDTH = 600;

export function WhatsAppIcon({
  className = 'w-4 h-4',
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m.01 1.67c2.2 0 4.26.86 5.82 2.42a8.225 8.225 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.24 8.24-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.19 8.19 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24m4.52 11.66c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.02-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.44.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1s.9 2.44 1.02 2.61c.13.17 1.77 2.7 4.29 3.78.6.26 1.07.41 1.44.53.6.19 1.15.16 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.17-.48-.29" />
    </svg>
  );
}

/**
 * Waits until web fonts and every <img> inside `node` (logo, owner signature) are
 * loaded and decoded, so the capture never contains a half-loaded image.
 */
export async function waitForRenderReady(node: HTMLElement): Promise<void> {
  try {
    if ('fonts' in document) {
      await document.fonts.ready;
    }
  } catch (error) {
    console.warn('Font loading check failed:', error);
  }

  const images = Array.from(node.querySelectorAll('img'));
  const imagesReady = Promise.all(
    images.map((img) => {
      if (img.complete) {
        return img.decode
          ? img.decode().catch(() => undefined)
          : Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  );

  await Promise.race([
    imagesReady,
    new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
  ]);
}

/**
 * Safely converts a base64 Data URL to a Blob in memory without using `fetch()`.
 * This avoids Content Security Policy (connect-src) restrictions and runs synchronously.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64Data] = dataUrl.split(',');
  const mimeMatch = header?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binaryString = atob(base64Data || '');
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Prints the exported receipt/notice image through a hidden iframe.
 */
export function printImage(dataUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (
      typeof dataUrl !== 'string' ||
      (!dataUrl.startsWith('data:image/png;base64,') &&
        !dataUrl.startsWith('data:image/jpeg;base64,') &&
        !dataUrl.startsWith('data:image/webp;base64,'))
    ) {
      reject(new Error('Invalid image data URL format'));
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';

    const remove = () => iframe.parentNode?.removeChild(iframe);

    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        remove();
        reject(new Error('Print frame is unavailable'));
        return;
      }
      win.onafterprint = remove;
      window.setTimeout(remove, 60000);
      win.focus();
      win.print();
      resolve();
    };

    iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title></title><style>
      @page { size: A4 portrait; margin: 12mm 15mm; }
      html, body { margin: 0; padding: 0; background: #fff; }
      body { display: flex; justify-content: center; align-items: flex-start; }
      img { width: 100%; max-height: 270mm; object-fit: contain; height: auto; display: block; margin: 0 auto; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    </style></head><body><img src="${dataUrl}" alt="" /></body></html>`;

    document.body.appendChild(iframe);
  });
}

export interface BaseRentDocumentProps {
  property?: {
    id?: string;
    name?: string;
    address?: string;
  } | null;
  unit?: {
    id?: string;
    unitNumber: string;
  } | null;
  tenantName?: string | null;
  tenantPhone?: string | null;
  owner?: {
    name?: string | null;
    phone?: string | null;
  } | null;
  signatureUrl?: string | null;
  language?: 'bn' | 'en';
  className?: string;
}

export interface NoticeDocumentProps extends BaseRentDocumentProps {
  mode: 'notice';
  noticeId: string | number;
  createdAt?: Date | string | null;
  month: number;
  year: number;
  dueDate?: Date | string | null;
  baseRent: number;
  serviceFee?: number;
  parkingFee?: number;
  extraCharge?: number;
  lateFee?: number;
  discount?: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  notice?: string | null;
}

export interface PaymentReceiptDocumentProps extends BaseRentDocumentProps {
  mode: 'payment-receipt';
  receiptId: string;
  paymentDate: Date | string;
  paymentMethod: string;
  transactionId?: string | null;
  amountPaid: number;
  month?: number | null;
  year?: number | null;
  baseRent?: number;
  serviceFee?: number;
  parkingFee?: number;
  extraCharge?: number;
  lateFee?: number;
  discount?: number;
  totalAmount?: number;
  remainingAmount?: number;
  note?: string | null;
}

export type GeneralNoticeCategory =
  'ANNOUNCEMENT' | 'RULES' | 'MAINTENANCE' | 'URGENT';

export interface GeneralNoticeDocumentProps extends BaseRentDocumentProps {
  mode: 'general-notice';
  noticeId?: string | number;
  category: GeneralNoticeCategory;
  title: string;
  body: string;
  recipientLabel?: string | null;
  effectiveDate?: Date | string | null;
  issuedAt?: Date | string | null;
}

export type RentDocumentProps =
  | NoticeDocumentProps
  | PaymentReceiptDocumentProps
  | GeneralNoticeDocumentProps;

export const RentDocument = forwardRef<HTMLDivElement, RentDocumentProps>(
  function RentDocument(props, ref) {
    const {
      property,
      unit,
      tenantName,
      tenantPhone,
      owner,
      signatureUrl,
      language = 'bn',
      className = '',
    } = props;

    const isEn = language === 'en';

    const docFontFamily = isEn
      ? 'var(--font-inter, "Inter"), var(--font-bengali, "Noto Sans Bengali"), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : 'var(--font-bengali, "Noto Sans Bengali"), var(--font-inter, "Inter"), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

    const toBnNum = (val: number | string | null | undefined): string => {
      if (val === null || val === undefined) return '';
      if (isEn) return String(val);
      const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
      return String(val).replace(
        /[0-9]/g,
        (digit) => bnDigits[parseInt(digit, 10)],
      );
    };

    const bnMonths = [
      'জানুয়ারি',
      'ফেব্রুয়ারি',
      'মার্চ',
      'এপ্রিল',
      'মে',
      'জুন',
      'জুলাই',
      'আগস্ট',
      'সেপ্টেম্বর',
      'অক্টোবর',
      'নভেম্বর',
      'ডিসেম্বর',
    ];
    const enMonths = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];

    const getMonthLabel = (m?: number | null, y?: number | null) => {
      if (!m) return '—';
      const monthName = isEn
        ? enMonths[m - 1] || String(m)
        : bnMonths[m - 1] || String(m);
      const yearStr = y ? (isEn ? String(y) : toBnNum(y)) : '';
      return `${monthName} ${yearStr}`.trim();
    };

    const translatePaymentMethod = (method?: string | null) => {
      if (!method) return '—';
      if (!isEn) {
        const map: Record<string, string> = {
          CASH: 'নগদ (Cash)',
          BKASH: 'বিকাশ (bKash)',
          NAGAD: 'নগদ (Nagad)',
          ROCKET: 'রকেট (Rocket)',
          BANK: 'ব্যাংক ট্রান্সফার',
          BANK_TRANSFER: 'ব্যাংক ট্রান্সফার',
          OTHER: 'অন্যান্য',
        };
        return map[method] || method;
      }
      const map: Record<string, string> = {
        CASH: 'Cash',
        BKASH: 'bKash',
        NAGAD: 'Nagad',
        ROCKET: 'Rocket',
        BANK: 'Bank Transfer',
        BANK_TRANSFER: 'Bank Transfer',
        OTHER: 'Other',
      };
      return map[method] || method;
    };

    const formatShortRef = (rawId?: string | number | null): string => {
      if (rawId === null || rawId === undefined) return '';
      const cleaned = String(rawId).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return cleaned.slice(0, 5);
    };

    const user = useAuthStore((state) => state.user);
    const t = (en: string, bn: string) => (isEn ? en : bn);
    const green = '#105746',
      rust = '#963e20',
      rule = '1px solid #d3dfda';
    const row: React.CSSProperties = {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 14,
    };
    const label: React.CSSProperties = {
      fontSize: 12,
      color: '#50645e',
      fontWeight: 500,
      lineHeight: 1.4,
    };
    const receipt = props.mode === 'payment-receipt';
    const general = props.mode === 'general-notice';
    const title = general
      ? t('General notice', 'সাধারণ নোটিশ')
      : receipt
        ? t('Money receipt', 'টাকা প্রাপ্তির রসিদ')
        : t('Rent payment notice', 'ভাড়া পরিশোধের নোটিশ');
    const id = receipt ? props.receiptId : props.noticeId;
    const shortId = formatShortRef(id);
    const date = receipt
      ? props.paymentDate
      : general
        ? props.issuedAt || new Date()
        : props.createdAt;
    const money = (n: number) => formatCurrency(n, language);
    const amount = general
      ? 0
      : Number(receipt ? props.amountPaid : props.remainingAmount);
    const accent = props.mode === 'notice' ? rust : green;
    const caretaker = [user?.caretakerName, toBnNum(user?.caretakerPhone)]
      .filter(Boolean)
      .join(' · ');
    const ownerName = owner?.name || user?.name;
    const ownerPhone = owner?.phone || user?.phone;
    const note = general ? '' : receipt ? props.note : props.notice;
    const charges: [string, number | undefined][] = general
      ? []
      : [
          [t('Monthly rent', 'মাসিক ভাড়া'), props.baseRent],
          [t('Service charge', 'সার্ভিস চার্জ'), props.serviceFee],
          [t('Parking', 'পার্কিং'), props.parkingFee],
          [t('Other charges', 'অন্যান্য খরচ'), props.extraCharge],
          [t('Late fee', 'বিলম্ব ফি'), props.lateFee],
          [t('Discount', 'ছাড়'), -Number(props.discount || 0)],
        ];
    return (
      <div
        ref={ref}
        lang={language}
        className={className}
        style={{
          width: CANONICAL_DOCUMENT_WIDTH,
          boxSizing: 'border-box',
          background: '#fff',
          color: '#172f29',
          fontFamily: docFontFamily,
          fontSize: 14,
          lineHeight: 1.55,
          overflowWrap: 'break-word',
          fontVariantNumeric: 'tabular-nums',
          padding: '0 30px 26px',
        }}
      >
        <div
          style={{
            height: 6,
            background: green,
            margin: '0 -30px',
            borderRight: '115px solid #bb904c',
          }}
        />
        <header
          style={{
            ...row,
            alignItems: 'center',
            padding: '20px 0',
            borderBottom: rule,
          }}
        >
          <Image
            src="/logo.png"
            width={46}
            height={46}
            alt="BariVara"
            unoptimized
            loading="eager"
            style={{ borderRadius: 10 }}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 20,
                fontWeight: 700,
                lineHeight: 1.25,
                letterSpacing: isEn ? '-0.01em' : 0,
                color: green,
                textWrap: 'balance',
              }}
            >
              {property?.name || 'BariVara'}
            </div>
            {property?.address && (
              <div style={{ ...label, marginTop: 2, textWrap: 'pretty' }}>
                {property.address}
              </div>
            )}
          </div>
          <div style={{ ...label, textAlign: 'right', whiteSpace: 'nowrap' }}>
            {receipt
              ? t('Payment date', 'পরিশোধের তারিখ')
              : t('Issue date', 'প্রকাশের তারিখ')}
            <div
              style={{
                fontSize: 14,
                fontWeight: 500,
                color: '#172f29',
                marginTop: 2,
              }}
            >
              {date ? formatBnDate(date, language) : '—'}
            </div>
          </div>
        </header>
        <div style={{ ...row, margin: '18px 0 16px', alignItems: 'center' }}>
          <h2
            style={{
              fontSize: 24,
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: isEn ? '-0.015em' : 0,
              color: green,
              margin: 0,
              textWrap: 'balance',
            }}
          >
            {title}
          </h2>
          {shortId && (
            <div
              style={{
                ...label,
                textAlign: 'right',
                whiteSpace: 'nowrap',
                color: '#172f29',
                fontWeight: 600,
              }}
            >
              <span style={{ color: '#50645e', fontWeight: 500 }}>
                {t('Ref.', 'নং')}{' '}
              </span>
              <bdi>{shortId}</bdi>
            </div>
          )}
        </div>
        <div style={row}>
          <div style={{ minWidth: 0 }}>
            <div style={label}>
              {general ? t('To', 'প্রাপক') : t('Tenant', 'ভাড়াটিয়া')}
            </div>
            <div style={{ marginTop: 2 }}>
              <strong style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.35 }}>
                {general
                  ? props.recipientLabel ||
                    tenantName ||
                    t('All residents', 'সকল বাসিন্দা')
                  : tenantName || '—'}
              </strong>
              {tenantPhone && (
                <span style={{ ...label, marginLeft: 8 }}>
                  <bdi>{toBnNum(tenantPhone)}</bdi>
                </span>
              )}
            </div>
          </div>
          {unit && (
            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <div style={label}>{t('Unit', 'ফ্ল্যাট')}</div>
              <strong style={{ fontSize: 15, fontWeight: 600 }}>
                <bdi>{toBnNum(unit.unitNumber)}</bdi>
              </strong>
            </div>
          )}
        </div>
        {general ? (
          <section
            style={{
              minHeight: 300,
              marginTop: 22,
              borderTop: rule,
              paddingTop: 16,
            }}
          >
            <div
              style={{
                ...row,
                color: props.category === 'URGENT' ? rust : green,
                fontSize: 13,
                fontWeight: 600,
                lineHeight: 1.4,
              }}
            >
              <span>
                {
                  {
                    URGENT: t('Urgent', 'জরুরি'),
                    RULES: t('House rules', 'বাড়ির নিয়মাবলি'),
                    MAINTENANCE: t('Maintenance', 'রক্ষণাবেক্ষণ'),
                    ANNOUNCEMENT: t('Announcement', 'ঘোষণা'),
                  }[props.category]
                }
              </span>
              {props.effectiveDate && (
                <span style={{ whiteSpace: 'nowrap' }}>
                  {t('Effective from', 'কার্যকর হবে')}{' '}
                  <bdi>{formatBnDate(props.effectiveDate, language)}</bdi>
                </span>
              )}
            </div>
            <h3
              style={{
                fontSize: 18,
                fontWeight: 700,
                lineHeight: 1.3,
                margin: '14px 0 12px',
                textWrap: 'balance',
              }}
            >
              {t('Subject', 'বিষয়')}: {props.title}
            </h3>
            <div
              style={{
                whiteSpace: 'pre-wrap',
                fontSize: 15,
                lineHeight: 1.65,
                maxWidth: '68ch',
                textWrap: 'pretty',
              }}
            >
              {props.body}
            </div>
          </section>
        ) : (
          <>
            <div style={{ ...row, margin: '14px 0 18px' }}>
              <div>
                {props.month && (
                  <>
                    <span style={label}>{t('Rent period', 'ভাড়ার মাস')}</span>
                    <div style={{ fontWeight: 600 }}>
                      {getMonthLabel(props.month, props.year)}
                    </div>
                  </>
                )}
              </div>
              <div style={{ textAlign: 'right', maxWidth: '60%' }}>
                <div style={label}>
                  {receipt
                    ? t('Payment method', 'পরিশোধের মাধ্যম')
                    : t('Due date', 'শেষ তারিখ')}
                </div>
                <strong style={{ color: accent, fontWeight: 600 }}>
                  {receipt
                    ? translatePaymentMethod(props.paymentMethod)
                    : props.dueDate
                      ? formatBnDate(props.dueDate, language)
                      : '—'}
                </strong>
                {receipt && props.transactionId && (
                  <div style={label}>
                    {t('Transaction', 'লেনদেন')} ·{' '}
                    <bdi>{props.transactionId}</bdi>
                  </div>
                )}
              </div>
            </div>
            {charges.some(([, n]) => Number(n)) && (
              <>
                <div
                  style={{
                    ...row,
                    background: '#eff4f1',
                    padding: '8px 12px',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <span>{t('Description', 'বিবরণ')}</span>
                  <span>{t('Amount (BDT)', 'পরিমাণ (টাকা)')}</span>
                </div>
                {charges.map(([name, n]) =>
                  Number(n) ? (
                    <div
                      key={name}
                      style={{
                        ...row,
                        padding: '7px 12px',
                        borderBottom: rule,
                      }}
                    >
                      <span>{name}</span>
                      <span>{money(Number(n))}</span>
                    </div>
                  ) : null,
                )}
              </>
            )}
            {props.totalAmount != null && (
              <div style={{ ...row, padding: '10px 12px 4px', fontWeight: 700 }}>
                <span>{t('Total bill', 'মোট বিল')}</span>
                <span>{money(props.totalAmount)}</span>
              </div>
            )}
            {(!receipt || props.remainingAmount != null) && (
              <div style={{ ...row, padding: '3px 12px 10px' }}>
                <span>
                  {receipt
                    ? t('Current balance due', 'বর্তমান বকেয়া')
                    : t('Already paid', 'পরিশোধিত')}
                </span>
                <span>
                  {money(
                    receipt ? (props.remainingAmount ?? 0) : props.paidAmount,
                  )}
                </span>
              </div>
            )}
            <div
              style={{
                ...row,
                alignItems: 'center',
                borderLeft: '4px solid ' + accent,
                background: receipt ? '#e5f5ec' : '#fff1e7',
                padding: '10px 14px',
                fontSize: 16,
                fontWeight: 700,
                color: accent,
              }}
            >
              <span>
                {receipt
                  ? t('Amount received', 'গৃহীত টাকা')
                  : t('Amount payable', 'প্রদেয় টাকা')}
              </span>
              <span style={{ fontSize: 22, lineHeight: 1.2 }}>
                {money(amount)}
              </span>
            </div>
            <div style={{ marginTop: 10, lineHeight: 1.5, textWrap: 'pretty' }}>
              <span style={label}>{t('In words', 'কথায়')}: </span>
              {takaWords(amount, isEn)}
            </div>
            {note && (
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  marginTop: 12,
                  lineHeight: 1.6,
                  textWrap: 'pretty',
                }}
              >
                {note}
              </div>
            )}
          </>
        )}
        <footer
          style={{
            ...row,
            alignItems: 'flex-end',
            marginTop: 28,
            paddingBottom: 12,
            borderBottom: '2px solid ' + green,
          }}
        >
          <div style={{ fontSize: 13, lineHeight: 1.6 }}>
            {ownerPhone && (
              <div>
                <span style={label}>{t('Owner', 'মালিক')} · </span>
                <bdi>{toBnNum(ownerPhone)}</bdi>
              </div>
            )}
            {caretaker && (
              <div>
                <span style={label}>{t('Caretaker', 'কেয়ারটেকার')} · </span>
                <bdi>{caretaker}</bdi>
              </div>
            )}
          </div>
          <div style={{ textAlign: 'center', minWidth: 155, maxWidth: 240 }}>
            {signatureUrl ? (
              <Image
                src={signatureUrl}
                alt={t('Owner signature', 'মালিকের স্বাক্ষর')}
                width={145}
                height={48}
                unoptimized
                loading="eager"
                style={{ objectFit: 'contain', height: 48, margin: '0 auto 4px' }}
              />
            ) : (
              <div style={{ height: 30 }} />
            )}
            <div
              style={{
                borderTop: rule,
                paddingTop: 5,
                fontWeight: 600,
                lineHeight: 1.35,
              }}
            >
              {ownerName}
            </div>
            <div style={label}>{t('Property owner', 'বাড়ির মালিক')}</div>
          </div>
        </footer>
      </div>
    );
  },
);
