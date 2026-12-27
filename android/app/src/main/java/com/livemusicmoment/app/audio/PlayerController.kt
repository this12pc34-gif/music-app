package com.livemusicmoment.app.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import com.livemusicmoment.app.model.Song
import java.io.File
import java.util.concurrent.Executors

class PlayerController(
    private val context: Context,
    private val offlineFileProvider: (Int) -> File?,
    private val remoteStreamUrlProvider: (Int) -> String?
) {
    interface Listener {
        fun onPlayerStateChanged(song: Song?, isPlaying: Boolean, positionSec: Int, durationSec: Int)
        fun onPlaybackError(message: String)
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private var mediaPlayer: MediaPlayer? = null
    private var listener: Listener? = null

    var currentSong: Song? = null
        private set
    var isPlaying: Boolean = false
        private set
    var currentQueue: List<Song> = emptyList()
        private set

    private var currentDurationSec: Int = 12
    private var currentPositionSec: Int = 0
    private var preparedSongId: Int? = null

    private val progressTicker = object : Runnable {
        override fun run() {
            val mp = mediaPlayer
            if (mp != null && isPlaying) {
                try {
                    currentPositionSec = mp.currentPosition / 1000
                    val durMs = mp.duration
                    if (durMs > 0) {
                        currentDurationSec = durMs / 1000
                    }
                    notifyState()
                } catch (_: IllegalStateException) {
                }
                mainHandler.postDelayed(this, 350L)
            }
        }
    }

    fun setListener(listener: Listener?) {
        this.listener = listener
        notifyState()
    }

    fun updateQueue(songs: List<Song>) {
        if (songs.isNotEmpty()) {
            currentQueue = songs
            if (currentSong == null) {
                currentSong = songs.first()
                currentDurationSec = 12
                notifyState()
            }
        }
    }

    fun playSong(song: Song, queue: List<Song>? = null) {
        if (!queue.isNullOrEmpty()) {
            currentQueue = queue
        }
        val sameSong = currentSong?.id == song.id && preparedSongId == song.id && mediaPlayer != null
        currentSong = song

        if (sameSong) {
            try {
                mediaPlayer?.start()
                isPlaying = true
                startTicker()
                notifyState()
                return
            } catch (_: IllegalStateException) {
            }
        }

        prepareAndPlay(song)
    }

    fun togglePlayPause() {
        val song = currentSong ?: currentQueue.firstOrNull() ?: return
        val mp = mediaPlayer
        if (mp != null && preparedSongId == song.id) {
            try {
                if (isPlaying) {
                    mp.pause()
                    isPlaying = false
                    stopTicker()
                } else {
                    mp.start()
                    isPlaying = true
                    startTicker()
                }
                notifyState()
                return
            } catch (_: IllegalStateException) {
            }
        }
        prepareAndPlay(song)
    }

    fun playNext() {
        if (currentQueue.isEmpty()) return
        val idx = currentQueue.indexOfFirst { it.id == currentSong?.id }
        val next = currentQueue[(idx + 1).mod(currentQueue.size)]
        playSong(next)
    }

    fun playPrevious() {
        if (currentQueue.isEmpty()) return
        val idx = currentQueue.indexOfFirst { it.id == currentSong?.id }
        val prev = currentQueue[(idx - 1).mod(currentQueue.size)]
        playSong(prev)
    }

    fun seekToPercent(percent: Int) {
        val mp = mediaPlayer ?: return
        try {
            val dur = mp.duration
            if (dur > 0) {
                val targetMs = (dur * percent.coerceIn(0, 100)) / 100
                mp.seekTo(targetMs)
                currentPositionSec = targetMs / 1000
                notifyState()
            }
        } catch (_: IllegalStateException) {
        }
    }

    private fun prepareAndPlay(song: Song) {
        stopTicker()
        releasePlayer()
        preparedSongId = null
        currentPositionSec = 0
        currentDurationSec = 12
        isPlaying = true
        notifyState()

        ioExecutor.execute {
            try {
                val offlineFile = offlineFileProvider(song.id)
                val remoteUrl = if (offlineFile == null) remoteStreamUrlProvider(song.id) else null

                val sourcePath: String = when {
                    offlineFile != null && offlineFile.exists() -> offlineFile.absolutePath
                    remoteUrl != null -> remoteUrl
                    else -> {
                        val cacheFile = File(context.cacheDir, "synth_${song.id}_${song.bpm}.wav")
                        if (!cacheFile.exists() || cacheFile.length() < 44) {
                            AudioSynthesizer.writeWavFile(cacheFile, song.id, song.bpm)
                        }
                        cacheFile.absolutePath
                    }
                }

                mainHandler.post {
                    if (currentSong?.id != song.id) return@post
                    startMediaPlayer(song, sourcePath)
                }
            } catch (e: Exception) {
                mainHandler.post {
                    isPlaying = false
                    notifyState()
                    listener?.onPlaybackError("Audio error: ${e.message ?: "Unable to play"}")
                }
            }
        }
    }

    private fun startMediaPlayer(song: Song, source: String) {
        try {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                setDataSource(source)
                setOnPreparedListener { player ->
                    if (currentSong?.id != song.id) {
                        player.release()
                        return@setOnPreparedListener
                    }
                    preparedSongId = song.id
                    currentDurationSec = (player.duration / 1000).coerceAtLeast(1)
                    if (this@PlayerController.isPlaying) {
                        player.start()
                        startTicker()
                    }
                    notifyState()
                }
                setOnCompletionListener {
                    stopTicker()
                    this@PlayerController.isPlaying = false
                    currentPositionSec = currentDurationSec
                    notifyState()
                    playNext()
                }
                setOnErrorListener { _, _, _ ->
                    stopTicker()
                    this@PlayerController.isPlaying = false
                    notifyState()
                    // Fallback to local synthesized audio if remote stream failed
                    if (source.startsWith("http")) {
                        val fallback = File(context.cacheDir, "synth_${song.id}_${song.bpm}.wav")
                        ioExecutor.execute {
                            AudioSynthesizer.writeWavFile(fallback, song.id, song.bpm)
                            mainHandler.post {
                                if (currentSong?.id == song.id) {
                                    this@PlayerController.isPlaying = true
                                    startMediaPlayer(song, fallback.absolutePath)
                                }
                            }
                        }
                    } else {
                        listener?.onPlaybackError("Unable to play ${song.title}")
                    }
                    true
                }
                prepareAsync()
            }
            mediaPlayer = mp
        } catch (e: Exception) {
            isPlaying = false
            notifyState()
            listener?.onPlaybackError("Audio playback failed: ${e.message}")
        }
    }

    private fun startTicker() {
        mainHandler.removeCallbacks(progressTicker)
        mainHandler.post(progressTicker)
    }

    private fun stopTicker() {
        mainHandler.removeCallbacks(progressTicker)
    }

    private fun notifyState() {
        listener?.onPlayerStateChanged(currentSong, isPlaying, currentPositionSec, currentDurationSec)
    }

    fun release() {
        stopTicker()
        releasePlayer()
        ioExecutor.shutdownNow()
    }

    private fun releasePlayer() {
        try {
            mediaPlayer?.stop()
        } catch (_: IllegalStateException) {
        }
        try {
            mediaPlayer?.release()
        } catch (_: Exception) {
        }
        mediaPlayer = null
    }
}
