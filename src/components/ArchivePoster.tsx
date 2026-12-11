import type { ReactNode } from 'react';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';

export function ArchivePoster({
  appearance,
  children,
}: {
  appearance: Parameters<typeof ThemeToggle>[0];
  children: ReactNode;
}) {
  return (
    <main className="login login-archive">
      <header className="login-bar">
        <Brand />
        <ThemeToggle {...appearance} />
      </header>
      <section className="login-poster">
        <div className="login-content">{children}</div>
        <div className="login-record" aria-hidden />
      </section>
    </main>
  );
}
