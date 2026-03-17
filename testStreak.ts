import { db, initDb } from './src/server/db.ts';
import { calculateAndCacheDashboardStats } from './src/server/dashboardStats.ts';

initDb();
calculateAndCacheDashboardStats('-03:00', true);
const data = db.query(`SELECT data FROM global_stats_cache WHERE key = 'dashboard_stats'`).get() as any;
console.log("Cached streaks:", JSON.parse(data.data).streaks);
