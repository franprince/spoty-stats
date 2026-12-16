import type { ReactNode } from 'react';
import orbitRecord from '../../assets/orbit-record.webp';
import { useReadOnly } from '../../read-only';
import { Button } from './Button';
import { cx } from './classes';

export interface EmptyArchiveStateProps {
  /** `hero` for Home onboarding; `compact` for secondary tabs. */
  variant?: 'hero' | 'compact';
  title?: ReactNode;
  description?: ReactNode;
  onImport?: () => void;
  onConnectSpotify?: () => void;
  className?: string;
}

/**
 * Shared onboarding state rendered when the archive has zero recorded events.
 * Import and connection actions stay hidden on read-only public views.
 */
export function EmptyArchiveState({
  variant = 'compact',
  title,
  description,
  onImport,
  onConnectSpotify,
  className,
}: EmptyArchiveStateProps) {
  const readOnly = !!useReadOnly();
  const showActions = !readOnly && (!!onImport || !!onConnectSpotify);

  if (variant === 'hero') {
    return (
      <section
        className={cx('ui-empty-archive', 'is-hero', className)}
        aria-label="Get started with Music Stats"
      >
        <div className="ui-empty-archive-copy">
          <span className="ui-empty-archive-eyebrow">Get started</span>
          <h2 className="ui-empty-archive-title">
            {title ?? 'Bring in your listening history'}
          </h2>
          <p className="ui-empty-archive-lead">
            {description ??
              'Your archive is empty. Import your Spotify export to unlock your monthly timeline, top lists, and moments.'}
          </p>
          <ol className="ui-empty-archive-steps">
            <li className="ui-empty-archive-step">
              <span className="ui-empty-archive-num" aria-hidden="true">
                1
              </span>
              <span>
                Request your Extended Streaming History or account data from
                Spotify Privacy Settings.
              </span>
            </li>
            <li className="ui-empty-archive-step">
              <span className="ui-empty-archive-num" aria-hidden="true">
                2
              </span>
              <span>
                Unzip the download and locate{' '}
                <code className="ui-empty-archive-code">
                  Streaming_History_Audio…
                </code>{' '}
                or{' '}
                <code className="ui-empty-archive-code">
                  StreamingHistory_music…
                </code>{' '}
                JSON files, or a Music Stats backup.
              </span>
            </li>
            <li className="ui-empty-archive-step">
              <span className="ui-empty-archive-num" aria-hidden="true">
                3
              </span>
              <span>
                Upload your JSON files in Import &amp; backup. Reimporting files
                later is safe.
              </span>
            </li>
          </ol>
          {showActions && (
            <div className="ui-empty-archive-actions">
              {onImport && (
                <Button
                  variant="primary"
                  size="large"
                  className="ui-empty-archive-primary"
                  onClick={onImport}
                >
                  Import listening history
                </Button>
              )}
              {onConnectSpotify && (
                <Button
                  variant="link"
                  className="ui-empty-archive-secondary"
                  onClick={onConnectSpotify}
                >
                  Connect Spotify
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="ui-empty-archive-art" aria-hidden="true">
          <img
            className="ui-empty-archive-disc"
            src={orbitRecord}
            alt=""
            width={288}
            height={288}
          />
        </div>
      </section>
    );
  }

  return (
    <section
      className={cx('ui-empty-archive', 'is-compact', className)}
      aria-label={typeof title === 'string' ? title : 'Empty archive'}
    >
      <h2 className="ui-empty-archive-compact-title">
        {title ?? 'Your archive is empty'}
      </h2>
      {description && (
        <p className="ui-empty-archive-compact-lead">{description}</p>
      )}
      {!readOnly && onImport && (
        <div className="ui-empty-archive-actions">
          <Button
            variant="primary"
            className="ui-empty-archive-primary"
            onClick={onImport}
          >
            Import listening history
          </Button>
        </div>
      )}
    </section>
  );
}
