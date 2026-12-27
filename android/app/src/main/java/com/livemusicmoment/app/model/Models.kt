package com.livemusicmoment.app.model

import com.livemusicmoment.app.R

data class Song(
    val id: Int,
    val title: String,
    val artist: String,
    val language: String,
    val durationSec: Int,
    val coverUrl: String,
    val bpm: Int,
    val mood: String
) {
    fun coverDrawableRes(): Int = when {
        coverUrl.contains("punjabi-night") || language.equals("Punjabi", ignoreCase = true) ->
            R.drawable.punjabi_night
        coverUrl.contains("folk-rhythm") ||
            language.equals("Bhojpuri", ignoreCase = true) ||
            language.equals("Haryanvi", ignoreCase = true) ||
            language.equals("Tamil", ignoreCase = true) ->
            R.drawable.folk_rhythm
        coverUrl.contains("acoustic-english") || language.equals("English", ignoreCase = true) ->
            R.drawable.acoustic_english
        else -> R.drawable.hindi_soul
    }

    fun formattedDuration(): String {
        val m = durationSec / 60
        val s = durationSec % 60
        return "%d:%02d".format(m, s)
    }
}

data class Pagination(
    val page: Int,
    val limit: Int,
    val total: Int,
    val totalPages: Int,
    val hasNext: Boolean,
    val hasPrev: Boolean
)

data class PaginatedSongs(
    val data: List<Song>,
    val pagination: Pagination
)

data class User(
    val id: Int,
    val email: String,
    val displayName: String,
    val role: String
)

data class Playlist(
    val id: Int,
    val name: String,
    val songCount: Int,
    val songIds: List<Int>
)

data class DownloadItem(
    val songId: Int,
    val title: String,
    val artist: String,
    val language: String,
    val durationSec: Int,
    val coverUrl: String,
    val bpm: Int,
    val mood: String,
    val status: String,
    val localPath: String? = null
) {
    fun toSong(): Song = Song(
        id = songId,
        title = title,
        artist = artist,
        language = language,
        durationSec = durationSec,
        coverUrl = coverUrl,
        bpm = bpm,
        mood = mood
    )
}

data class LyricsPayload(
    val source: String,
    val circuitState: String,
    val degraded: Boolean,
    val lines: List<String>
)

data class AdminMetrics(
    val p95Ms: Int,
    val cacheHitRate: Int,
    val circuitState: String,
    val jobsCompleted: Int,
    val modeLabel: String
)
