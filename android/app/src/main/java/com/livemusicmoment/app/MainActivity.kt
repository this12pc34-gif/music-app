package com.livemusicmoment.app

import android.os.Bundle
import android.widget.SeekBar
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.Fragment
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.livemusicmoment.app.audio.PlayerController
import com.livemusicmoment.app.data.MusicRepository
import com.livemusicmoment.app.databinding.ActivityMainBinding
import com.livemusicmoment.app.model.Song
import com.livemusicmoment.app.ui.AppHost
import com.livemusicmoment.app.ui.AuthDialog
import com.livemusicmoment.app.ui.DownloadsFragment
import com.livemusicmoment.app.ui.ExploreFragment
import com.livemusicmoment.app.ui.HomeFragment
import com.livemusicmoment.app.ui.LibraryFragment
import com.livemusicmoment.app.ui.LyricsDialog
import com.livemusicmoment.app.ui.ProfileFragment

class MainActivity : AppCompatActivity(), AppHost, PlayerController.Listener {

    private lateinit var binding: ActivityMainBinding
    override lateinit var repository: MusicRepository
    override lateinit var playerController: PlayerController

    private val homeFragment = HomeFragment()
    private val exploreFragment = ExploreFragment()
    private val libraryFragment = LibraryFragment()
    private val downloadsFragment = DownloadsFragment()
    private val profileFragment = ProfileFragment()
    private var activeFragment: Fragment = homeFragment
    private var isSeeking = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        repository = MusicRepository(applicationContext)
        playerController = PlayerController(
            context = applicationContext,
            offlineFileProvider = { songId -> repository.getOfflineAudioFile(songId) },
            remoteStreamUrlProvider = { songId -> repository.getRemoteStreamUrl(songId) }
        )
        playerController.setListener(this)

        setupFragments(savedInstanceState)
        setupNavigation()
        setupPlayerControls()
        updateAuthBadge()
    }

    private fun setupFragments(savedInstanceState: Bundle?) {
        if (savedInstanceState == null) {
            supportFragmentManager.beginTransaction()
                .add(R.id.fragmentContainer, profileFragment, "profile").hide(profileFragment)
                .add(R.id.fragmentContainer, downloadsFragment, "downloads").hide(downloadsFragment)
                .add(R.id.fragmentContainer, libraryFragment, "library").hide(libraryFragment)
                .add(R.id.fragmentContainer, exploreFragment, "explore").hide(exploreFragment)
                .add(R.id.fragmentContainer, homeFragment, "home")
                .commit()
            activeFragment = homeFragment
        }
    }

    private fun setupNavigation() {
        binding.bottomNav.setOnItemSelectedListener { item ->
            val target = when (item.itemId) {
                R.id.nav_home -> homeFragment
                R.id.nav_explore -> exploreFragment
                R.id.nav_library -> libraryFragment
                R.id.nav_downloads -> downloadsFragment
                R.id.nav_profile -> profileFragment
                else -> return@setOnItemSelectedListener false
            }
            if (target !== activeFragment) {
                supportFragmentManager.beginTransaction()
                    .hide(activeFragment)
                    .show(target)
                    .commit()
                activeFragment = target
            }
            when (target) {
                is LibraryFragment -> target.loadPlaylists()
                is DownloadsFragment -> target.loadDownloads()
                is ProfileFragment -> target.refreshProfile()
            }
            true
        }

        binding.headerAuthBtn.setOnClickListener { openAuthModal() }
    }

    private fun setupPlayerControls() {
        binding.playerToggleBtn.setOnClickListener { playerController.togglePlayPause() }
        binding.playerNextBtn.setOnClickListener { playerController.playNext() }
        binding.playerPrevBtn.setOnClickListener { playerController.playPrevious() }
        binding.playerLyricsBtn.setOnClickListener {
            val song = playerController.currentSong ?: return@setOnClickListener
            LyricsDialog.show(this, repository, song)
        }

        binding.playerSeek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser) {
                    isSeeking = true
                }
            }

            override fun onStartTrackingTouch(seekBar: SeekBar?) {
                isSeeking = true
            }

            override fun onStopTrackingTouch(seekBar: SeekBar?) {
                isSeeking = false
                playerController.seekToPercent(seekBar?.progress ?: 0)
            }
        })
    }

    override fun onPlayerStateChanged(song: Song?, isPlaying: Boolean, positionSec: Int, durationSec: Int) {
        if (song != null) {
            binding.playerCover.setImageResource(song.coverDrawableRes())
            binding.playerTitle.text = song.title
            binding.playerArtist.text = "${song.artist} · ${song.language}"
        }
        binding.playerToggleBtn.setImageResource(if (isPlaying) R.drawable.ic_pause else R.drawable.ic_play)
        if (!isSeeking) {
            val safeDur = durationSec.coerceAtLeast(1)
            binding.playerSeek.progress = ((positionSec * 100) / safeDur).coerceIn(0, 100)
        }
        binding.playerTimeCur.text = formatSec(positionSec)
        binding.playerTimeDur.text = formatSec(durationSec)
    }

    override fun onPlaybackError(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }

    override fun navigateToExplore() {
        binding.bottomNav.selectedItemId = R.id.nav_explore
    }

    override fun openAuthModal() {
        AuthDialog.show(this, repository) {
            refreshAllTabs()
        }
    }

    override fun queueDownload(song: Song) {
        val user = repository.getCurrentUser()
        if (user == null || user.role == "guest") {
            Toast.makeText(this, "Sign in with a Listener account to save offline downloads.", Toast.LENGTH_SHORT).show()
            openAuthModal()
            return
        }
        repository.queueDownload(
            song = song,
            onStatusUpdated = {
                if (downloadsFragment.isAdded) downloadsFragment.loadDownloads()
            },
            callback = { res ->
                res.onSuccess {
                    Toast.makeText(this, "Saved \"${song.title}\" for offline playback", Toast.LENGTH_SHORT).show()
                }.onFailure { err ->
                    Toast.makeText(this, err.message ?: "Download failed", Toast.LENGTH_SHORT).show()
                }
            }
        )
    }

    override fun showAddToPlaylistPicker(song: Song) {
        val user = repository.getCurrentUser()
        if (user == null || user.role == "guest") {
            Toast.makeText(this, "Sign in with a Listener account to add tracks to playlists.", Toast.LENGTH_SHORT).show()
            openAuthModal()
            return
        }
        repository.fetchPlaylists { playlists ->
            if (playlists.isEmpty()) {
                Toast.makeText(this, "Create a playlist in Library first.", Toast.LENGTH_SHORT).show()
                binding.bottomNav.selectedItemId = R.id.nav_library
                return@fetchPlaylists
            }
            val names = playlists.map { "${it.name} (${it.songCount})" }.toTypedArray()
            MaterialAlertDialogBuilder(this)
                .setTitle("Add \"${song.title}\" to playlist")
                .setItems(names) { _, idx ->
                    val pl = playlists[idx]
                    repository.addSongToPlaylist(pl.id, song.id) { res ->
                        res.onSuccess {
                            Toast.makeText(this, "Added to \"${pl.name}\"", Toast.LENGTH_SHORT).show()
                            if (libraryFragment.isAdded) libraryFragment.loadPlaylists()
                        }.onFailure { err ->
                            Toast.makeText(this, err.message ?: "Failed", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
    }

    override fun refreshAllTabs() {
        updateAuthBadge()
        if (homeFragment.isAdded) homeFragment.loadPopular()
        if (exploreFragment.isAdded) exploreFragment.loadSongs()
        if (libraryFragment.isAdded) libraryFragment.loadPlaylists()
        if (downloadsFragment.isAdded) downloadsFragment.loadDownloads()
        if (profileFragment.isAdded) profileFragment.refreshProfile()
    }

    private fun updateAuthBadge() {
        val user = repository.getCurrentUser()
        binding.headerAuthBtn.text = user?.role ?: "Sign in"
    }

    private fun formatSec(sec: Int): String {
        val m = sec / 60
        val s = sec % 60
        return "%d:%02d".format(m, s)
    }

    override fun onDestroy() {
        playerController.release()
        super.onDestroy()
    }
}
