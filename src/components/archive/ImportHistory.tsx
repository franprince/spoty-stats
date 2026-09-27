import type { ArchiveData } from './types';
import { number } from '../../api';

export function ImportHistory({
  imports,
}: {
  imports?: ArchiveData['imports'];
}) {
  return (
    <section className="panel archive-wide">
      <h2>Import history</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>File</th>
              <th>Source</th>
              <th>Records</th>
              <th>Imported</th>
            </tr>
          </thead>
          <tbody>
            {imports?.map((i) => (
              <tr key={i.id}>
                <td>{i.name}</td>
                <td>{i.source}</td>
                <td>
                  {number(i.records)}
                  {i.rejected ? ` (${i.rejected} rejected)` : ''}
                </td>
                <td>{new Date(i.imported_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
