import {
  Checkbox,
  Field,
  Input,
  Select,
  Textarea,
} from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Field';
export const order = 640;

export function Section() {
  return (
    <>
      <Tile title="Text, select and help">
        <Field label="Archive password" help="Only this device remembers it.">
          <Input type="password" autoComplete="off" />
        </Field>
        <Field label="Year">
          <Select defaultValue="2026">
            <option>2026</option>
            <option>2025</option>
          </Select>
        </Field>
      </Tile>
      <Tile title="Error, long text and tick box">
        <Field label="From" error="Choose a valid start and end date.">
          <Input type="date" />
        </Field>
        <Field label="Note for this era">
          <Textarea rows={2} />
        </Field>
        <Checkbox label="New observations since the last export" />
      </Tile>
    </>
  );
}
