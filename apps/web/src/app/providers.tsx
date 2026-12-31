'use client';

import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { restoreSession } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 60 * 2, // 2 minutes
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  useEffect(() => useAuthStore.subscribe((state, previous) => {
    if (state.isAuthenticated !== previous.isAuthenticated || state.user?.id !== previous.user?.id) {
      queryClient.clear();
    }
  }), [queryClient]);

  useEffect(() => { void restoreSession(); }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        position="top-right"
        richColors
        closeButton
        duration={3000}
        offset="24px"
        mobileOffset="16px"
        toastOptions={{
          duration: 3000,
          classNames: {
            toast: '!font-sans !shadow-md !rounded-xl',
          },
        }}
      />
    </QueryClientProvider>
  );
}