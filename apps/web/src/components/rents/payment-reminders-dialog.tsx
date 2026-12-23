'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api';
import { ApiResponse, MonthlyRent } from '@/lib/types';
import { useAuthUser } from '@/stores/auth-store';
import { useLanguageStore } from '@/stores/language-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Draft = { bn: string; en: string };
type Preference = Draft & {
  approvedRecipients: string[];
  enabled: boolean;
  offsets: number[];
  hour: number;
  channel: 'IN_APP' | 'EMAIL';
  language: 'bn' | 'en';
};
type Schedule = Preference & {
  recipients: { name: string; email: string; key: string }[];
  schedulerAvailable: boolean;
  emailAvailable: boolean;
  aiAvailable: boolean;
};
type History = {
  id: string;
  scheduledAt: string;
  status: string;
  channel: string;
  message: string;
  deliveryError: string | null;
  tenant: { name: string };
};

function ReminderForm({
  schedule,
  rents,
  history,
}: {
  schedule: Schedule;
  rents: MonthlyRent[];
  history: History[];
}) {
  const { language } = useLanguageStore();
  const en = language === 'en';
  const tr = (english: string, bangla: string) => (en ? english : bangla);
  const user = useAuthUser();
  const client = useQueryClient();
  const [preferences, setPreferences] = useState<Preference>({
    approvedRecipients: schedule.approvedRecipients,
    enabled: schedule.enabled,
    offsets: schedule.offsets,
    hour: schedule.hour,
    channel: schedule.channel,
    language: schedule.language,
    bn: schedule.bn,
    en: schedule.en,
  });
  const [offsets, setOffsets] = useState(schedule.offsets.join(', '));
  const [tone, setTone] = useState<'friendly' | 'formal'>('friendly');
  const [source, setSource] = useState<'ai' | 'template' | null>(null);
  const [rentId, setRentId] = useState('');
  const [preview, setPreview] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const update = (change: Partial<Preference>) => {
    setPreferences((current) => ({ ...current, ...change }));
    setPreview(null);
  };

  async function generate() {
    setBusy(true);
    try {
      const response = await apiClient.post<
        ApiResponse<Draft & { source: 'ai' | 'template' }>
      >('/reminders/automation/drafts', { tone });
      const draft = response.data.data;
      update({ bn: draft.bn, en: draft.en });
      setSource(draft.source);
    } catch {
      toast.error(tr('Unable to generate drafts', 'খসড়া তৈরি করা যায়নি'));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const values = offsets.split(',').map((value) => value.trim());
    const days = values.map(Number);
    if (
      values.some((value) => !/^-?\d+$/.test(value)) ||
      days.length > 7 ||
      new Set(days).size !== days.length ||
      days.some((day) => day < -30 || day > 30)
    ) {
      toast.error(
        tr(
          'Enter 1–7 unique day offsets between -30 and 30.',
          '−৩০ থেকে ৩০ এর মধ্যে ১–৭টি পৃথক দিন লিখুন।',
        ),
      );
      return;
    }
    setBusy(true);
    try {
      await apiClient.patch('/reminders/automation', {
        ...preferences,
        offsets: days,
      });
      await client.invalidateQueries({
        queryKey: ['reminder-schedule', user?.id],
      });
      toast.success(
        tr('Reminder preferences saved', 'রিমাইন্ডার সেটিংস সংরক্ষিত হয়েছে'),
      );
    } catch {
      toast.error(tr('Unable to save preferences', 'সেটিংস সংরক্ষণ করা যায়নি'));
    } finally {
      setBusy(false);
    }
  }

  async function loadPreview() {
    setBusy(true);
    try {
      const result = await apiClient.post<ApiResponse<Draft>>(
        '/reminders/automation/preview',
        {
          monthlyRentId: rentId,
          bn: preferences.bn,
          en: preferences.en,
        },
      );
      setPreview(result.data.data);
    } catch {
      toast.error(
        tr('Unable to preview this invoice', 'বিলের প্রিভিউ তৈরি করা যায়নি'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function copy(message: string) {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(tr('Copied', 'কপি হয়েছে'));
    } catch {
      toast.error(tr('Unable to copy', 'কপি করা যায়নি'));
    }
  }

  const labelClass =
    'flex flex-col gap-1.5 text-sm font-medium text-text-primary';
  const fieldClass =
    'min-h-24 w-full rounded-xl border border-border-button-default bg-background-primary-default p-3 text-sm text-text-primary';
  const eligible = rents.filter(
    (rent) =>
      ['PENDING', 'PARTIAL', 'OVERDUE'].includes(rent.status) &&
      Number(rent.remainingAmount) > 0,
  );
  const validDrafts = !!preferences.bn.trim() && !!preferences.en.trim();
  const statuses: Record<string, string> = {
    SENT: tr('Sent / available', 'পাঠানো / প্রস্তুত'),
    FAILED: tr('Failed / unconfirmed', 'ব্যর্থ / অনিশ্চিত'),
    PENDING: tr('Pending', 'অপেক্ষমাণ'),
    CANCELLED: tr('Cancelled', 'বাতিল'),
  };
  const errors: Record<string, string> = {
    NO_EMAIL: tr(
      'Missing or invalid tenant email',
      'ভাড়াটিয়ার ইমেইল নেই বা ভুল',
    ),
    EMAIL_UNAVAILABLE: tr('Email service unavailable', 'ইমেইল সেবা অনুপলব্ধ'),
    DELIVERY_UNCONFIRMED: tr(
      'Email acceptance could not be confirmed',
      'ইমেইল গ্রহণ নিশ্চিত করা যায়নি',
    ),
    ELIGIBILITY_CHANGED: tr(
      'Invoice or recipient eligibility changed',
      'বিল বা প্রাপকের যোগ্যতা পরিবর্তিত হয়েছে',
    ),
    RENT_CANCELLED: tr('Rent invoice cancelled', 'ভাড়ার বিল বাতিল হয়েছে'),
  };

  return (
    <div className="flex flex-col gap-5">
      {!schedule.schedulerAvailable && (
        <p
          role="status"
          className="rounded-xl bg-background-secondary-default p-3 text-sm text-text-secondary"
        >
          {tr(
            'The server scheduler is disabled. You can still save preferences and create drafts.',
            'সার্ভারের সময়সূচি বন্ধ আছে। আপনি সেটিংস ও খসড়া তৈরি করতে পারবেন।',
          )}
        </p>
      )}
      <Checkbox
        isSelected={preferences.enabled}
        isDisabled={busy}
        onChange={(enabled) => update({ enabled })}
      >
        {tr('Enable automatic reminders', 'স্বয়ংক্রিয় রিমাইন্ডার চালু করুন')}
      </Checkbox>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          {tr('Days relative to due date', 'পরিশোধের তারিখের তুলনায় দিন')}
          <Input
            value={offsets}
            onChange={(e) => setOffsets(e.target.value)}
            disabled={busy}
          />
        </label>
        <Select
          label={tr('Send hour (Dhaka)', 'পাঠানোর সময় (ঢাকা)')}
          selectedKey={String(preferences.hour)}
          isDisabled={busy}
          onSelectionChange={(key) => update({ hour: Number(key) })}
        >
          {Array.from({ length: 24 }, (_, hour) => (
            <SelectItem key={hour} id={String(hour)}>
              {String(hour).padStart(2, '0')}:00
            </SelectItem>
          ))}
        </Select>
        <Select
          label={tr('Delivery', 'পাঠানোর মাধ্যম')}
          selectedKey={preferences.channel}
          isDisabled={busy}
          onSelectionChange={(key) =>
            update({ channel: key === 'EMAIL' ? 'EMAIL' : 'IN_APP' })
          }
        >
          <SelectItem id="IN_APP">
            {tr('In-app reminder history', 'অ্যাপে রিমাইন্ডার তালিকা')}
          </SelectItem>
          <SelectItem id="EMAIL">
            {tr('Tenant email', 'ভাড়াটিয়ার ইমেইল')}
          </SelectItem>
        </Select>
        <Select
          label={tr('Delivery language', 'বার্তার ভাষা')}
          selectedKey={preferences.language}
          isDisabled={busy}
          onSelectionChange={(key) =>
            update({ language: key === 'en' ? 'en' : 'bn' })
          }
        >
          <SelectItem id="bn">বাংলা</SelectItem>
          <SelectItem id="en">English</SelectItem>
        </Select>
      </div>
      <p className="text-sm text-text-secondary">
        {tr(
          'Example: -3, 0, 3 sends three days before, on, and three days after the due date. Missed days are not backfilled.',
          'উদাহরণ: -3, 0, 3 অর্থ নির্ধারিত তারিখের তিন দিন আগে, নির্ধারিত দিনে ও তিন দিন পরে। বাদ পড়া দিনের বার্তা পরে পাঠানো হয় না।',
        )}
      </p>
      {preferences.channel === 'EMAIL' && (
        <p className="rounded-xl bg-background-secondary-default p-3 text-sm text-text-secondary">
          {schedule.emailAvailable
            ? tr(
                'When enabled, emails will be sent automatically to the saved email addresses of approved tenants with outstanding rent.',
                'চালু করলে বকেয়া থাকা অনুমোদিত ভাড়াটিয়াদের সংরক্ষিত ইমেইলে স্বয়ংক্রিয়ভাবে বার্তা যাবে।',
              )
            : tr(
                'Email service is unavailable. Choose in-app delivery.',
                'ইমেইল সেবা অনুপলব্ধ। অ্যাপের মাধ্যমে পাঠানো নির্বাচন করুন।',
              )}
        </p>
      )}
      {preferences.channel === 'EMAIL' && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            {tr('Approved email recipients', 'অনুমোদিত ইমেইল প্রাপক')}
          </h3>
          {schedule.recipients.length === 0 && (
            <p className="text-sm text-text-secondary">
              {tr(
                'No active tenants with valid email addresses.',
                'সক্রিয় ভাড়াটিয়ার বৈধ ইমেইল নেই।',
              )}
            </p>
          )}
          <div className="flex max-h-40 flex-col gap-2 overflow-y-auto">
            {schedule.recipients.map((recipient) => (
              <Checkbox
                key={recipient.key}
                isDisabled={busy}
                isSelected={preferences.approvedRecipients.includes(
                  recipient.key,
                )}
                onChange={(selected) =>
                  update({
                    approvedRecipients: selected
                      ? [...preferences.approvedRecipients, recipient.key]
                      : preferences.approvedRecipients.filter(
                          (key) => key !== recipient.key,
                        ),
                  })
                }
              >
                {recipient.name} · {recipient.email}
              </Checkbox>
            ))}
          </div>
        </section>
      )}
      <section className="flex flex-col gap-3 border-t border-border-button-default pt-4">
        <h3 className="text-base font-semibold">
          {tr('Bilingual reminder drafts', 'দ্বিভাষিক রিমাইন্ডার খসড়া')}
        </h3>
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <Select
            label={tr('Tone', 'বার্তার ধরন')}
            selectedKey={tone}
            isDisabled={busy}
            onSelectionChange={(key) =>
              setTone(key === 'formal' ? 'formal' : 'friendly')
            }
          >
            <SelectItem id="friendly">{tr('Friendly', 'আন্তরিক')}</SelectItem>
            <SelectItem id="formal">{tr('Formal', 'আনুষ্ঠানিক')}</SelectItem>
          </Select>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void generate()}
          >
            {tr('Generate drafts', 'খসড়া তৈরি করুন')}
          </Button>
        </div>
        {source && (
          <p role="status" className="text-sm text-text-secondary">
            {source === 'ai'
              ? tr(
                  'AI-generated. Review the wording before saving.',
                  'এআই দিয়ে তৈরি। সংরক্ষণের আগে যাচাই করুন।',
                )
              : tr(
                  'Standard template used because AI is unavailable.',
                  'এআই অনুপলব্ধ থাকায় সাধারণ টেমপ্লেট ব্যবহৃত হয়েছে।',
                )}
          </p>
        )}
        {!schedule.aiAvailable && !source && (
          <p className="text-sm text-text-secondary">
            {tr(
              'AI is not configured. Standard drafts are available.',
              'এআই কনফিগার করা নেই। সাধারণ খসড়া পাওয়া যাবে।',
            )}
          </p>
        )}
        <label className={labelClass}>
          বাংলা
          <textarea
            className={fieldClass}
            maxLength={500}
            value={preferences.bn}
            onChange={(e) => update({ bn: e.target.value })}
            disabled={busy}
          />
        </label>
        <label className={labelClass}>
          English
          <textarea
            className={fieldClass}
            maxLength={500}
            value={preferences.en}
            onChange={(e) => update({ en: e.target.value })}
            disabled={busy}
          />
        </label>
        <p className="text-sm text-text-secondary">
          {tr(
            'Invoice details and current balance are inserted automatically.',
            'বিলের তথ্য এবং বর্তমান বকেয়া স্বয়ংক্রিয়ভাবে যুক্ত হবে।',
          )}
        </p>
        <Select
          label={tr(
            'Preview unpaid invoice in the selected period',
            'নির্বাচিত মাসের বকেয়া বিলের প্রিভিউ',
          )}
          selectedKey={rentId || null}
          isDisabled={busy || eligible.length === 0}
          onSelectionChange={(key) => {
            setRentId(String(key));
            setPreview(null);
          }}
        >
          {eligible.map((rent) => (
            <SelectItem key={rent.id} id={rent.id}>
              {rent.agreement?.tenant?.name ?? rent.id} ·{' '}
              {rent.agreement?.unit?.unitNumber}
            </SelectItem>
          ))}
        </Select>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => void loadPreview()}
            disabled={busy || !rentId || !validDrafts}
          >
            {tr('Preview both languages', 'দুই ভাষায় প্রিভিউ')}
          </Button>
          <Button
            onClick={() => void save()}
            disabled={
              busy ||
              !validDrafts ||
              (preferences.enabled &&
                preferences.channel === 'EMAIL' &&
                (!schedule.emailAvailable ||
                  !preferences.approvedRecipients.length))
            }
          >
            {tr('Save preferences', 'সেটিংস সংরক্ষণ')}
          </Button>
        </div>
        {preview &&
          (['bn', 'en'] as const).map((key) => (
            <div
              key={key}
              className="rounded-xl border border-border-button-default p-3"
            >
              <p className="whitespace-pre-wrap text-sm text-text-primary">
                {preview[key]}
              </p>
              <Button
                variant="outline"
                className="mt-3"
                onClick={() => void copy(preview[key])}
              >
                {tr('Copy draft', 'খসড়া কপি')}
              </Button>
            </div>
          ))}
      </section>
      <section className="flex flex-col gap-3 border-t border-border-button-default pt-4">
        <h3 className="text-base font-semibold">
          {tr('Recent automated reminders', 'সাম্প্রতিক স্বয়ংক্রিয় রিমাইন্ডার')}
        </h3>
        {history.length === 0 && (
          <p className="text-sm text-text-secondary">
            {tr(
              'No automated reminders yet.',
              'এখনও কোনো স্বয়ংক্রিয় রিমাইন্ডার নেই।',
            )}
          </p>
        )}
        {history.map((item) => (
          <details
            key={item.id}
            className="rounded-xl border border-border-button-default p-3"
          >
            <summary className="cursor-pointer text-sm font-medium">
              {item.tenant.name} · {statuses[item.status] ?? item.status} ·{' '}
              {item.channel === 'EMAIL'
                ? tr('Email', 'ইমেইল')
                : tr('In-app', 'অ্যাপ')}
            </summary>
            <p className="mt-2 text-xs text-text-secondary">
              {new Date(item.scheduledAt).toLocaleString(
                en ? 'en-GB' : 'bn-BD',
                { timeZone: 'Asia/Dhaka' },
              )}
            </p>
            {item.deliveryError && (
              <p className="mt-2 text-sm text-text-error-primary">
                {errors[item.deliveryError] ?? item.deliveryError}
              </p>
            )}
            <p className="mt-2 whitespace-pre-wrap text-sm">{item.message}</p>
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => void copy(item.message)}
            >
              {tr('Copy message', 'বার্তা কপি')}
            </Button>
          </details>
        ))}
      </section>
    </div>
  );
}

export function PaymentRemindersDialog({
  open,
  onOpenChange,
  rents,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rents: MonthlyRent[];
}) {
  const { language } = useLanguageStore();
  const en = language === 'en';
  const user = useAuthUser();
  const schedule = useQuery({
    queryKey: ['reminder-schedule', user?.id],
    enabled: open && !!user,
    queryFn: async () =>
      (await apiClient.get<ApiResponse<Schedule>>('/reminders/automation')).data
        .data,
  });
  const history = useQuery({
    queryKey: ['reminder-history', user?.id],
    enabled: open && !!user,
    queryFn: async () =>
      (
        await apiClient.get<ApiResponse<History[]>>(
          '/reminders/automation/history',
        )
      ).data.data,
    refetchInterval: open ? 30000 : false,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {en ? 'Payment reminders' : 'ভাড়া পরিশোধের রিমাইন্ডার'}
          </DialogTitle>
          <DialogDescription>
            {en
              ? 'Schedule reminders, review bilingual drafts and check delivery history.'
              : 'রিমাইন্ডারের সময় নির্ধারণ, দ্বিভাষিক খসড়া ও পাঠানোর ইতিহাস দেখুন।'}
          </DialogDescription>
        </DialogHeader>
        {(schedule.isLoading || history.isLoading) && (
          <p>{en ? 'Loading…' : 'লোড হচ্ছে…'}</p>
        )}
        {(schedule.isError || history.isError) && (
          <Button
            variant="outline"
            onClick={() => {
              void schedule.refetch();
              void history.refetch();
            }}
          >
            {en ? 'Unable to load. Try again' : 'লোড করা যায়নি। আবার চেষ্টা করুন'}
          </Button>
        )}
        {open && schedule.data && history.data && (
          <ReminderForm
            key={user?.id}
            schedule={schedule.data}
            rents={rents}
            history={history.data}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
