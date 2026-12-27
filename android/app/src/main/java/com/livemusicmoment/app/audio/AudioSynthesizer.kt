package com.livemusicmoment.app.audio

import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Exact Kotlin port of src/lib/audio.js synthesizeTrackWav(songId, bpm).
 * Generates a playable 16-bit PCM mono WAV file at 22,050 Hz so every track
 * plays smoothly even without an external server or local MP3 files.
 */
object AudioSynthesizer {
    private const val SAMPLE_RATE = 22050
    private const val DURATION_SEC = 12
    private val SCALE = doubleArrayOf(261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25)

    fun synthesizeWavBytes(songId: Int, bpm: Int = 100): ByteArray {
        val numSamples = SAMPLE_RATE * DURATION_SEC
        val dataSize = numSamples * 2
        val buffer = ByteBuffer.allocate(44 + dataSize).order(ByteOrder.LITTLE_ENDIAN)

        // RIFF / WAVE Header
        buffer.put("RIFF".toByteArray(Charsets.US_ASCII))
        buffer.putInt(36 + dataSize)
        buffer.put("WAVE".toByteArray(Charsets.US_ASCII))
        buffer.put("fmt ".toByteArray(Charsets.US_ASCII))
        buffer.putInt(16) // PCM chunk size
        buffer.putShort(1.toShort()) // PCM format
        buffer.putShort(1.toShort()) // Mono
        buffer.putInt(SAMPLE_RATE)
        buffer.putInt(SAMPLE_RATE * 2) // Byte rate
        buffer.putShort(2.toShort()) // Block align
        buffer.putShort(16.toShort()) // Bits per sample
        buffer.put("data".toByteArray(Charsets.US_ASCII))
        buffer.putInt(dataSize)

        val rootIdx = Math.floorMod(songId, SCALE.size)
        val f1 = SCALE[rootIdx]
        val f2 = SCALE[(rootIdx + 2) % SCALE.size]
        val f3 = SCALE[(rootIdx + 4) % SCALE.size]
        val beatHz = max(1.0, bpm / 60.0)

        for (i in 0 until numSamples) {
            val t = i.toDouble() / SAMPLE_RATE
            val envelope = min(1.0, t * 4.0) * min(1.0, (DURATION_SEC - t) * 4.0)
            val pulse = 0.65 + 0.35 * sin(2.0 * PI * beatHz * t)
            val wave =
                0.45 * sin(2.0 * PI * f1 * t) +
                0.30 * sin(2.0 * PI * f2 * t) +
                0.25 * sin(2.0 * PI * f3 * t)
            val sample = max(-1.0, min(1.0, wave * pulse * envelope * 0.35))
            buffer.putShort((sample * 32767.0).roundToInt().toShort())
        }

        return buffer.array()
    }

    fun writeWavFile(targetFile: File, songId: Int, bpm: Int): File {
        targetFile.parentFile?.mkdirs()
        val bytes = synthesizeWavBytes(songId, bpm)
        FileOutputStream(targetFile).use { it.write(bytes) }
        return targetFile
    }
}
