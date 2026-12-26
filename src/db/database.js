import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import argon2 from 'argon2';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

let dbInstance = null;

const COVER_BY_LANG = {
  Hindi: '/assets/covers/hindi-soul.webp',
  Indipop: '/assets/covers/hindi-soul.webp',
  Punjabi: '/assets/covers/punjabi-night.webp',
  Bhojpuri: '/assets/covers/folk-rhythm.webp',
  Haryanvi: '/assets/covers/folk-rhythm.webp',
  Tamil: '/assets/covers/folk-rhythm.webp',
  English: '/assets/covers/acoustic-english.webp',
};

const BASE_SONGS = [
  { title: 'Kesariya', artist: 'Arijit Singh', language: 'Hindi', duration_sec: 268, bpm: 94, mood: 'Romantic' },
  { title: 'Heeriye', artist: 'Jasleen Royal', language: 'Hindi', duration_sec: 194, bpm: 102, mood: 'Dreamy' },
  { title: 'Apna Bana Le', artist: 'Arijit Singh', language: 'Hindi', duration_sec: 261, bpm: 88, mood: 'Soulful' },
  { title: 'Lut Gaye', artist: 'Jubin Nautiyal', language: 'Hindi', duration_sec: 228, bpm: 96, mood: 'Heartfelt' },
  { title: 'Raatan Lambiyan', artist: 'Jubin Nautiyal', language: 'Hindi', duration_sec: 230, bpm: 100, mood: 'Acoustic' },
  { title: 'Raataan', artist: 'B Praak', language: 'Punjabi', duration_sec: 215, bpm: 92, mood: 'Deep' },
  { title: 'Lollipop Lagelu', artist: 'Pawan Singh', language: 'Bhojpuri', duration_sec: 205, bpm: 128, mood: 'Upbeat' },
  { title: '52 Gaj Ka Daman', artist: 'Renuka Panwar', language: 'Haryanvi', duration_sec: 189, bpm: 124, mood: 'Festive' },
  { title: 'Perfect', artist: 'Ed Sheeran', language: 'English', duration_sec: 263, bpm: 95, mood: 'Acoustic' },
  { title: 'Chaleya', artist: 'Arijit Singh', language: 'Hindi', duration_sec: 200, bpm: 108, mood: 'Groove' },
  { title: 'Softly', artist: 'Karan Aujla', language: 'Punjabi', duration_sec: 155, bpm: 112, mood: 'Smooth' },
  { title: '295', artist: 'Sidhu Moose Wala', language: 'Punjabi', duration_sec: 270, bpm: 98, mood: 'Anthem' },
  { title: 'Raja Ji Ke Dilwa', artist: 'Pawan Singh', language: 'Bhojpuri', duration_sec: 210, bpm: 122, mood: 'Folk' },
  { title: 'Gypsy', artist: 'GD Kaur', language: 'Haryanvi', duration_sec: 198, bpm: 118, mood: 'Roadtrip' },
  { title: 'Night Changes', artist: 'One Direction', language: 'English', duration_sec: 226, bpm: 120, mood: 'Nostalgic' },
];

// Songs integrated by name from https://pagalworld.is/
const PAGALWORLD_SONGS = [
  // Recent MP3 Songs & Bollywood (Hindi)
  ['Golmaal 5 Title Track', 'Golmaal 5', 'Hindi', 'Dance'],
  ['Tere Bina Piya', 'KING', 'Hindi', 'Romantic'],
  ['Vailiyaan de Sardaar', 'Indipop', 'Indipop', 'Trending'],
  ['Dilruba Dilnasheen', 'Dilfek', 'Indipop', 'Melodic'],
  ['Daddy Cool – KING Version', 'KING', 'Hindi', 'Party'],
  ['Sindoor Se', 'PagalWorld Selection', 'Hindi', 'Soulful'],
  ['Mere Sapno Ki Rani – Remix', 'DJ Remix', 'Hindi', 'Remix'],
  ['Tu Keh De Toh', 'PagalWorld Selection', 'Hindi', 'Romantic'],
  ['Gunmaaster G9', 'PagalWorld Selection', 'Hindi', 'Action'],
  ['Shree Hanuman Chalisa', 'Devotional', 'Hindi', 'Bhakti'],
  ['Saawan Aaya Hai', 'PagalWorld Selection', 'Hindi', 'Monsoon'],
  ['Tu Mil Jaaye', 'KING', 'Hindi', 'Romantic'],
  ['Ghar Lagda', 'PagalWorld Selection', 'Hindi', 'Warm'],
  ['Yeh Bawla Hai', 'PagalWorld Selection', 'Hindi', 'Upbeat'],
  ['Dard-e-Dil Dard-e-Jigar', 'PagalWorld Selection', 'Hindi', 'Classic'],
  ['Judi Jodi', 'PagalWorld Selection', 'Hindi', 'Folk'],
  ['Ichak Dana', 'PagalWorld Selection', 'Hindi', 'Retro'],
  ['Who Is He?', 'PagalWorld Selection', 'Hindi', 'Thriller'],
  ['Main Ram', 'Ramayana', 'Hindi', 'Bhakti'],
  ['Mangal Rang', 'Ramayana', 'Hindi', 'Devotional'],
  ['The Soul Of Yellamma', 'Yellamma', 'Hindi', 'Soulful'],
  ['KING', 'KING', 'Hindi', 'Pop'],
  ['Jaan Hai Tu Meri Title Track', 'Jaan Hai Tu Meri', 'Hindi', 'Romantic'],
  ['Chor Nikal Ke Bhaga 2 Title Track', 'Chor Nikal Ke Bhaga 2', 'Hindi', 'Thriller'],
  ['Call Me Bae - Season 2', 'OST', 'Hindi', 'Pop'],
  ['Jabse Tu Hain Mili', 'Moonwalk', 'Hindi', 'Romantic'],
  ['Dil Tu Sambhal Lega Na', 'Adhure Hum Adhure Tum', 'Hindi', 'Sad'],
  ['Janiye 2.0', 'Chor Nikal Ke Bhaga 2', 'Hindi', 'Romantic'],
  ['Gabbar Singh', 'Hero Ki Horrorine', 'Hindi', 'Energetic'],
  ['Awadh Ke Ram Chale', 'Ramayana', 'Hindi', 'Devotional'],
  ['Gori Tere Pyaar Mein', 'PagalWorld Selection', 'Hindi', 'Romantic'],
  ['Namami Gange', 'Pyaade', 'Hindi', 'Devotional'],
  ['Ganesh : Dust To Stardust', 'OST', 'Hindi', 'Soundtrack'],
  ['Mileya', 'Call Me Bae - Season 2', 'Hindi', 'Chill'],
  ['Call Me Bae', 'OST', 'Hindi', 'Pop'],
  ['Mr. & Mrs. Grey', 'OST', 'Hindi', 'Soundtrack'],
  ['Ram Aarti - Siyavar Ram Ji', 'Ramayana', 'Hindi', 'Bhakti'],
  ['Har Pal Dil Se', 'Golmaal 5', 'Hindi', 'Dance'],
  ['Proof of Love', 'PagalWorld Selection', 'Hindi', 'Romantic'],
  ['Ve Junoon', 'Awarapan 2', 'Hindi', 'Intense'],
  ['Hui Malang', 'Malang - Unleash The Madness', 'Hindi', 'Dance'],
  ['Malang (Title Track)', 'Malang - Unleash The Madness', 'Hindi', 'Trance'],

  // Punjabi Songs
  ['Sukhaan Sukhde', 'Punjabi Hits', 'Punjabi', 'Soulful'],
  ['Taama Jaama', 'Punjabi Hits', 'Punjabi', 'Bhangra'],
  ['Lights Burn (Sidhu tour version)', 'Sidhu Moose Wala', 'Punjabi', 'Hip-Hop'],
  ['Duniya', 'Punjabi Hits', 'Punjabi', 'Vibe'],
  ['Heart 2 Heart', 'Punjabi Hits', 'Punjabi', 'Romantic'],
  ['Khilauna', 'Punjabi Hits', 'Punjabi', 'Deep'],
  ['Vigad Gayi', 'Punjabi Hits', 'Punjabi', 'Swag'],
  ['Chain Gawacha', 'Punjabi Hits', 'Punjabi', 'Folk'],
  ["Who's That", 'Punjabi Hits', 'Punjabi', 'Urban'],
  ['Miss Universe', 'Punjabi Hits', 'Punjabi', 'Pop'],
  ['Dream Girl', 'Punjabi Hits', 'Punjabi', 'Romantic'],
  ['TAKEYA E NI', 'Punjabi Hits', 'Punjabi', 'Beat'],
  ['Area 51', 'Punjabi Hits', 'Punjabi', 'Bass'],
  ['Jina Tenu Main', 'Sanjog', 'Punjabi', 'Romantic'],
  ['Laare', 'Punjabi Hits', 'Punjabi', 'Emotional'],
  ['Since 2003', 'Punjabi Hits', 'Punjabi', 'Hip-Hop'],
  ['Aaj Di Raat', 'Punjabi Hits', 'Punjabi', 'Party'],
  ['Duaa', 'Punjabi Hits', 'Punjabi', 'Sufi'],
  ['Adiye (feat. Sukshinder Shinda)', 'Sukshinder Shinda', 'Punjabi', 'Bhangra'],
  ['Bhangra', 'Punjabi Hits', 'Punjabi', 'Dance'],

  // Indipop Songs
  ['Teri Yaad', 'Indipop', 'Indipop', 'Nostalgic'],
  ['O Sajna', 'Indipop', 'Indipop', 'Acoustic'],
  ['Between Distances', 'Indipop', 'Indipop', 'Indie'],
  ['Tu Meri Hai', 'Indipop', 'Indipop', 'Romantic'],
  ['Dilruba Dilnasheen (Unplugged)', 'Indipop', 'Indipop', 'Unplugged'],
  ['Sajan Sajan - Dark Flip', 'Indipop', 'Indipop', 'Lo-Fi'],
  ['Rumaal Aapka 2.0', 'Indipop', 'Indipop', 'Remix'],
  ['Kesariya 2.0 (Reprise)', 'Indipop', 'Indipop', 'Reprise'],
  ['Dilfek', 'Indipop', 'Indipop', 'Pop'],
  ['Boondabandi Asha', 'Indipop', 'Indipop', 'Monsoon'],
  ['Dobara Nahi', 'Indipop', 'Indipop', 'Chill'],
  ['Husna', 'Indipop', 'Indipop', 'Acoustic'],
  ['Naughty Gyal', 'Indipop', 'Indipop', 'Club'],
  ['Dil Ka Kya Kare 2.0', 'Indipop', 'Indipop', 'Pop'],
  ['Dua', 'Indipop', 'Indipop', 'Soulful'],
  ['Laut Ke Aa', 'Indipop', 'Indipop', 'Emotional'],
  ['Hari Bol', 'King of Salangpur', 'Indipop', 'Devotional'],
  ['Jai Swaminarayan', 'King of Salangpur', 'Indipop', 'Devotional'],
  ['Jai Hanuman', 'King of Salangpur', 'Indipop', 'Devotional'],
  ['Khat', 'Indipop', 'Indipop', 'Trending'],

  // Haryanvi Songs
  ['Chhammak Chhammak', 'Haryanvi Hits', 'Haryanvi', 'Dance'],
  ['SAVDHAAN INDIA', 'Haryanvi Hits', 'Haryanvi', 'Bass'],
  ['Naina Ka Kajal', 'Haryanvi Hits', 'Haryanvi', 'Folk'],
  ['Dealer Kako', 'Haryanvi Hits', 'Haryanvi', 'Swag'],
  ['Gaadi Gundayan Ki Lo-Fi', 'Haryanvi Hits', 'Haryanvi', 'Lo-Fi'],
  ['Nachdi Phire', 'Haryanvi Hits', 'Haryanvi', 'Dance'],
  ['You & Me', 'Haryanvi Hits', 'Haryanvi', 'Romantic'],
  ['Baba Den Lagrya Hai', 'Haryanvi Hits', 'Haryanvi', 'Desi'],
  ['Kood kood Nachiye', 'Haryanvi Hits', 'Haryanvi', 'Festive'],
  ['Kya Baat Hai', 'Haryanvi Hits', 'Haryanvi', 'Upbeat'],
  ['60 Lakh', 'Haryanvi Hits', 'Haryanvi', 'Roadtrip'],
  ['Mexico', 'Haryanvi Hits', 'Haryanvi', 'Vibe'],
  ['Diamond', 'Haryanvi Hits', 'Haryanvi', 'Pop'],
  ['Tedi Medi', 'Haryanvi Hits', 'Haryanvi', 'Groove'],
  ['Full Set', 'Haryanvi Hits', 'Haryanvi', 'Party'],
  ['Banjaara Mai Tera', 'Haryanvi Hits', 'Haryanvi', 'Folk'],
  ['No Favours', 'Haryanvi Hits', 'Haryanvi', 'Hip-Hop'],
  ['Zulmi', 'Haryanvi Hits', 'Haryanvi', 'Intense'],
  ['Gaadi Ka Jhaaj', 'Haryanvi Hits', 'Haryanvi', 'Roadtrip'],
  ['Balam', 'Haryanvi Hits', 'Haryanvi', 'Romantic'],
  ['Sheesha (Aakhya Mai Aakh Ghali Jo Bairan)', 'Haryanvi Hits', 'Haryanvi', 'Trending'],
  ['Bairan', 'Haryanvi Hits', 'Haryanvi', 'Trending'],

  // Tamil Songs
  ['Price of the Throne', 'Rajan Vagaiyaraa', 'Tamil', 'Mass'],
  ['Manthira Pataaka', 'Tamil Hits', 'Tamil', 'Folk'],
  ['Love Birds', 'Purushan', 'Tamil', 'Romantic'],
  ['Moonwalk', 'Moonwalk OST', 'Tamil', 'Soundtrack'],
  ['Aachi Aachi', 'Inji Vellam', 'Tamil', 'Fun'],
  ['Aathi Ennale Mudiyalaye', 'Irandu Vaanam', 'Tamil', 'Melody'],
  ['Niraive', 'Hello Kadhal', 'Tamil', 'Romantic'],
  ['Jailer 2', 'Jailer 2', 'Tamil', 'Action'],
  ['Unfinished Business', 'Jailer 2', 'Tamil', 'Theme'],
  ['O.M: Operation Mole', 'O.M: Operation Mole', 'Tamil', 'Thriller'],
  ['Fire Song', 'Arasan', 'Tamil', 'Energetic'],
  ['Koodinge', 'Sathyavan Savithiri', 'Tamil', 'Folk'],
  ['Senjudare', 'O.M: Operation Mole', 'Tamil', 'Melody'],
  ['Mookuthi Amman 2 - Mahasakthi', 'OST', 'Tamil', 'Devotional'],
  ['Mangala Vanname', 'Ramayana', 'Tamil', 'Classical'],
  ['Veezha Veera', 'OM Chapter 1: Udhiram', 'Tamil', 'Anthem'],
  ['Scene', 'Tamil Hits', 'Tamil', 'Vibe'],
  ['FA FA FA', 'OM Chapter 1: Udhiram', 'Tamil', 'Beat'],
  ['OM Special Duty', 'OM Chapter 1: Udhiram', 'Tamil', 'Score'],
  ['One Name', 'Jailer 2', 'Tamil', 'Theme'],

  // English Latest
  ['Risk It All', 'The Romantic', 'English', 'Pop'],
];

const SEED_SONGS = [
  ...BASE_SONGS.map((s) => ({ ...s, cover_url: COVER_BY_LANG[s.language] || COVER_BY_LANG.Hindi })),
  ...PAGALWORLD_SONGS.map(([title, artist, language, mood], idx) => ({
    title,
    artist,
    language,
    duration_sec: 175 + ((idx * 17) % 95),
    cover_url: COVER_BY_LANG[language] || COVER_BY_LANG.Hindi,
    bpm: 90 + ((idx * 7) % 42),
    mood,
  })),
];

export async function initDatabase(customPath) {
  const targetPath = customPath || config.dbPath;
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'listener' CHECK(role IN ('guest', 'listener', 'admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      language TEXT NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 210,
      cover_url TEXT NOT NULL,
      bpm INTEGER NOT NULL DEFAULT 100,
      mood TEXT NOT NULL DEFAULT 'Chill',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_songs_language ON songs(language);
    CREATE INDEX IF NOT EXISTS idx_songs_title_artist ON songs(title, artist);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_unique_title ON songs(title);

    CREATE TABLE IF NOT EXISTS playlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, name)
    );

    CREATE TABLE IF NOT EXISTS playlist_songs (
      playlist_id INTEGER NOT NULL,
      song_id INTEGER NOT NULL,
      added_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (playlist_id, song_id),
      FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
      FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS downloads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      song_id INTEGER NOT NULL,
      job_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE,
      UNIQUE(user_id, song_id)
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      user_scope TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const insertSong = db.prepare(
    'INSERT OR IGNORE INTO songs (title, artist, language, duration_sec, cover_url, bpm, mood) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  let inserted = 0;
  for (const s of SEED_SONGS) {
    const res = insertSong.run(s.title, s.artist, s.language, s.duration_sec, s.cover_url, s.bpm, s.mood);
    inserted += res.changes;
  }
  if (inserted > 0) {
    logger.info({ inserted, totalSeed: SEED_SONGS.length }, 'Synced songs catalog with PagalWorld tracks');
  }

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const listenerHash = await argon2.hash('ListenerPass123!', {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    const adminHash = await argon2.hash('AdminPass123!', {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    const insertUser = db.prepare(
      'INSERT INTO users (email, display_name, password_hash, role) VALUES (?, ?, ?, ?)'
    );
    const lRes = insertUser.run('listener@livemusicmoment.app', 'Aarav (Listener)', listenerHash, 'listener');
    insertUser.run('admin@livemusicmoment.app', 'Studio Admin', adminHash, 'admin');

    const insertPlaylist = db.prepare('INSERT INTO playlists (user_id, name) VALUES (?, ?)');
    const p1 = insertPlaylist.run(lRes.lastInsertRowid, 'My Favorites');
    const p2 = insertPlaylist.run(lRes.lastInsertRowid, 'Workout Mix');

    const insertPS = db.prepare('INSERT INTO playlist_songs (playlist_id, song_id) VALUES (?, ?)');
    insertPS.run(p1.lastInsertRowid, 1);
    insertPS.run(p1.lastInsertRowid, 3);
    insertPS.run(p2.lastInsertRowid, 7);
    insertPS.run(p2.lastInsertRowid, 8);

    logger.info('Seeded Argon2id demo listener & admin accounts');
  }

  dbInstance = db;
  return db;
}

export function getDb() {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}
