'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiResponse } from '@/lib/types';
import { apiClient } from '@/lib/api';
import { useTranslation } from '@/lib/translations';
import { formatNumber } from '@/lib/utils';
import { useAuthUser } from '@/stores/auth-store';
import { useLanguageStore } from '@/stores/language-store';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Select, SelectItem } from '@/components/base/select/select';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { BillingPreview, BillingPreviewData } from './billing-preview';

interface SchedulePreferences {
  enabled: boolean;
  day: number;
  previousMonth: boolean;
}

interface Schedule extends SchedulePreferences {
  schedulerAvailable: boolean;
  lastRunMonth: number | null;
  nextPeriod: { year: number; month: number };
}

function ScheduleForm({ schedule, onClose }: { schedule: Schedule; onClose: () => void }) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const queryClient = useQueryClient();
  const user = useAuthUser();
  const [preferences, setPreferences] = useState<SchedulePreferences>({
    enabled: schedule.enabled, day: schedule.day, previousMonth: schedule.previousMonth,
  });
  const [preview, setPreview] = useState<BillingPreviewData | null>(null);
  const [busy, setBusy] = useState(false);
  function updatePreferences(next: Partial<SchedulePreferences>) {
    setPreferences((current) => ({ ...current, ...next }));
    setPreview(null);
  }

  async function loadPreview() {
    setBusy(true);
    try {
      const response = await apiClient.post<ApiResponse<BillingPreviewData>>('/monthly-rents/billing-schedule/preview', preferences);
      setPreview(response.data.data);
    } catch {
      toast.error(t.billingPreviewError);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await apiClient.patch('/monthly-rents/billing-schedule', preferences);
      await queryClient.invalidateQueries({ queryKey: ['billing-schedule', user?.id] });
      toast.success(t.billingScheduleSaved);
      onClose();
    } catch {
      toast.error(t.billingScheduleError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {!schedule.schedulerAvailable && (
        <p role="status" className="rounded-xl border border-border-button-default bg-background-secondary-default p-3 text-body-2-regular text-text-secondary">{t.billingScheduleUnavailable}</p>
      )}
      <Checkbox isSelected={preferences.enabled} isDisabled={busy} onChange={(enabled) => updatePreferences({ enabled })}>
        {t.billingScheduleEnabled}
      </Checkbox>
      <div className="grid grid-cols-2 gap-3">
        <Select label={t.billingScheduleDay} selectedKey={String(preferences.day)} isDisabled={busy}
          onSelectionChange={(key) => updatePreferences({ day: Number(key) })} triggerClassName="w-full">
          {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
            <SelectItem key={day} id={String(day)}>{formatNumber(day, language)}</SelectItem>
          ))}
        </Select>
        <Select label={t.billingSchedulePeriod} selectedKey={preferences.previousMonth ? 'previous' : 'current'} isDisabled={busy}
          onSelectionChange={(key) => updatePreferences({ previousMonth: key === 'previous' })} triggerClassName="w-full">
          <SelectItem id="previous">{t.previousMonth}</SelectItem>
          <SelectItem id="current">{t.billingCurrentMonth}</SelectItem>
        </Select>
      </div>
      <p className="text-body-2-regular text-text-secondary">{t.billingScheduleCatchUp}</p>
      <p className="text-body-2-regular text-text-secondary">{t.billingScheduleNoBackfill}</p>
      {preview && <BillingPreview preview={preview} />}
      <DialogFooter>
        <Button variant="outline" type="button" onClick={loadPreview} disabled={busy}>{t.billingPreview}</Button>
        <Button type="button" onClick={save} disabled={busy}>{busy ? t.loading : t.save}</Button>
      </DialogFooter>
    </div>
  );
}

export function BillingScheduleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const user = useAuthUser();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['billing-schedule', user?.id],
    enabled: open && !!user,
    queryFn: async () => (await apiClient.get<ApiResponse<Schedule>>('/monthly-rents/billing-schedule')).data.data,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t.billingSchedule}</DialogTitle>
          <DialogDescription>{t.billingScheduleDescription}</DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-body-regular text-text-secondary">{t.loading}</p>}
        {isError && <div className="flex flex-col gap-2"><p role="alert" className="text-body-regular text-text-error-primary">{t.billingScheduleError}</p><Button variant="outline" onClick={() => void refetch()}>{t.billingSchedule}</Button></div>}
        {open && data && <ScheduleForm key={`${user?.id}-${data.enabled}-${data.day}-${data.previousMonth}`} schedule={data} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}
