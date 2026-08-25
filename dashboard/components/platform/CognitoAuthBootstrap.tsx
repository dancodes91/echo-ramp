'use client';

import { Passwordless } from 'amazon-cognito-passwordless-auth';
import { PasswordlessContextProvider } from 'amazon-cognito-passwordless-auth/react';
import { Amplify } from 'aws-amplify';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { fetchAuthConfig, type CognitoAuthConfig } from '@/lib/authApi';

interface CognitoBootstrapValue {
  config: CognitoAuthConfig | null;
  ready: boolean;
  error: string | null;
}

const CognitoBootstrapContext = createContext<CognitoBootstrapValue>({
  config: null,
  ready: false,
  error: null,
});

export function useCognitoBootstrap() {
  return useContext(CognitoBootstrapContext);
}

let passwordlessConfigured = false;

function configurePasswordless(config: CognitoAuthConfig, replaceUrl: (url: string) => void) {
  if (!config.configured || !config.client_id || !config.user_pool_id) {
    return;
  }

  Amplify.configure(
    {
      Auth: {
        Cognito: {
          userPoolId: config.user_pool_id,
          userPoolClientId: config.client_id,
        },
      },
    },
    { ssr: true },
  );

  if (passwordlessConfigured) {
    return;
  }

  Passwordless.configure({
    clientId: config.client_id,
    cognitoIdpEndpoint: `https://cognito-idp.${config.region}.amazonaws.com`,
    history: {
      pushState: (_data, _unused, url) => {
        if (url) {
          replaceUrl(url.toString());
        }
      },
    },
    location: {
      hostname: typeof window !== 'undefined' ? window.location.hostname : 'localhost',
      href: typeof window !== 'undefined' ? window.location.href : '',
    },
  });
  passwordlessConfigured = true;
}

/**
 * Loads Cognito public config. When configured, wraps children in PasswordlessContextProvider.
 * When not configured, children render immediately (local stub auth).
 */
export function CognitoAuthBootstrap({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [config, setConfig] = useState<CognitoAuthConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await fetchAuthConfig();
        if (cancelled) {
          return;
        }
        if (next.configured) {
          configurePasswordless(next, (url) => router.replace(url));
        }
        setConfig(next);
        setReady(true);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load auth config');
          setConfig({
            client_id: null,
            user_pool_id: null,
            region: 'eu-west-1',
            configured: false,
          });
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const value = useMemo(
    () => ({
      config,
      ready,
      error,
    }),
    [config, ready, error],
  );

  if (!ready || !config) {
    return <CognitoBootstrapContext.Provider value={value}>{null}</CognitoBootstrapContext.Provider>;
  }

  if (config.configured) {
    return (
      <CognitoBootstrapContext.Provider value={value}>
        <PasswordlessContextProvider enableLocalUserCache>{children}</PasswordlessContextProvider>
      </CognitoBootstrapContext.Provider>
    );
  }

  return <CognitoBootstrapContext.Provider value={value}>{children}</CognitoBootstrapContext.Provider>;
}
