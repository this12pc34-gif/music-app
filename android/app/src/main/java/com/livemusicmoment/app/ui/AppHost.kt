package com.livemusicmoment.app.ui

import com.livemusicmoment.app.audio.PlayerController
import com.livemusicmoment.app.data.MusicRepository
import com.livemusicmoment.app.model.Song

interface AppHost {
    val repository: MusicRepository
    val playerController: PlayerController
    fun navigateToExplore()
    fun openAuthModal()
    fun queueDownload(song: Song)
    fun showAddToPlaylistPicker(song: Song)
    fun refreshAllTabs()
}
