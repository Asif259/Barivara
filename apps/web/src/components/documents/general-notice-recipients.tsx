import { useState } from 'react';
import { RiCloseLine, RiWhatsappLine } from '@remixicon/react';
import { Button } from '@/components/ui/button';
import { Button as BoardButton } from '@/components/base/buttons/button';
import { useTranslation } from '@/lib/translations';
import { getWhatsAppShareUrl, openWhatsAppUrl } from '@/lib/whatsapp-receipt';

export interface NoticeRecipient {
  phone: string;
  flatNumber: string;
}

interface GeneralNoticeRecipientsProps {
  recipients: NoticeRecipient[];
  removedPhones: string[];
  onRemove: (phone: string) => void;
  onRestore: () => void;
  message: string;
  status: 'pending' | 'error' | 'success';
  en: boolean;
}

function getWhatsAppWebChatUrl(phone: string, message: string) {
  const params = new URLSearchParams({ phone, text: message });
  return `https://web.whatsapp.com/send?${params}`;
}

function WhatsAppWebChats({ recipients, message, en }: {
  recipients: NoticeRecipient[];
  message: string;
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
  recipients, removedPhones, onRemove, onRestore, message, status, en,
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
      {selected.length > 0 && (
        <>
          <p className="text-caption-1-regular text-text-secondary">
            {en ? 'Select a flat to open its WhatsApp chat.' : 'হোয়াটসঅ্যাপ চ্যাট খুলতে ফ্ল্যাট নির্বাচন করুন।'}
          </p>
          <ul className="flex flex-wrap gap-2">
            {selected.map(({ phone, flatNumber }) => {
              const label = en ? `Flat ${flatNumber}` : `ফ্ল্যাট ${flatNumber}`;
              return (
                <li key={phone} className="flex items-center rounded-lg border border-border-button-default">
                  <a
                    className="flex flex-col rounded-l-lg px-3 py-2 hover:underline"
                    href={message ? getWhatsAppWebChatUrl(phone, message) : getWhatsAppShareUrl(phone, '')}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="text-caption-1-semibold text-text-primary">{label}</span>
                    <span dir="ltr" className="text-caption-2-regular text-text-secondary">+{phone}</span>
                  </a>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onRemove(phone)}
                    aria-label={en ? `Remove ${label}` : `${label} সরান`}
                  >
                    <RiCloseLine className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
          {status === 'success' && message && (
            <WhatsAppWebChats key={message} recipients={selected} message={message} en={en} />
          )}
        </>
      )}
      {recipients.some(({ phone }) => removedPhones.includes(phone)) && (
        <Button type="button" variant="outline" onClick={onRestore}>
          {en ? 'Restore removed recipients' : 'সরানো প্রাপকদের ফেরান'}
        </Button>
      )}
    </section>
  );
}
