package com.livemusicmoment.app.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.livemusicmoment.app.model.DownloadItem
import com.livemusicmoment.app.model.PaginatedSongs
import com.livemusicmoment.app.model.Pagination
import com.livemusicmoment.app.model.Playlist
import com.livemusicmoment.app.model.Song
import com.livemusicmoment.app.model.User
import org.json.JSONArray
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import kotlin.math.ceil
import kotlin.math.max

class MusicDatabaseHelper(private val context: Context) :
    SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    companion object {
        private const val DB_NAME = "live_music_moment.db"
        private const val DB_VERSION = 1
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'listener',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS songs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                language TEXT NOT NULL,
                duration_sec INTEGER NOT NULL DEFAULT 210,
                cover_url TEXT NOT NULL,
                bpm INTEGER NOT NULL DEFAULT 100,
                mood TEXT NOT NULL DEFAULT 'Chill'
            )
            """.trimIndent()
        )
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_unique_title ON songs(title)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_songs_language ON songs(language)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                UNIQUE(user_id, name)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS playlist_songs (
                playlist_id INTEGER NOT NULL,
                song_id INTEGER NOT NULL,
                added_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (playlist_id, song_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS downloads (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                song_id INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'ready',
                local_path TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE,
                UNIQUE(user_id, song_id)
            )
            """.trimIndent()
        )

        seedDatabase(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Future migrations go here
    }

    private fun seedDatabase(db: SQLiteDatabase) {
        db.beginTransaction()
        try {
            val jsonText = context.assets.open("songs_seed.json").bufferedReader().use { it.readText() }
            val arr = JSONArray(jsonText)
            val stmt = db.compileStatement(
                "INSERT OR IGNORE INTO songs (title, artist, language, duration_sec, cover_url, bpm, mood) VALUES (?, ?, ?, ?, ?, ?, ?)"
            )
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                stmt.clearBindings()
                stmt.bindString(1, obj.getString("title"))
                stmt.bindString(2, obj.getString("artist"))
                stmt.bindString(3, obj.getString("language"))
                stmt.bindLong(4, obj.optInt("duration_sec", 210).toLong())
                stmt.bindString(5, obj.optString("cover_url", "/assets/covers/hindi-soul.webp"))
                stmt.bindLong(6, obj.optInt("bpm", 100).toLong())
                stmt.bindString(7, obj.optString("mood", "Chill"))
                stmt.executeInsert()
            }

            val listenerId = db.insert(
                "users",
                null,
                ContentValues().apply {
                    put("email", "listener@livemusicmoment.app")
                    put("display_name", "Aarav (Listener)")
                    put("password_hash", hashPassword("ListenerPass123!"))
                    put("role", "listener")
                }
            )
            db.insert(
                "users",
                null,
                ContentValues().apply {
                    put("email", "admin@livemusicmoment.app")
                    put("display_name", "Studio Admin")
                    put("password_hash", hashPassword("AdminPass123!"))
                    put("role", "admin")
                }
            )

            if (listenerId > 0) {
                val p1 = db.insert(
                    "playlists",
                    null,
                    ContentValues().apply {
                        put("user_id", listenerId)
                        put("name", "My Favorites")
                    }
                )
                val p2 = db.insert(
                    "playlists",
                    null,
                    ContentValues().apply {
                        put("user_id", listenerId)
                        put("name", "Workout Mix")
                    }
                )
                listOf(p1 to 1, p1 to 3, p2 to 7, p2 to 8).forEach { (pid, sid) ->
                    if (pid > 0) {
                        db.execSQL(
                            "INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id) VALUES (?, ?)",
                            arrayOf(pid, sid)
                        )
                    }
                }
            }

            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun querySongs(page: Int, limit: Int, query: String, language: String): PaginatedSongs {
        val db = readableDatabase
        val conditions = mutableListOf<String>()
        val args = mutableListOf<String>()

        if (query.isNotBlank()) {
            conditions.add("(title LIKE ? OR artist LIKE ? OR language LIKE ? OR mood LIKE ?)")
            val like = "%${query.trim()}%"
            args.addAll(listOf(like, like, like, like))
        }
        if (language.isNotBlank() && !language.equals("All", ignoreCase = true)) {
            conditions.add("language = ?")
            args.add(language)
        }

        val where = if (conditions.isNotEmpty()) "WHERE ${conditions.joinToString(" AND ")}" else ""
        val total = db.rawQuery("SELECT COUNT(*) FROM songs $where", args.toTypedArray()).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }

        val safeLimit = limit.coerceIn(1, 50)
        val totalPages = max(1, ceil(total.toDouble() / safeLimit).toInt())
        val safePage = page.coerceIn(1, totalPages)
        val offset = (safePage - 1) * safeLimit

        val items = mutableListOf<Song>()
        val rowArgs = args + listOf(safeLimit.toString(), offset.toString())
        db.rawQuery(
            "SELECT id, title, artist, language, duration_sec, cover_url, bpm, mood FROM songs $where ORDER BY id ASC LIMIT ? OFFSET ?",
            rowArgs.toTypedArray()
        ).use { c ->
            while (c.moveToNext()) {
                items.add(
                    Song(
                        id = c.getInt(0),
                        title = c.getString(1),
                        artist = c.getString(2),
                        language = c.getString(3),
                        durationSec = c.getInt(4),
                        coverUrl = c.getString(5),
                        bpm = c.getInt(6),
                        mood = c.getString(7)
                    )
                )
            }
        }

        return PaginatedSongs(
            data = items,
            pagination = Pagination(
                page = safePage,
                limit = safeLimit,
                total = total,
                totalPages = totalPages,
                hasNext = safePage < totalPages,
                hasPrev = safePage > 1
            )
        )
    }

    fun authenticate(email: String, password: String): User? {
        val db = readableDatabase
        db.rawQuery(
            "SELECT id, email, display_name, password_hash, role FROM users WHERE email = ?",
            arrayOf(email.trim().lowercase())
        ).use { c ->
            if (!c.moveToFirst()) return null
            val hash = c.getString(3)
            if (!verifyPassword(password, hash)) return null
            return User(
                id = c.getInt(0),
                email = c.getString(1),
                displayName = c.getString(2),
                role = c.getString(4)
            )
        }
    }

    fun registerUser(email: String, displayName: String, password: String): Result<User> {
        val normEmail = email.trim().lowercase()
        val db = writableDatabase
        db.rawQuery("SELECT id FROM users WHERE email = ?", arrayOf(normEmail)).use { c ->
            if (c.moveToFirst()) {
                return Result.failure(IllegalStateException("Email already registered"))
            }
        }
        val id = db.insert(
            "users",
            null,
            ContentValues().apply {
                put("email", normEmail)
                put("display_name", displayName.trim())
                put("password_hash", hashPassword(password))
                put("role", "listener")
            }
        )
        if (id <= 0) {
            return Result.failure(IllegalStateException("Failed to create account"))
        }
        return Result.success(User(id.toInt(), normEmail, displayName.trim(), "listener"))
    }

    fun getPlaylists(userId: Int): List<Playlist> {
        val db = readableDatabase
        val result = mutableListOf<Playlist>()
        db.rawQuery(
            """
            SELECT p.id, p.name, COUNT(ps.song_id) AS cnt, GROUP_CONCAT(ps.song_id) AS sids
            FROM playlists p
            LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
            WHERE p.user_id = ?
            GROUP BY p.id
            ORDER BY p.id DESC
            """.trimIndent(),
            arrayOf(userId.toString())
        ).use { c ->
            while (c.moveToNext()) {
                val idsStr = c.getString(3)
                val ids = if (idsStr.isNullOrBlank()) emptyList()
                else idsStr.split(",").mapNotNull { it.trim().toIntOrNull() }
                result.add(
                    Playlist(
                        id = c.getInt(0),
                        name = c.getString(1),
                        songCount = c.getInt(2),
                        songIds = ids
                    )
                )
            }
        }
        return result
    }

    fun createPlaylist(userId: Int, name: String): Result<Playlist> {
        val trimmed = name.trim()
        val db = writableDatabase
        db.rawQuery(
            "SELECT id FROM playlists WHERE user_id = ? AND name = ?",
            arrayOf(userId.toString(), trimmed)
        ).use { c ->
            if (c.moveToFirst()) {
                return Result.failure(IllegalStateException("Playlist already exists"))
            }
        }
        val id = db.insert(
            "playlists",
            null,
            ContentValues().apply {
                put("user_id", userId)
                put("name", trimmed)
            }
        )
        if (id <= 0) return Result.failure(IllegalStateException("Could not create playlist"))
        return Result.success(Playlist(id.toInt(), trimmed, 0, emptyList()))
    }

    fun deletePlaylist(userId: Int, playlistId: Int): Boolean {
        val rows = writableDatabase.delete(
            "playlists",
            "id = ? AND user_id = ?",
            arrayOf(playlistId.toString(), userId.toString())
        )
        return rows > 0
    }

    fun addSongToPlaylist(userId: Int, playlistId: Int, songId: Int): Boolean {
        val db = writableDatabase
        val owned = db.rawQuery(
            "SELECT id FROM playlists WHERE id = ? AND user_id = ?",
            arrayOf(playlistId.toString(), userId.toString())
        ).use { it.moveToFirst() }
        if (!owned) return false
        db.execSQL(
            "INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id) VALUES (?, ?)",
            arrayOf(playlistId, songId)
        )
        return true
    }

    fun getPlaylistSongs(playlistId: Int): List<Song> {
        val list = mutableListOf<Song>()
        readableDatabase.rawQuery(
            """
            SELECT s.id, s.title, s.artist, s.language, s.duration_sec, s.cover_url, s.bpm, s.mood
            FROM playlist_songs ps
            INNER JOIN songs s ON s.id = ps.song_id
            WHERE ps.playlist_id = ?
            ORDER BY ps.added_at DESC
            """.trimIndent(),
            arrayOf(playlistId.toString())
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    Song(
                        id = c.getInt(0),
                        title = c.getString(1),
                        artist = c.getString(2),
                        language = c.getString(3),
                        durationSec = c.getInt(4),
                        coverUrl = c.getString(5),
                        bpm = c.getInt(6),
                        mood = c.getString(7)
                    )
                )
            }
        }
        return list
    }

    fun getDownloads(userId: Int): List<DownloadItem> {
        val list = mutableListOf<DownloadItem>()
        readableDatabase.rawQuery(
            """
            SELECT s.id, s.title, s.artist, s.language, s.duration_sec, s.cover_url, s.bpm, s.mood, d.status, d.local_path
            FROM downloads d
            INNER JOIN songs s ON s.id = d.song_id
            WHERE d.user_id = ?
            ORDER BY d.id DESC
            """.trimIndent(),
            arrayOf(userId.toString())
        ).use { c ->
            while (c.moveToNext()) {
                list.add(
                    DownloadItem(
                        songId = c.getInt(0),
                        title = c.getString(1),
                        artist = c.getString(2),
                        language = c.getString(3),
                        durationSec = c.getInt(4),
                        coverUrl = c.getString(5),
                        bpm = c.getInt(6),
                        mood = c.getString(7),
                        status = c.getString(8),
                        localPath = c.getString(9)
                    )
                )
            }
        }
        return list
    }

    fun upsertDownload(userId: Int, songId: Int, status: String, localPath: String?) {
        writableDatabase.execSQL(
            """
            INSERT INTO downloads (user_id, song_id, status, local_path)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, song_id) DO UPDATE SET status = excluded.status, local_path = excluded.local_path
            """.trimIndent(),
            arrayOf(userId, songId, status, localPath)
        )
    }

    fun removeDownload(userId: Int, songId: Int) {
        writableDatabase.delete(
            "downloads",
            "user_id = ? AND song_id = ?",
            arrayOf(userId.toString(), songId.toString())
        )
    }

    fun findLocalDownloadPath(songId: Int): String? {
        readableDatabase.rawQuery(
            "SELECT local_path FROM downloads WHERE song_id = ? AND status = 'ready' AND local_path IS NOT NULL LIMIT 1",
            arrayOf(songId.toString())
        ).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    private fun hashPassword(password: String): String {
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        val spec = PBEKeySpec(password.toCharArray(), salt, 10_000, 256)
        val key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        val enc = Base64.getEncoder()
        return "${enc.encodeToString(salt)}:${enc.encodeToString(key)}"
    }

    private fun verifyPassword(password: String, stored: String): Boolean {
        val parts = stored.split(":")
        if (parts.size != 2) return false
        val dec = Base64.getDecoder()
        val salt = dec.decode(parts[0])
        val expected = dec.decode(parts[1])
        val spec = PBEKeySpec(password.toCharArray(), salt, 10_000, 256)
        val actual = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        return actual.contentEquals(expected)
    }
}
