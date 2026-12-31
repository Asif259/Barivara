import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { signOut } from '@/lib/api';
import { useTranslation } from '@/lib/translations';
import { useLanguageStore } from '@/stores/language-store';

let signingOut = false;

export function useSignOut() {
  const router = useRouter();
  const t = useTranslation(useLanguageStore((state) => state.language));

  return async (everywhere = false) => {
    if (signingOut || (everywhere && !window.confirm(t.confirmLogoutEverywhere))) return;
    signingOut = true;
    try {
      await signOut(everywhere);
      router.replace('/login');
    } catch {
      toast.error(t.logoutFailed);
    } finally {
      signingOut = false;
    }
  };
}
