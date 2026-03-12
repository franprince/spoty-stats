import { Database } from 'bun:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DB_PATH = process.env.DB_PATH || 'data/spoty.db';
const INPUT_FILE = 'temp_data/complete_enriched_lifetime_history.json';

const ARTIST_MAPPING: Record<string, string> = {
  'UEDA MARIE': '植田真梨恵',
};

async function main() {
  if (!existsSync(INPUT_FILE)) {
    console.error(`Input file not found: ${INPUT_FILE}`);
    process.exit(1);
  }

  const data = JSON.parse(readFileSync(INPUT_FILE, 'utf-8'));
  console.log(`Loading ${data.length} records...`);

  const db = new Database(DB_PATH);
  
  console.log(`Clearing play_history table...`);
  db.run('DELETE FROM play_history');

  const insert = db.prepare(`
    INSERT INTO play_history (
      played_at, track_id, track_name, artist_names, album_image, popularity, duration_ms
    ) VALUES ($played_at, $track_id, $track_name, $artist_names, $album_image, $popularity, $duration_ms)
  `);

  db.transaction(() => {
    for (const record of data) {
      const artist = ARTIST_MAPPING[record.artist_names] || record.artist_names;
      try {
        insert.run({
          $played_at: record.played_at,
          $track_id: record.track_id,
          $track_name: record.track_name,
          $artist_names: artist,
          $album_image: record.album_image || null,
          $popularity: record.popularity || null,
          $duration_ms: record.duration_ms || null
        });
      } catch (e) {}
    }
  })();

  console.log(`Success! Database updated.`);
  db.close();
}

main().catch(console.error);
