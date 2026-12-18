import { Button, Table } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Table';
export const order = 660;

const ROWS = [
  ['Second Summer', 'Paper Lanterns', '903'],
  ['海辺の朝', '坂道の夜', '412'],
  ['A Song With a Remarkably Long Name (Live)', 'Vera Molina', '377'],
];

export function Section() {
  return (
    <Tile title="Ranking">
      <Table label="Example ranking">
        <thead>
          <tr>
            <th scope="col">Song</th>
            <th scope="col">Artist</th>
            <th scope="col" className="is-number">
              Listens
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([song, artist, listens]) => (
            <tr key={song}>
              <td>
                <Button variant="link">{song}</Button>
              </td>
              <td>{artist}</td>
              <td className="is-number">{listens}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Tile>
  );
}
