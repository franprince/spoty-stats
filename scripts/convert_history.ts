import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const DATA_DIR = join(import.meta.dir, "..", "temp_data");
const OUTPUT_FILE = join(DATA_DIR, "importable_history.json");

interface RawMusicEntry {
    endTime: string;
    artistName: string;
    trackName: string;
    msPlayed: number;
}

interface RawPodcastEntry {
    endTime: string;
    podcastName: string;
    episodeName: string;
    msPlayed: number;
}

interface ImportableEntry {
    played_at: string;
    track_id: string;
    track_name: string;
    artist_names: string;
    album_image: string | null;
    popularity: number;
    duration_ms: number;
}

async function convert() {
    const files = await readdir(DATA_DIR);
    console.log("Files found in temp_data:", files);
    const musicFiles = files.filter(f => f.toLowerCase().startsWith("streaminghistory_music_"));
    const podcastFiles = files.filter(f => f.toLowerCase().startsWith("streaminghistory_podcast_"));

    const allEntries: ImportableEntry[] = [];
    const timeCounters: Record<string, number> = {};

    console.log(`Processing ${musicFiles.length} music files and ${podcastFiles.length} podcast files...`);

    // Process Music
    for (const file of musicFiles) {
        const content = await readFile(join(DATA_DIR, file), "utf-8");
        const entries: RawMusicEntry[] = JSON.parse(content);

        for (const entry of entries) {
            const entryDate = entry.endTime; // "YYYY-MM-DD HH:mm"
            const second = (timeCounters[entryDate] || 0);
            timeCounters[entryDate] = second + 1;

            const isoDate = entryDate.replace(" ", "T") + ":" + second.toString().padStart(2, '0') + "Z";
            const pseudoId = new Bun.CryptoHasher("sha256")
                .update(entry.artistName + entry.trackName)
                .digest("hex")
                .substring(0, 22);

            allEntries.push({
                played_at: isoDate,
                track_id: pseudoId,
                track_name: entry.trackName,
                artist_names: entry.artistName,
                album_image: null,
                popularity: 0,
                duration_ms: entry.msPlayed
            });
        }
    }

    // Process Podcasts
    for (const file of podcastFiles) {
        const content = await readFile(join(DATA_DIR, file), "utf-8");
        const entries: RawPodcastEntry[] = JSON.parse(content);

        for (const entry of entries) {
            const entryDate = entry.endTime;
            const second = (timeCounters[entryDate] || 0);
            timeCounters[entryDate] = second + 1;

            const isoDate = entryDate.replace(" ", "T") + ":" + second.toString().padStart(2, '0') + "Z";
            const pseudoId = new Bun.CryptoHasher("sha256")
                .update(entry.podcastName + entry.episodeName)
                .digest("hex")
                .substring(0, 22);

            allEntries.push({
                played_at: isoDate,
                track_id: pseudoId,
                track_name: entry.episodeName,
                artist_names: entry.podcastName,
                album_image: null,
                popularity: 0,
                duration_ms: entry.msPlayed
            });
        }
    }

    // Sort by date just in case
    allEntries.sort((a, b) => a.played_at.localeCompare(b.played_at));

    await writeFile(OUTPUT_FILE, JSON.stringify({ play_history: allEntries }, null, 2));
    console.log(`Successfully converted ${allEntries.length} entries to ${OUTPUT_FILE}`);
}

convert().catch(console.error);
