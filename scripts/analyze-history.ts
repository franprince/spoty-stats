import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = '/home/fran/spoty-stats/temp_data';
const INPUT_FILE = join(DATA_DIR, 'complete_enriched_lifetime_history.json');

interface Play {
  played_at: string;
  track_id: string;
  track_name: string;
  artist_names: string;
  album_image: string | null;
  popularity: number | null;
  duration_ms: number | null;
}

const ARTIST_MAPPING: Record<string, string> = {
  'UEDA MARIE': '植田真梨恵',
};

function analyze() {
  console.log('Reading complete enriched history...');
  const data: Play[] = JSON.parse(readFileSync(INPUT_FILE, 'utf-8'));
  console.log(`Analyzing ${data.length} plays...\n`);

  const artistStats: Record<string, { count: number; timeMs: number }> = {};
  const trackStats: Record<string, { count: number; timeMs: number; artist: string; name: string; id: string }> = {};

  for (const play of data) {
    const rawArtist = play.artist_names;
    const artist = ARTIST_MAPPING[rawArtist] || rawArtist;
    const track = play.track_name;
    const trackKey = `${artist}|${track}`;
    const duration = play.duration_ms || 0;

    // Artist Stats
    if (!artistStats[artist]) {
      artistStats[artist] = { count: 0, timeMs: 0 };
    }
    artistStats[artist].count++;
    artistStats[artist].timeMs += duration;

    // Track Stats
    if (!trackStats[trackKey]) {
      trackStats[trackKey] = { count: 0, timeMs: 0, artist, name: track, id: play.track_id };
    }
    trackStats[trackKey].count++;
    trackStats[trackKey].timeMs += duration;
  }

  const topArtists = Object.entries(artistStats)
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  const topTracks = Object.entries(trackStats)
    .map(([key, stats]) => ({ ...stats }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);

  console.log('--- TOP 20 ARTISTS ---');
  topArtists.forEach((a, i) => {
    const hours = (a.timeMs / (1000 * 60 * 60)).toFixed(1);
    console.log(`${i + 1}. ${a.name.padEnd(30)} | ${a.count.toString().padStart(5)} plays | ${hours.padStart(6)} hours`);
  });

  console.log('\n--- TOP 20 TRACKS ---');
  topTracks.forEach((t, i) => {
    const hours = (t.timeMs / (1000 * 60 * 60)).toFixed(1);
    const displayName = `${t.artist} - ${t.name}`;
    console.log(`${i + 1}. ${displayName.padEnd(50)} | ${t.count.toString().padStart(5)} plays`);
  });

  // Save to artifact file for the user
  const report = {
    generated_at: new Date().toISOString(),
    total_plays: data.length,
    top_artists: topArtists,
    top_tracks: topTracks
  };
  
  writeFileSync(join(DATA_DIR, 'history_stats.json'), JSON.stringify(report, null, 2));
}

analyze();
