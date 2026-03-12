import { Database } from 'bun:sqlite';
import { join } from 'node:path';

const DB_PATH = process.env.DB_PATH || 'data/spoty.db';
const db = new Database(DB_PATH);

const userData: any = {
  "country": "AR",
  "display_name": "Fran",
  "email": "franciscojprince@gmail.com",
  "explicit_content": {
    "filter_enabled": false,
    "filter_locked": false
  },
  "external_urls": {
    "spotify": "https://open.spotify.com/user/franprince_"
  },
  "followers": {
    "href": null,
    "total": 12
  },
  "href": "https://api.spotify.com/v1/users/franprince_",
  "id": "franprince_",
  "images": [],
  "product": "premium",
  "type": "user",
  "uri": "spotify:user:franprince_"
};

console.log(`[SEED] Seeding user data for ${userData.display_name} into ${DB_PATH}...`);

// Ensure table exists
db.run(`
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        display_name TEXT,
        email TEXT,
        image TEXT,
        product TEXT,
        country TEXT,
        raw_json TEXT,
        updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
    )
`);

const query = db.query(`
    INSERT OR REPLACE INTO users (id, display_name, email, image, product, country, raw_json)
    VALUES ($id, $display_name, $email, $image, $product, $country, $raw_json)
`);

query.run({
    $id: userData.id,
    $display_name: userData.display_name,
    $email: userData.email,
    $image: userData.images?.[0]?.url || null,
    $product: userData.product,
    $country: userData.country,
    $raw_json: JSON.stringify(userData)
});

console.log('[SEED] User data seeded successfully.');
db.close();
