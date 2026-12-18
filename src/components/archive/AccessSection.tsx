import { PasskeyPanel } from '../PasskeyPanel';
import { PublicPagePanel } from './PublicPagePanel';
import './archive.css';

export function AccessSection() {
  return (
    <div className="archive-layout">
      <section className="archive-group archive-wide" id="archive-security">
        <h2 className="sr-only">Access & security</h2>
        <PasskeyPanel />
        <PublicPagePanel />
      </section>
    </div>
  );
}
