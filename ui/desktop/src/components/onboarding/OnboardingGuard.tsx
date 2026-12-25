import { useEffect, useRef, useState } from 'react';
import { acpListProviderDetails } from '../../acp/providers';
import { CodeBuddyMark } from '../CodeBuddyMark';
import { Button } from '../ui/button';
import { defineMessages, useIntl } from '../../i18n';
import ProviderSelector from './ProviderSelector';
import SuspenseLoader from '../../suspense-loader';

const i18n = defineMessages({
  checkProviderErrorTitle: {
    id: 'onboardingGuard.checkProviderErrorTitle',
    defaultMessage: 'Unable to connect to CodeBuddy server',
  },
  checkProviderErrorDescription: {
    id: 'onboardingGuard.checkProviderErrorDescription',
    defaultMessage: 'The server may be starting up or temporarily unavailable.',
  },
  retry: {
    id: 'onboardingGuard.retry',
    defaultMessage: 'Retry',
  },
  configureModel: {
    id: 'onboardingGuard.configureModel',
    defaultMessage: 'Open model settings',
  },
  slowStart: {
    id: 'onboardingGuard.slowStart',
    defaultMessage: 'Startup is taking longer than usual',
  },
});

interface OnboardingGuardProps {
  children: React.ReactNode;
  onConfigure: () => void;
  onConnected?: () => void;
  requireModel?: boolean;
  readStartup?: () => Promise<boolean | null>;
}

export default function OnboardingGuard({
  children,
  onConfigure,
  onConnected,
  requireModel = true,
  readStartup,
}: OnboardingGuardProps) {
  const intl = useIntl();
  const initialProfile = useRef(readStartup);
  const pending = useRef<Promise<boolean> | null>(null);
  const [checkState, setCheckState] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const admitted = checkState === 'ready';

  useEffect(() => {
    // This is first-use onboarding, not a settings invalidation gate. Once the
    // chat is mounted, connection errors belong to its model/send controls.
    if (!requireModel || admitted) {
      initialProfile.current = undefined;
      pending.current = null;
      return;
    }
    let cancelled = false;
    setCheckState('loading');
    // A saved connection is not a fresh install, even when disabled, offline,
    // or awaiting credential repair. Only the runtime decides whether it can run.
    if (!pending.current) {
      const readProfile = initialProfile.current;
      initialProfile.current = undefined;
      const check = async () => {
        const saved = readProfile ? await readProfile() : null;
        if (typeof saved === 'boolean') return saved;
        const providers = await acpListProviderDetails();
        return providers.some(provider => provider.provider_type === 'Custom' || provider.is_configured);
      };
      const request = check().finally(() => {
        if (pending.current === request) pending.current = null;
      });
      pending.current = request;
    }
    pending.current.then(
      (configured) => {
        if (!cancelled) setCheckState(configured ? 'ready' : 'empty');
      },
      (error) => {
        console.error('Failed to read model connections:', error);
        if (!cancelled) setCheckState('error');
      }
    );
    return () => {
      cancelled = true;
    };
  }, [requireModel, attempt, admitted]);

  // Settings must remain reachable even if the connection inventory cannot load.
  const checking = requireModel && checkState === 'loading';
  if (!requireModel || admitted) {
    return <>{children}</>;
  }

  if (checking) {
    return (
      <SuspenseLoader action={
        <>
          <span>{intl.formatMessage(i18n.slowStart)}</span>
          <button type="button" onClick={onConfigure}>
            {intl.formatMessage(i18n.configureModel)} <span aria-hidden="true">›</span>
          </button>
        </>
      } />
    );
  }

  if (checkState === 'empty') {
    return (
      <ProviderSelector
        onSkip={() => setCheckState('ready')}
        onConfigured={() => {
          setCheckState('ready');
          onConnected?.();
        }}
      />
    );
  }

  return (
    <div className="h-full w-full bg-background-default flex flex-col items-center justify-center">
      <div className="text-center max-w-md">
        <div className="mb-4">
          <CodeBuddyMark className="size-8 mx-auto" />
        </div>
        <h1 className="text-xl font-light mb-3">
          {intl.formatMessage(i18n.checkProviderErrorTitle)}
        </h1>
        <p className="text-text-muted mb-6">
          {intl.formatMessage(i18n.checkProviderErrorDescription)}
        </p>
        <div className="flex justify-center gap-3">
          <Button onClick={onConfigure}>{intl.formatMessage(i18n.configureModel)}</Button>
          <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            {intl.formatMessage(i18n.retry)}
          </Button>
        </div>
      </div>
    </div>
  );
}
