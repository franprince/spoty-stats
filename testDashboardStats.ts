import { db, initDb } from './src/server/db.ts';
import { calculateAndCacheDashboardStats } from './src/server/dashboardStats.ts';

async function main() {
    initDb();
    // Check track_aliases was populated
    const aliases = db.query(`SELECT * FROM track_aliases LIMIT 10`).all();
    console.log("TRACK ALIASES (sample):", aliases);
    const tiredAlias = db.query(`SELECT * FROM track_aliases WHERE source_id IN ('1gDYbm8SWvnbKjKJG7B967','2qPCarXNB9j0kzE2CK6MCX')`).all();
    console.log("TIRED ALIASES:", tiredAlias);
    
    const stats = calculateAndCacheDashboardStats('-03:00', true);
    console.log("FORGOTTEN:", stats?.forgotten_favorites);
}
main();
