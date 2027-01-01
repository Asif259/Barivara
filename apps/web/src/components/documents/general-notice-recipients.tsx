import { useState } from 'react';
import { RiCheckLine, RiWhatsappLine } from '@remixicon/react';
import { Button } from '@/components/ui/button';
import { Button as BoardButton } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { cx } from '@/utils/cx';
import { useTranslation } from '@/lib/translations';
import { openWhatsAppUrl } from '@/lib/whatsapp-receipt';

export interface NoticeRecipient {
  phone: string;
  flatNumber: string;
}

interface GeneralNoticeRecipientsProps {
  recipients: NoticeRecipient[];
  removedPhones: string[];
  onSelectionChange: (excludedPhones: string[]) => void;
  message: string | null;
  onDownloadImage: () => void;
  imageBusy: boolean;
  status: 'pending' | 'error' | 'success';
  en: boolean;
}

function getWhatsAppWebChatUrl(phone: string, message: string | null) {
  const params = new URLSearchParams({ phone });
  if (message) params.set('text', message);
  return `https://web.whatsapp.com/send?${params}`;
}

function WhatsAppWebChats({ recipients, message, en }: {
  recipients: NoticeRecipient[];
  message: string | null;
  en: boolean;
}) {
  const t = useTranslation(en ? 'en' : 'bn');
  const [openedPhones, setOpenedPhones] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const remaining = recipients.filter(({ phone }) => !openedPhones.includes(phone));

  const openChats = (chats: NoticeRecipient[]) => {
    const newlyOpened: string[] = [];
    for (const { phone } of chats) {
      // Keep tab creation inside the click event so it has user activation.
      if (!openWhatsAppUrl(getWhatsAppWebChatUrl(phone, message)).opened) break;
      newlyOpened.push(phone);
    }
    setOpenedPhones([...openedPhones, ...newlyOpened]);
    setBlocked(newlyOpened.length < chats.length);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <BoardButton
          type="button"
          variant="secondary"
          leadingIcon={RiWhatsappLine}
          className="border-transparent bg-[#25D366] text-[#111B21] hover:border-transparent hover:bg-[#20BA59] hover:text-[#111B21] [&>svg]:text-white"
          disabled={!remaining.length}
          onClick={() => openChats(remaining)}
        >
          {t.openAllWhatsAppWebChats}
        </BoardButton>
        <BoardButton
          type="button"
          variant="secondary"
          disabled={!remaining.length}
          onClick={() => openChats(remaining.slice(0, 1))}
        >
          {t.openNextWhatsAppWebChat}
        </BoardButton>
      </div>
      <p role="status" className="text-caption-1-regular text-text-secondary">
        {blocked && remaining.length > 0
          ? t.whatsAppWebChatsBlocked
          : t.whatsAppWebChatsOpened(recipients.length - remaining.length, recipients.length)}
      </p>
    </div>
  );
}

export function GeneralNoticeRecipients({
  recipients, removedPhones, onSelectionChange, message, onDownloadImage, imageBusy, status, en,
}: GeneralNoticeRecipientsProps) {
  const selected = recipients.filter(({ phone }) => !removedPhones.includes(phone));
  return (
    <section className="space-y-2" aria-label={en ? 'WhatsApp recipients' : 'হোয়াটসঅ্যাপ প্রাপক'}>
      <h3 className="text-caption-1-semibold text-text-primary">
        {en ? 'WhatsApp recipients' : 'হোয়াটসঅ্যাপ প্রাপক'}
      </h3>
      {status === 'pending' && <p role="status">{en ? 'Loading recipients…' : 'প্রাপকদের তালিকা লোড হচ্ছে…'}</p>}
      {status === 'error' && <p role="alert">{en ? 'Could not load recipients.' : 'প্রাপকদের তালিকা লোড করা যায়নি।'}</p>}
      {status === 'success' && selected.length === 0 && (
        <p className="text-caption-1-regular text-text-secondary">
          {recipients.length
            ? (en ? 'No recipients selected.' : 'কোনো প্রাপক নির্বাচন করা হয়নি।')
            : (en ? 'No saved numbers for current tenants at this property.' : 'এই ভবনের বর্তমান ভাড়াটিয়াদের কোনো নম্বর সংরক্ষিত নেই।')}
        </p>
      )}
      {status === 'success' && recipients.length > 0 && (
        <>
          <Checkbox
            isSelected={selected.length === recipients.length}
            isIndeterminate={selected.length > 0 && selected.length < recipients.length}
            onChange={(checked) => onSelectionChange(checked ? [] : recipients.map(({ phone }) => phone))}
          >
            {en ? 'Select all recipients' : 'সব প্রাপক নির্বাচন করুন'}
          </Checkbox>
          <ul className="flex flex-wrap gap-2">
            {recipients.map(({ phone, flatNumber }) => {
              const isSelected = !removedPhones.includes(phone);
              return (
                <li key={phone}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectionChange(isSelected
                      ? [...removedPhones, phone]
                      : removedPhones.filter((removed) => removed !== phone))}
                    className={cx(
                      'flex min-h-12 items-center gap-2 rounded-lg border px-3 py-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      isSelected
                        ? 'border-accent-600 bg-accent-50/40'
                        : 'border-border-button-default hover:border-accent-400',
                    )}
                  >
                    <span className="flex flex-col">
                      <span className="text-caption-1-semibold text-text-primary">
                        {en ? `Flat ${flatNumber}` : `ফ্ল্যাট ${flatNumber}`}
                      </span>
                      <span dir="ltr" className="text-caption-2-regular text-text-secondary">+{phone}</span>
                    </span>
                    <RiCheckLine aria-hidden className={cx('size-4 text-accent-600', !isSelected && 'invisible')} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {status === 'success' && selected.length > 0 && (
        <>
          {message === null && (
            <div className="space-y-2">
              <Button type="button" variant="outline" disabled={imageBusy} onClick={onDownloadImage}>
                {en ? 'Download notice image' : 'নোটিশের ছবি ডাউনলোড করুন'}
              </Button>
              <p className="text-caption-1-regular text-text-secondary">
                {en
                  ? 'Download the PNG, open the selected chats, then attach and send the image in each chat.'
                  : 'PNG ডাউনলোড করে নির্বাচিত চ্যাটগুলো খুলুন। প্রতিটি চ্যাটে ছবিটি সংযুক্ত করে পাঠান।'}
              </p>
            </div>
          )}
          <WhatsAppWebChats key={message ?? 'image'} recipients={selected} message={message} en={en} />
        </>
      )}
    </section>
  );
}
