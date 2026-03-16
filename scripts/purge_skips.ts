import { Database } from 'bun:sqlite';

const db = new Database('data/spoty.db');

console.log('🔍 Identifying skipped tracks (overlaps > 10s or < 50% playback)...');

const plays = db.query(`SELECT played_at, duration_ms, track_name FROM play_history ORDER BY played_at ASC`).all() as any[];

const toDelete: string[] = [];
let lastPlayedAtUTC = -1;

plays.forEach((p) => {
    const currentEndUTC = new Date(p.played_at).getTime();
    const currentStartUTC = currentEndUTC - (p.duration_ms || 180000);

    if (lastPlayedAtUTC !== -1) {
        const overlapMs = lastPlayedAtUTC - currentStartUTC;
        const listenTimeMs = currentEndUTC - lastPlayedAtUTC;
        const listenPercent = listenTimeMs / (p.duration_ms || 180000);

        if (overlapMs > 10000 || (listenTimeMs > 0 && listenPercent < 0.5)) {
            toDelete.push(p.played_at);
        }
    }
    lastPlayedAtUTC = currentEndUTC;
});

if (toDelete.length === 0) {
    console.log('✅ No skipped tracks found.');
    process.exit(0);
}

console.log(`⚠️ Found ${toDelete.length} skipped tracks.`);
console.log('Sample of tracks to be DELETED:');
toDelete.slice(0, 5).forEach(at => {
    const p = plays.find(r => r.played_at === at);
    console.log(`- ${p.track_name} (${at})`);
});

// Using a transaction for safety
console.log('\n🚀 Purging tracks...');
const deleteStmt = db.prepare(`DELETE FROM play_history WHERE played_at = ?`);
const transaction = db.transaction((dates) => {
    for (const d of dates) deleteStmt.run(d);
    return dates.length;
});

const deletedCount = transaction(toDelete);
console.log(`\n✨ Successfully deleted ${deletedCount} tracks from play_history.`);
