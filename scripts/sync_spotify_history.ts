#!/usr/bin/env bun
import { openDatabase } from '../src/server/database';
import { createSpotify } from '../src/server/spotify';

const dbPath = process.env.SPOTY_STATS_DB_PATH || process.env.DB_PATH;
const db = openDatabase(dbPath);
const clientId =
  process.env.SPOTY_STATS_CLIENT_ID ||
  process.env.SPOTIFY_CLIENT_ID ||
  process.env.VITE_SPOTIFY_CLIENT_ID;

if (!clientId) {
  console.error(
    'Set SPOTIFY_CLIENT_ID (or SPOTY_STATS_CLIENT_ID / VITE_SPOTIFY_CLIENT_ID) before running Spotify sync.',
  );
  db.close();
  process.exit(1);
}

const publicUrl = (process.env.PUBLIC_URL || 'http://127.0.0.1:3005').replace(
  /\/$/,
  '',
);

const spotify = createSpotify(db, {
  clientId,
  redirectUri: `${publicUrl}/api/spotify/callback`,
});

try {
  const result = await spotify.sync();
  console.log(JSON.stringify(result));
} catch (error) {
  if (error instanceof Error) {
    console.error(`Recent Spotify sync failed: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error('Recent Spotify sync failed.');
    process.exitCode = 1;
  }
} finally {
  db.close();
}
