import { Suspense, type ReactNode } from 'react';
import { AnalyticsSkeleton, type SkeletonLayout } from './QueryFeedback';
import { ErrorBoundary, type ErrorBoundaryProps } from './ui';

export interface SectionShellProps extends Pick<
  ErrorBoundaryProps,
  'name' | 'subject' | 'hint' | 'resetKey' | 'active'
> {
  loadingLabel?: string;
  loadingLayout?: SkeletonLayout;
  children: ReactNode;
}

export function SectionShell({
  name,
  subject,
  hint,
  resetKey,
  active,
  loadingLabel,
  loadingLayout,
  children,
}: SectionShellProps) {
  return (
    <ErrorBoundary
      tier="section"
      name={name}
      subject={subject}
      hint={hint}
      resetKey={resetKey}
      active={active}
    >
      <Suspense
        fallback={
          <AnalyticsSkeleton label={loadingLabel} layout={loadingLayout} />
        }
      >
        {children}
      </Suspense>
    </ErrorBoundary>
  );
}
