'use client';

import React, { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api';
import { useAuthUser } from '@/stores/auth-store';
import { useLanguageStore } from '@/stores/language-store';
import { useTranslation } from '@/lib/translations';
import { Property, ApiResponse } from '@/lib/types';
import { getDefaultRentPeriod } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BillingPreview, BillingPreviewData } from './billing-preview';
import { Label } from '@/components/ui/label';
import { RiReceiptLine, RiLoader4Line, RiSparklingLine } from '@remixicon/react';

const monthsBn = [
  { value: 1, label: 'জানুয়ারি (January)' },
  { value: 2, label: 'ফেব্রুয়ারি (February)' },
  { value: 3, label: 'মার্চ (March)' },
  { value: 4, label: 'এপ্রিল (April)' },
  { value: 5, label: 'মে (May)' },
  { value: 6, label: 'জুন (June)' },
  { value: 7, label: 'জুলাই (July)' },
  { value: 8, label: 'আগস্ট (August)' },
  { value: 9, label: 'সেপ্টেম্বর (September)' },
  { value: 10, label: 'অক্টোবর (October)' },
  { value: 11, label: 'নভেম্বর (November)' },
  { value: 12, label: 'ডিসেম্বর (December)' },
];

const generateSchema = z.object({
  year: z.number().min(2020).max(2035),
  month: z.number().min(1).max(12),
  propertyId: z.string().optional(),
  periodOnly: z.boolean(),
});

type GenerateFormValues = {
  year: number;
  month: number;
  propertyId?: string;
  periodOnly: boolean;
};

interface GenerateRentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function GenerateRentDialog({
  open,
  onOpenChange,
  onSuccess,
}: GenerateRentDialogProps) {
  const { language } = useLanguageStore();
  const t = useTranslation(language);
  const isEn = language === 'en';
  const user = useAuthUser();
  const [isLoading, setIsLoading] = useState(false);
  const [preview, setPreview] = useState<{ key: string; data: BillingPreviewData } | null>(null);

  // Fetch Properties
  const { data: properties } = useQuery({
    queryKey: ['properties-generate-dropdown', user?.id],
    queryFn: async () => {
      const res = await apiClient.get<ApiResponse<Property[]>>('/properties?limit=100');
      return res.data?.data || [];
    },
    enabled: open && !!user,
  });

  const defaultPeriod = getDefaultRentPeriod();

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<GenerateFormValues>({
    resolver: zodResolver(generateSchema),
    defaultValues: {
      year: defaultPeriod.year,
      month: defaultPeriod.month,
      propertyId: '',
      periodOnly: false,
    },
  });

  const values = useWatch({ control });
  const previewKey = (data: Partial<GenerateFormValues>) =>
    JSON.stringify([data.year, data.month, data.propertyId || '', data.periodOnly]);
  const matchingPreview = preview?.key === previewKey(values) ? preview.data : null;

  function closeDialog(nextOpen: boolean) {
    if (!nextOpen) setPreview(null);
    onOpenChange(nextOpen);
  }

  // Automatically reset to the previous calendar month when opened
  React.useEffect(() => {
    if (open) {
      const period = getDefaultRentPeriod();
      reset({
        year: period.year,
        month: period.month,
        propertyId: '',
        periodOnly: false,
      });
    }
  }, [open, reset]);

  const onSubmit = async (data: GenerateFormValues) => {
    setIsLoading(true);
    try {
      const payload: Record<string, unknown> = {
        year: Number(data.year),
        month: Number(data.month),
        periodOnly: !!data.periodOnly,
      };
      if (data.propertyId) {
        payload.propertyId = data.propertyId;
      }

      if (!matchingPreview) {
        try {
          const response = await apiClient.post<ApiResponse<BillingPreviewData>>('/monthly-rents/preview', payload);
          setPreview({ key: previewKey(data), data: response.data.data });
        } catch {
          toast.error(t.billingPreviewError);
        }
        return;
      }

      const generatePromise = apiClient.post<ApiResponse<{ generatedCount: number; message?: string }>>(
        '/monthly-rents/generate',
        payload
      );

      toast.promise(generatePromise, {
        loading: isEn ? 'Generating monthly rent invoices...' : 'মাসিক ভাড়ার বিল তৈরি করা হচ্ছে...',
        success: (res) => {
          const count = res.data?.data?.generatedCount ?? 0;
          return (
            res.data?.message ||
            (isEn
              ? `Generated ${count} monthly rent invoices successfully!`
              : `মোট ${count} টি ফ্ল্যাটের মাসিক ভাড়ার বিল সফলভাবে তৈরি করা হয়েছে!`)
          );
        },
        error: (err) =>
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          (isEn ? 'Failed to generate rent notice' : 'ভাড়া তৈরি করতে সমস্যা হয়েছে।'),
      });

      await generatePromise;
      reset();
      closeDialog(false);
      if (onSuccess) onSuccess();
    } catch {
      // toast.promise displays error
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!isLoading) closeDialog(nextOpen); }}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-text-primary">
            <RiReceiptLine className="w-5 h-5 text-accent-600" />
            {t.generateMonthlyRent}
          </DialogTitle>
          <DialogDescription className="text-body-medium text-text-tertiary">
            {isEn
              ? 'Review and generate rent invoices for active rental agreements.'
              : 'সক্রিয় চুক্তির ভাড়ার বিল পর্যালোচনা করে তৈরি করুন।'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <fieldset disabled={isLoading} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="month">{isEn ? 'Month' : 'মাস'}</Label>
              <select
                id="month"
                className="flex h-10 w-full rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-medium text-text-primary shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                {...register('month', { valueAsNumber: true })}
              >
                {monthsBn.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="year">{isEn ? 'Year' : 'সাল'}</Label>
              <Input
                id="year"
                type="number"
                {...register('year', { valueAsNumber: true })}
              />
              {errors.year && <p className="text-caption-1-regular text-text-error-primary">{errors.year.message}</p>}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="propertyId">{t.propertyName} ({isEn ? 'All or specific property' : 'নির্দিষ্ট বাড়ি বা সকল বাড়ি'})</Label>
            <select
              id="propertyId"
              className="flex h-10 w-full rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-medium text-text-primary shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              {...register('propertyId')}
            >
              <option value="">{isEn ? '-- All Properties --' : '-- সকল বাড়ি --'}</option>
              {properties?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Restrict generation to the selected month. */}
          <div className="flex items-start gap-2.5 p-3 rounded-2xl border border-border-button-default bg-background-secondary-default">
            <input
              type="checkbox"
              id="periodOnly"
              className="h-4 w-4 mt-0.5 rounded-sm border-border-button-default text-accent-600 focus:ring-border-focus-ring cursor-pointer"
              {...register('periodOnly')}
            />
            <div className="space-y-0.5 leading-tight">
              <Label htmlFor="periodOnly" className="text-caption-1-medium font-semibold text-text-primary cursor-pointer">
                {t.billingSelectedMonthOnly}
              </Label>
              <p className="text-[11px] text-text-tertiary">
                {t.billingSelectedMonthOnlyDescription}
              </p>
            </div>
          </div>

          </fieldset>
          {matchingPreview && <BillingPreview preview={matchingPreview} />}
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => closeDialog(false)}
              disabled={isLoading}
            >
              {t.cancel}
            </Button>
            <Button type="submit" variant="default" disabled={isLoading || matchingPreview?.invoiceCount === 0} className="gap-2">
              {isLoading ? (
                <>
                  <RiLoader4Line className="w-4 h-4 animate-spin" />
                  {t.loading}
                </>
              ) : (
                <>
                  <RiSparklingLine className="w-4 h-4" />
                  {matchingPreview ? t.generateRent : t.billingPreview}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
