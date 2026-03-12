import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = '/home/fran/spoty-stats/temp_data';
const INPUT_FILE = join(DATA_DIR, 'enriched_lifetime_history.json');
const COMPLETE_FILE = join(DATA_DIR, 'complete_enriched_lifetime_history.json');
const INCOMPLETE_FILE = join(DATA_DIR, 'incomplete_enriched_lifetime_history.json');

const isSpotifyId = (id: string) => {
  if (!id || id.length !== 22) return false;
  const isHex = /^[0-9a-f]{22}$/.test(id);
  return !isHex && /^[a-zA-Z0-9]{22}$/.test(id);
};

function split() {
  console.log('Reading enriched history...');
  const data = JSON.parse(readFileSync(INPUT_FILE, 'utf-8'));
  
  const complete = [];
  const incomplete = [];

  for (const entry of data) {
    if (isSpotifyId(entry.track_id)) {
      complete.push(entry);
    } else {
      incomplete.push(entry);
    }
  }

  console.log(`Writing ${complete.length} complete entries...`);
  writeFileSync(COMPLETE_FILE, JSON.stringify(complete, null, 2));

  console.log(`Writing ${incomplete.length} incomplete entries...`);
  writeFileSync(INCOMPLETE_FILE, JSON.stringify(incomplete, null, 2));

  console.log('\nSplit complete!');
  console.log(`Total: ${data.length}`);
  console.log(`Complete: ${complete.length}`);
  console.log(`Incomplete: ${incomplete.length}`);
}

split();
