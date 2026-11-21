import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cx } from './classes';
import { Kicker } from './Kicker';

type PanelProps = ComponentPropsWithoutRef<'section'> & {
  as?: 'section' | 'article' | 'div';
  /** More breathing room, for a panel that is the whole section. */
  roomy?: boolean;
};

/** A raised, rounded surface that holds one subject. */
export function Panel({
  as = 'section',
  roomy,
  className,
  ...rest
}: PanelProps) {
  const Tag = as as 'section';
  return (
    <Tag className={cx('ui-panel', roomy && 'is-roomy', className)} {...rest} />
  );
}

/** A panel's kicker, title, optional line and action. */
export function PanelHeading({
  kicker,
  title,
  line,
  action,
  id,
  level = 2,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  action?: ReactNode;
  id?: string;
  level?: 2 | 3;
}) {
  const Title = level === 2 ? 'h2' : 'h3';
  return (
    <header className="ui-panel-heading">
      <div>
        {kicker && <Kicker as="span">{kicker}</Kicker>}
        <Title id={id} className="ui-title">
          {title}
        </Title>
        {line && <p className="ui-panel-line">{line}</p>}
      </div>
      {action}
    </header>
  );
}

type CardProps = ComponentPropsWithoutRef<'div'> & {
  as?: 'div' | 'article' | 'li';
};

/** A tile on a panel. */
export function Card({ as = 'div', className, ...rest }: CardProps) {
  const Tag = as as 'div';
  return <Tag className={cx('ui-card', className)} {...rest} />;
}
