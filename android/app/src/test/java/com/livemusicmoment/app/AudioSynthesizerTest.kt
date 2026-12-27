package com.livemusicmoment.app

import com.livemusicmoment.app.audio.AudioSynthesizer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioSynthesizerTest {
    @Test
    fun generatesValid16BitMonoWavHeaderAndSamples() {
        val wav = AudioSynthesizer.synthesizeWavBytes(songId = 1, bpm = 94)
        // 44-byte header + 22050 * 12 * 2 bytes PCM
        assertEquals(44 + 22050 * 12 * 2, wav.size)
        assertEquals('R'.code.toByte(), wav[0])
        assertEquals('I'.code.toByte(), wav[1])
        assertEquals('F'.code.toByte(), wav[2])
        assertEquals('F'.code.toByte(), wav[3])
        assertEquals('W'.code.toByte(), wav[8])
        assertEquals('A'.code.toByte(), wav[9])
        assertEquals('V'.code.toByte(), wav[10])
        assertEquals('E'.code.toByte(), wav[11])
        assertTrue(wav.drop(44).any { it.toInt() != 0 })
    }
}
