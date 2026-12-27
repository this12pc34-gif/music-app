package com.livemusicmoment.app.data

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.livemusicmoment.app.audio.AudioSynthesizer
import com.livemusicmoment.app.model.AdminMetrics
import com.livemusicmoment.app.model.DownloadItem
import com.livemusicmoment.app.model.LyricsPayload
import com.livemusicmoment.app.model.PaginatedSongs
import com.livemusicmoment.app.model.Pagination
import com.livemusicmoment.app.model.Playlist
import com.livemusicmoment.app.model.Song
import com.livemusicmoment.app.model.User
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

class MusicRepository(private val context: Context) {
    private val db = MusicDatabaseHelper(context)
    private val prefs = context.getSharedPreferences("lmm_prefs", Context.MODE_PRIVATE)
    private val ioExecutor = Executors.newFixedThreadPool(3)
    private val mainHandler = Handler(Looper.getMainLooper())

    private val songCache = LinkedHashMap<String, PaginatedSongs>(32, 0.75f, true)
    private var cacheHits = 0
    private var cacheRequests = 0
    private var completedJobs = 0
    private val latenciesMs = ArrayDeque<Int>()

    var serverBaseUrl: String
        get() = prefs.getString("server_url", "")?.trim()?.trimEnd('/') ?: ""
        set(value) {
            prefs.edit().putString("server_url", value.trim().trimEnd('/')).apply()
            songCache.clear()
        }

    var sessionCookie: String?
        get() = prefs.getString("session_cookie", null)
        private set(value) {
            prefs.edit().putString("session_cookie", value).apply()
        }

    fun isRemoteMode(): Boolean = serverBaseUrl.isNotBlank()

    fun getCurrentUser(): User? {
        val id = prefs.getInt("user_id", -1)
        val email = prefs.getString("user_email", null) ?: return null
        val name = prefs.getString("user_name", null) ?: return null
        val role = prefs.getString("user_role", null) ?: return null
        if (id < 0) return null
        return User(id, email, name, role)
    }

    private fun saveCurrentUser(user: User?) {
        val ed = prefs.edit()
        if (user == null) {
            ed.remove("user_id").remove("user_email").remove("user_name").remove("user_role")
            ed.remove("session_cookie")
        } else {
            ed.putInt("user_id", user.id)
            ed.putString("user_email", user.email)
            ed.putString("user_name", user.displayName)
            ed.putString("user_role", user.role)
        }
        ed.apply()
    }

    fun getOfflineAudioFile(songId: Int): File? {
        val path = db.findLocalDownloadPath(songId) ?: return null
        val f = File(path)
        return if (f.exists() && f.length() > 44) f else null
    }

    fun getRemoteStreamUrl(songId: Int): String? {
        if (!isRemoteMode()) return null
        return "$serverBaseUrl/api/songs/$songId/stream"
    }

    fun fetchSongs(
        page: Int,
        limit: Int = 8,
        query: String = "",
        language: String = "All",
        callback: (Result<PaginatedSongs>) -> Unit
    ) {
        ioExecutor.execute {
            val startNs = System.nanoTime()
            try {
                val res = if (isRemoteMode()) {
                    fetchSongsRemote(page, limit, query, language)
                } else {
                    fetchSongsLocal(page, limit, query, language)
                }
                recordLatency(startNs)
                mainHandler.post { callback(Result.success(res)) }
            } catch (e: Exception) {
                if (isRemoteMode()) {
                    // Graceful offline fallback
                    val fallback = fetchSongsLocal(page, limit, query, language)
                    recordLatency(startNs)
                    mainHandler.post { callback(Result.success(fallback)) }
                } else {
                    mainHandler.post { callback(Result.failure(e)) }
                }
            }
        }
    }

    private fun fetchSongsLocal(page: Int, limit: Int, query: String, language: String): PaginatedSongs {
        cacheRequests++
        val key = "p$page:l$limit:q=${query.lowercase()}:lang=${language.lowercase()}"
        synchronized(songCache) {
            songCache[key]?.let {
                cacheHits++
                return it
            }
        }
        val result = db.querySongs(page, limit, query, language)
        synchronized(songCache) {
            if (songCache.size >= 40) {
                val oldestKey = songCache.keys.firstOrNull()
                if (oldestKey != null) songCache.remove(oldestKey)
            }
            songCache[key] = result
        }
        return result
    }

    private fun fetchSongsRemote(page: Int, limit: Int, query: String, language: String): PaginatedSongs {
        val urlStr = "$serverBaseUrl/api/songs?page=$page&limit=$limit" +
            "&q=${URLEncoder.encode(query, "UTF-8")}" +
            "&language=${URLEncoder.encode(language, "UTF-8")}"
        val json = httpJson("GET", urlStr, null)
        val arr = json.getJSONArray("data")
        val songs = mutableListOf<Song>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            songs.add(
                Song(
                    id = o.getInt("id"),
                    title = o.getString("title"),
                    artist = o.getString("artist"),
                    language = o.getString("language"),
                    durationSec = o.optInt("duration_sec", 210),
                    coverUrl = o.optString("cover_url", "/assets/covers/hindi-soul.webp"),
                    bpm = o.optInt("bpm", 100),
                    mood = o.optString("mood", "Chill")
                )
            )
        }
        val p = json.getJSONObject("pagination")
        return PaginatedSongs(
            data = songs,
            pagination = Pagination(
                page = p.getInt("page"),
                limit = p.getInt("limit"),
                total = p.getInt("total"),
                totalPages = p.getInt("totalPages"),
                hasNext = p.getBoolean("hasNext"),
                hasPrev = p.getBoolean("hasPrev")
            )
        )
    }

    fun login(email: String, password: String, callback: (Result<User>) -> Unit) {
        ioExecutor.execute {
            try {
                val user = if (isRemoteMode()) {
                    val body = JSONObject().put("email", email).put("password", password)
                    val res = httpJson("POST", "$serverBaseUrl/api/auth/login", body)
                    parseUser(res.getJSONObject("user"))
                } else {
                    db.authenticate(email, password)
                        ?: throw IllegalArgumentException("Invalid email or password")
                }
                saveCurrentUser(user)
                mainHandler.post { callback(Result.success(user)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun register(email: String, displayName: String, password: String, callback: (Result<User>) -> Unit) {
        ioExecutor.execute {
            try {
                val user = if (isRemoteMode()) {
                    val body = JSONObject()
                        .put("email", email)
                        .put("displayName", displayName)
                        .put("password", password)
                    val res = httpJson("POST", "$serverBaseUrl/api/auth/register", body)
                    parseUser(res.getJSONObject("user"))
                } else {
                    db.registerUser(email, displayName, password).getOrThrow()
                }
                saveCurrentUser(user)
                mainHandler.post { callback(Result.success(user)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun enterGuestMode(callback: (Result<User>) -> Unit) {
        ioExecutor.execute {
            try {
                val user = if (isRemoteMode()) {
                    val res = httpJson("POST", "$serverBaseUrl/api/auth/guest", JSONObject())
                    parseUser(res.getJSONObject("user"))
                } else {
                    User(0, "guest@livemusicmoment.app", "Guest Listener", "guest")
                }
                saveCurrentUser(user)
                mainHandler.post { callback(Result.success(user)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun logout(callback: () -> Unit) {
        ioExecutor.execute {
            if (isRemoteMode()) {
                try {
                    httpJson("POST", "$serverBaseUrl/api/auth/logout", JSONObject())
                } catch (_: Exception) {
                }
            }
            saveCurrentUser(null)
            mainHandler.post { callback() }
        }
    }

    fun fetchPlaylists(callback: (List<Playlist>) -> Unit) {
        val user = getCurrentUser()
        if (user == null || user.role == "guest") {
            callback(emptyList())
            return
        }
        ioExecutor.execute {
            val list = try {
                if (isRemoteMode()) {
                    val res = httpJson("GET", "$serverBaseUrl/api/playlists", null)
                    val arr = res.getJSONArray("data")
                    List(arr.length()) { i ->
                        val o = arr.getJSONObject(i)
                        val sArr = o.optJSONArray("songIds")
                        val sids = if (sArr != null) List(sArr.length()) { j -> sArr.getInt(j) } else emptyList()
                        Playlist(o.getInt("id"), o.getString("name"), o.optInt("songCount", sids.size), sids)
                    }
                } else {
                    db.getPlaylists(user.id)
                }
            } catch (_: Exception) {
                db.getPlaylists(user.id)
            }
            mainHandler.post { callback(list) }
        }
    }

    fun createPlaylist(name: String, callback: (Result<Playlist>) -> Unit) {
        val user = getCurrentUser()
        if (user == null || user.role == "guest") {
            callback(Result.failure(IllegalStateException("Sign in with a Listener account to save playlists")))
            return
        }
        ioExecutor.execute {
            try {
                val created = if (isRemoteMode()) {
                    val res = httpJson(
                        "POST",
                        "$serverBaseUrl/api/playlists",
                        JSONObject().put("name", name)
                    )
                    val p = res.getJSONObject("playlist")
                    Playlist(p.getInt("id"), p.getString("name"), p.optInt("songCount", 0), emptyList())
                } else {
                    db.createPlaylist(user.id, name).getOrThrow()
                }
                mainHandler.post { callback(Result.success(created)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun deletePlaylist(playlistId: Int, callback: (Result<Unit>) -> Unit) {
        val user = getCurrentUser() ?: return
        ioExecutor.execute {
            try {
                if (isRemoteMode()) {
                    httpJson("DELETE", "$serverBaseUrl/api/playlists/$playlistId", null)
                } else {
                    db.deletePlaylist(user.id, playlistId)
                }
                mainHandler.post { callback(Result.success(Unit)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun addSongToPlaylist(playlistId: Int, songId: Int, callback: (Result<Unit>) -> Unit) {
        val user = getCurrentUser() ?: return
        ioExecutor.execute {
            try {
                if (isRemoteMode()) {
                    httpJson(
                        "POST",
                        "$serverBaseUrl/api/playlists/$playlistId/songs",
                        JSONObject().put("songId", songId)
                    )
                } else {
                    db.addSongToPlaylist(user.id, playlistId, songId)
                }
                mainHandler.post { callback(Result.success(Unit)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun getPlaylistSongs(playlistId: Int, callback: (List<Song>) -> Unit) {
        ioExecutor.execute {
            val songs = db.getPlaylistSongs(playlistId)
            mainHandler.post { callback(songs) }
        }
    }

    fun fetchDownloads(callback: (List<DownloadItem>) -> Unit) {
        val user = getCurrentUser()
        if (user == null || user.role == "guest") {
            callback(emptyList())
            return
        }
        ioExecutor.execute {
            val items = db.getDownloads(user.id)
            mainHandler.post { callback(items) }
        }
    }

    fun queueDownload(song: Song, onStatusUpdated: () -> Unit, callback: (Result<Unit>) -> Unit) {
        val user = getCurrentUser()
        if (user == null || user.role == "guest") {
            callback(Result.failure(IllegalStateException("Sign in with a Listener account to save offline downloads")))
            return
        }
        ioExecutor.execute {
            try {
                db.upsertDownload(user.id, song.id, "processing", null)
                mainHandler.post {
                    onStatusUpdated()
                    callback(Result.success(Unit))
                }

                // Background offline audio bundle creation
                Thread.sleep(160)
                val outFile = File(context.filesDir, "offline_audio/song_${song.id}.wav")
                if (isRemoteMode()) {
                    try {
                        httpJson("POST", "$serverBaseUrl/api/downloads", JSONObject().put("songId", song.id))
                        downloadRemoteAudio(song.id, outFile)
                    } catch (_: Exception) {
                        AudioSynthesizer.writeWavFile(outFile, song.id, song.bpm)
                    }
                } else {
                    AudioSynthesizer.writeWavFile(outFile, song.id, song.bpm)
                }
                db.upsertDownload(user.id, song.id, "ready", outFile.absolutePath)
                completedJobs++
                mainHandler.post { onStatusUpdated() }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun removeDownload(songId: Int, callback: () -> Unit) {
        val user = getCurrentUser() ?: return
        ioExecutor.execute {
            val path = db.findLocalDownloadPath(songId)
            if (path != null) {
                File(path).delete()
            }
            db.removeDownload(user.id, songId)
            mainHandler.post { callback() }
        }
    }

    fun fetchLyrics(song: Song, callback: (LyricsPayload) -> Unit) {
        ioExecutor.execute {
            val payload = if (isRemoteMode()) {
                try {
                    val json = httpJson("GET", "$serverBaseUrl/api/songs/${song.id}/lyrics", null)
                    val arr = json.getJSONArray("lines")
                    LyricsPayload(
                        source = json.optString("source", "remote-proxy"),
                        circuitState = json.optString("circuitState", "CLOSED"),
                        degraded = json.optBoolean("degraded", false),
                        lines = List(arr.length()) { i -> arr.getString(i) }
                    )
                } catch (e: Exception) {
                    localLyrics(song, degraded = true, reason = e.message)
                }
            } else {
                localLyrics(song, degraded = false, reason = null)
            }
            mainHandler.post { callback(payload) }
        }
    }

    private fun localLyrics(song: Song, degraded: Boolean, reason: String?): LyricsPayload {
        val lines = mutableListOf(
            "♪ ${song.title} — ${song.artist}",
            "Language: ${song.language} • Mood: ${song.mood} • ${song.bpm} BPM",
            "",
            "Suno dil ke sur, feel every beat in real time.",
            "Cached locally on Android SQLite • Instant offline playback ready."
        )
        if (degraded && !reason.isNullOrBlank()) {
            lines.add("")
            lines.add("Fallback note: $reason")
        }
        return LyricsPayload(
            source = if (degraded) "offline-fallback" else "android-local-engine",
            circuitState = if (degraded) "OPEN" else "CLOSED",
            degraded = degraded,
            lines = lines
        )
    }

    fun fetchAdminMetrics(callback: (Result<AdminMetrics>) -> Unit) {
        ioExecutor.execute {
            try {
                val metrics = if (isRemoteMode()) {
                    val json = httpJson("GET", "$serverBaseUrl/api/admin/metrics", null)
                    AdminMetrics(
                        p95Ms = json.getJSONObject("latency").getInt("p95Ms"),
                        cacheHitRate = json.getJSONObject("cache").getInt("hitRate"),
                        circuitState = json.getJSONObject("circuitBreaker").getString("state"),
                        jobsCompleted = json.getJSONObject("queue").getInt("completed"),
                        modeLabel = "Remote Server"
                    )
                } else {
                    val sorted = synchronized(latenciesMs) { latenciesMs.sorted() }
                    val p95 = if (sorted.isEmpty()) 2 else sorted[((sorted.size - 1) * 0.95).toInt()]
                    val hitRate = if (cacheRequests == 0) 0 else (cacheHits * 100) / cacheRequests
                    AdminMetrics(
                        p95Ms = p95,
                        cacheHitRate = hitRate,
                        circuitState = "CLOSED",
                        jobsCompleted = completedJobs,
                        modeLabel = "Local SQLite Engine"
                    )
                }
                mainHandler.post { callback(Result.success(metrics)) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    fun testServerConnection(url: String, callback: (Result<String>) -> Unit) {
        val clean = url.trim().trimEnd('/')
        ioExecutor.execute {
            try {
                val res = httpJson("GET", "$clean/health", null)
                val status = res.optString("status", "ok")
                mainHandler.post { callback(Result.success("Connected ($status)")) }
            } catch (e: Exception) {
                mainHandler.post { callback(Result.failure(e)) }
            }
        }
    }

    private fun downloadRemoteAudio(songId: Int, target: File) {
        target.parentFile?.mkdirs()
        val conn = (URL("$serverBaseUrl/api/songs/$songId/stream").openConnection() as HttpURLConnection).apply {
            connectTimeout = 5000
            readTimeout = 8000
            sessionCookie?.let { setRequestProperty("Cookie", it) }
        }
        conn.inputStream.use { input ->
            target.outputStream().use { output -> input.copyTo(output) }
        }
    }

    private fun httpJson(method: String, urlString: String, body: JSONObject?): JSONObject {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 5000
            readTimeout = 5000
            setRequestProperty("Accept", "application/json")
            sessionCookie?.let { setRequestProperty("Cookie", it) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) {
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use {
                    it.write(body.toString())
                }
            }
            val code = conn.responseCode
            val setCookies = conn.headerFields["Set-Cookie"]
            setCookies?.firstOrNull { it.startsWith("lmm_session=") }?.let { raw ->
                sessionCookie = raw.substringBefore(";")
            }
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = if (stream != null) {
                BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            } else "{}"
            val parsed = if (text.isNotBlank()) JSONObject(text) else JSONObject()
            if (code !in 200..299) {
                throw IllegalStateException(parsed.optString("error", "HTTP $code"))
            }
            return parsed
        } finally {
            conn.disconnect()
        }
    }

    private fun parseUser(o: JSONObject): User = User(
        id = o.optInt("id", 0),
        email = o.getString("email"),
        displayName = o.optString("displayName", o.optString("display_name", "Listener")),
        role = o.optString("role", "listener")
    )

    private fun recordLatency(startNs: Long) {
        val ms = ((System.nanoTime() - startNs) / 1_000_000L).toInt().coerceAtLeast(1)
        synchronized(latenciesMs) {
            if (latenciesMs.size >= 100) latenciesMs.removeFirst()
            latenciesMs.addLast(ms)
        }
    }
}
