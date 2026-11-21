import { useId, useState } from 'react';
import { Button, Dialog } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Dialog';
export const order = 690;

function Example() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open the dialog</Button>
      {open && (
        <Dialog labelledBy={id} onClose={() => setOpen(false)}>
          <h2 id={id} className="ui-title">
            Second Summer
          </h2>
          <p>Escape, the close button or the backdrop key closes it.</p>
        </Dialog>
      )}
    </>
  );
}

export function Section() {
  return (
    <Tile title="Modal">
      <Example />
    </Tile>
  );
}
