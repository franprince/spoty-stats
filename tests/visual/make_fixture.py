#!/usr/bin/env python3
"""Writes an invented Spotify extended-history export for visual checks.

Usage: python3 tests/visual/make_fixture.py <output folder>

It writes Streaming_History_Audio_<year>_<n>.json files. No real listening
data is involved: every artist, album and track name is made up, and the same
seed always produces the same files (12,943 listens from 2022-11-01 to
2026-11-19, with long and Japanese names, podcasts, an audiobook, skips and a
three-week recording gap). Import them into a scratch database with
`DB_PATH=<scratch>/listening.db bun src/server/index.ts --import <folder>`.
See specs/2026-11-20-unified-theme-navigation/verification.md.
"""
import hashlib
import json
import random
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
rng = random.Random(20261120)

ARTISTS = [
    "Paper Lanterns", "Vera Molina", "The Low Tide Orchestra", "Kitsune Parade",
    "青葉市子トリオ", "Nordlys", "Sábado de Lluvia", "Glasshouse",
    "Moth & Marrow", "Los Hermanos del Río Grande y su Conjunto Tropical",
    "DJ Halcyon", "Wren Calloway", "坂道の夜", "Static Bloom", "Ola Fría",
    "Margaux Delacroix-Beaumont", "Tin Cathedral", "Sunday Arcade",
    "The Extraordinarily Long-Winded Chamber Ensemble of Buenos Aires",
    "Pale Harbor", "Luz Negra", "Quiet Machines", "Fenómeno", "Hollow Pine",
]
ALBUM_WORDS = [
    "Afterimage", "Salt", "Low Season", "Night Bus", "Paper Moon", "Ceniza",
    "Northern Rooms", "Static", "Hours", "Mapa", "Glass", "Tidal", "Ember",
    "A Very Long Album Title That Keeps Going Past Any Reasonable Width",
    "夜明け", "Souvenir", "Halflight", "Vuelta",
]
TRACK_WORDS = [
    "Intro", "Lanterns", "Slow Water", "Harbor Lights", "Otra Vez", "Kilometer",
    "Soft Machine", "Paper Cut", "Midnight Bus", "Lluvia", "Signal", "Hollow",
    "Second Summer", "Ruido Blanco", "Tin Roof", "Arcade", "Marrow", "Glass Door",
    "海辺の朝", "Northern Line", "Static Bloom", "Ember Days", "Last Train Home",
    "A Song With a Remarkably Long Name (Live at the Old Theatre, 2019 Remaster)",
]
PLATFORMS = ["android", "ios", "osx", "windows", "web_player", "cast", "android_tv"]
PLATFORM_WEIGHTS = [44, 8, 22, 6, 12, 5, 3]
COUNTRIES = ["AR", "AR", "AR", "AR", "UY", "ES", "BR"]


def uri(kind: str, key: str) -> str:
    alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
    digest = hashlib.sha256(key.encode()).digest()
    return f"spotify:{kind}:" + "".join(alphabet[b % 62] for b in digest[:22])


catalog = {}
for artist in ARTISTS:
    albums = []
    for a in range(2):
        album = f"{rng.choice(ALBUM_WORDS)} {'II' if a else ''}".strip()
        tracks = []
        for t in range(9):
            title = rng.choice(TRACK_WORDS)
            if any(title == existing[0] for existing in tracks):
                title = f"{title} (Part {t + 1})"
            tracks.append((title, rng.randint(140, 320) * 1000))
        albums.append((album, tracks))
    catalog[artist] = albums

SHOWS = [
    ("La Hora del Sintetizador", ["Episodio 12: Cintas", "Episodio 13: Vinilo", "Episodio 14: Radio"]),
    ("Long Reads Aloud", ["The Lighthouse Keeper", "A History of Small Rooms"]),
]
BOOK = ("The Cartographer's Winter", ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"])

start = date(2022, 11, 1)
end = date(2026, 11, 19)
gap = (date(2024, 2, 4), date(2024, 2, 27))  # a recording gap
rows = []
favourite = ("Paper Lanterns", 0, 1)  # one song reaches the 250-listen milestones

day = start
index = 0
while day <= end:
    index += 1
    if gap[0] <= day <= gap[1]:
        day += timedelta(days=1)
        continue
    era = (day.year - 2022) * 12 + day.month  # leaders drift by era
    order = ARTISTS[era % len(ARTISTS):] + ARTISTS[: era % len(ARTISTS)]
    weights = [1 / (rank + 1.4) for rank in range(len(order))]
    sessions = rng.choices([0, 1, 2, 3], weights=[6, 46, 34, 14])[0]
    for _ in range(sessions):
        hour = rng.choices([7, 8, 9, 13, 17, 18, 19, 20, 21, 22, 23, 1], weights=[5, 9, 6, 6, 8, 10, 12, 14, 12, 9, 6, 3])[0]
        clock = datetime(day.year, day.month, day.day, hour, rng.randint(0, 59), rng.randint(0, 59), tzinfo=timezone.utc)
        platform = rng.choices(PLATFORMS, weights=PLATFORM_WEIGHTS)[0]
        country = rng.choice(COUNTRIES)
        shuffle = rng.random() < 0.35
        kind = rng.random()
        if kind < 0.05:
            show, episodes = rng.choice(SHOWS)
            episode = rng.choice(episodes)
            played = rng.randint(600, 3200) * 1000
            clock += timedelta(milliseconds=played)
            rows.append({
                "ts": clock.strftime("%Y-%m-%dT%H:%M:%SZ"), "platform": platform, "ms_played": played,
                "conn_country": country, "ip_addr": "", "master_metadata_track_name": None,
                "master_metadata_album_artist_name": None, "master_metadata_album_album_name": None,
                "spotify_track_uri": None, "episode_name": episode, "episode_show_name": show,
                "spotify_episode_uri": uri("episode", show + episode), "audiobook_title": None,
                "audiobook_uri": None, "audiobook_chapter_uri": None, "audiobook_chapter_title": None,
                "reason_start": "clickrow", "reason_end": "endplay", "shuffle": False, "skipped": False,
                "offline": False, "offline_timestamp": None, "incognito_mode": False,
            })
            continue
        if kind < 0.065:
            chapter = rng.choice(BOOK[1])
            played = rng.randint(900, 2400) * 1000
            clock += timedelta(milliseconds=played)
            rows.append({
                "ts": clock.strftime("%Y-%m-%dT%H:%M:%SZ"), "platform": platform, "ms_played": played,
                "conn_country": country, "ip_addr": "", "master_metadata_track_name": None,
                "master_metadata_album_artist_name": None, "master_metadata_album_album_name": None,
                "spotify_track_uri": None, "episode_name": None, "episode_show_name": None,
                "spotify_episode_uri": None, "audiobook_title": BOOK[0], "audiobook_uri": uri("show", BOOK[0]),
                "audiobook_chapter_uri": uri("chapter", BOOK[0] + chapter), "audiobook_chapter_title": chapter,
                "reason_start": "clickrow", "reason_end": "endplay", "shuffle": False, "skipped": False,
                "offline": False, "offline_timestamp": None, "incognito_mode": False,
            })
            continue
        album_run = rng.random() < 0.3
        artist = rng.choices(order, weights=weights)[0]
        album_index = rng.randint(0, 1)
        length = rng.randint(3, 9)
        for position in range(length):
            if album_run:
                track_index = position % 9
            else:
                artist = rng.choices(order, weights=weights)[0]
                album_index = rng.randint(0, 1)
                track_index = rng.randint(0, 8)
            if rng.random() < 0.07:
                artist, album_index, track_index = favourite
            album, tracks = catalog[artist][album_index]
            title, length_ms = tracks[track_index]
            skipped = rng.random() < 0.09
            played = rng.randint(2, 28) * 1000 if skipped else length_ms - rng.choice([0, 0, 0, 1500, 9000])
            clock += timedelta(milliseconds=played + rng.randint(0, 4000))
            rows.append({
                "ts": clock.strftime("%Y-%m-%dT%H:%M:%SZ"), "platform": platform, "ms_played": played,
                "conn_country": country, "ip_addr": "",
                "master_metadata_track_name": title, "master_metadata_album_artist_name": artist,
                "master_metadata_album_album_name": album,
                "spotify_track_uri": uri("track", artist + album + title),
                "episode_name": None, "episode_show_name": None, "spotify_episode_uri": None,
                "audiobook_title": None, "audiobook_uri": None, "audiobook_chapter_uri": None,
                "audiobook_chapter_title": None,
                "reason_start": "clickrow" if position == 0 else ("fwdbtn" if skipped else "trackdone"),
                "reason_end": "fwdbtn" if skipped else "trackdone",
                "shuffle": shuffle, "skipped": skipped, "offline": False,
                "offline_timestamp": None, "incognito_mode": False,
            })
    day += timedelta(days=1)

rows.sort(key=lambda row: row["ts"])
by_year = {}
for row in rows:
    by_year.setdefault(row["ts"][:4], []).append(row)
for n, (year, items) in enumerate(sorted(by_year.items())):
    path = out / f"Streaming_History_Audio_{year}_{n}.json"
    path.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
    print(path.name, len(items))
print("total", len(rows))
