import type { ArchiveData } from './types';
import { number } from '../../api';

export function CatalogSummary({
  catalog,
}: {
  catalog?: ArchiveData['catalog'];
}) {
  return (
    <section className="ui-panel archive-wide">
      <h2>Saved artist and album data</h2>
      <p>
        Catalog information is independent of your listening records. Saved
        artwork URLs load from Spotify when you are online; unavailable images
        have a placeholder. Background completion runs only when you enable it.
      </p>
      {catalog?.entities.length ? (
        <ul className="ui-results">
          {catalog.entities.map((item) => (
            <li key={item.kind}>
              {number(item.count)} {item.kind} records · {number(item.images)}{' '}
              saved artwork URLs
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No catalog cache imported yet. The server owner can recover a previous
          Music Stats cache using the command documented in the README.
        </p>
      )}
      <p className="ui-muted">
        Original legacy cache dates are unknown; new lookups record field
        sources. Catalog data is included in archive backups; artwork image
        files are not embedded.
      </p>
    </section>
  );
}
