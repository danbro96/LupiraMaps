import { createAuthStore } from '@danbro96/lupira-expo-oidc/authStore';
import { detach, logDebug } from '@danbro96/lupira-expo-diagnostics/log';
import { setSentryUser } from '@danbro96/lupira-expo-diagnostics/sentryUser';
import { API_URL_STORAGE_KEY, DEFAULT_API_URL, DEFAULT_AUTH_MODE } from '../config';
import { oidc } from '../data/auth/oidc';
import { queryClient } from '../sync/queryClient';
import { useLocationTracking } from './location-tracking-store';

export const useAuth = createAuthStore({
  keyPrefix: 'lupira.maps',
  storageKeys: { apiUrl: API_URL_STORAGE_KEY },
  defaultApiUrl: DEFAULT_API_URL,
  defaultAuthMode: DEFAULT_AUTH_MODE,
  oidc,
  log: logDebug,
  onAccountChange: async () => {
    queryClient.clear();
    await useLocationTracking.getState().resetForNewAccount();
  },
});

useAuth.subscribe((s, prev) => { if (s.user?.sub !== prev.user?.sub) detach(setSentryUser(s.user?.sub ?? null), 'auth'); });
