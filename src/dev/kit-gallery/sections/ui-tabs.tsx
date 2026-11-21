import { useState } from 'react';
import { Tabs } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Section tabs';
export const order = 610;

const FEW = [
  { id: 'on-this-day', label: 'On this day' },
  { id: 'milestones', label: 'Milestones' },
];
const MANY = [
  'Compare eras',
  'Habits',
  'Life chapters',
  'Rediscovery',
  'Discovery journeys',
  'Listening context',
  'Sessions',
  'Stories',
].map((label) => ({ id: label, label }));

function Row({ items, start }: { items: typeof FEW; start: string }) {
  const [current, setCurrent] = useState(start);
  return (
    <Tabs
      label="Example sections"
      items={items}
      current={current}
      onSelect={setCurrent}
    />
  );
}

export function Section() {
  return (
    <>
      <Tile title="Two tabs">
        <Row items={FEW} start="on-this-day" />
      </Tile>
      <Tile title="Eight tabs, last one current">
        <Row items={MANY} start="Stories" />
      </Tile>
    </>
  );
}
