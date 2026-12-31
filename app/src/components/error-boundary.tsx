/**
 * Root Error Boundary. Generic StatusScreen fallback only — never render a stack trace.
 */

import React from 'react';
import { useRouter } from 'expo-router';

import { useWaiterSession } from '@/auth/session';
import { StatusScreen } from '@/components/status-screen';
import { useI18n } from '@/i18n';

// ----------------------------------------------------------------------

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
};

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const { user } = useWaiterSession();
  const router = useRouter();

  const handleHome = () => {
    onRetry();
    queueMicrotask(() => {
      router.replace(user ? '/(app)' : '/login');
    });
  };

  return (
    <StatusScreen
      variant="error"
      title={t('app.error.title')}
      subtitle={t('app.error.message')}
      primaryLabel={t('app.error.retry')}
      onPrimary={onRetry}
      secondaryLabel={t('app.error.home')}
      onSecondary={handleHome}
    />
  );
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Swallow render errors. Do not log PII or surface the stack in the UI.
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}
