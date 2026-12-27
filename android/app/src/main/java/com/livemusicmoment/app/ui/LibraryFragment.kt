package com.livemusicmoment.app.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.livemusicmoment.app.databinding.FragmentLibraryBinding
import com.livemusicmoment.app.model.Playlist

class LibraryFragment : Fragment() {
    private var _binding: FragmentLibraryBinding? = null
    private val binding get() = _binding!!
    private lateinit var adapter: PlaylistAdapter

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = FragmentLibraryBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val host = requireActivity() as AppHost

        adapter = PlaylistAdapter(
            onOpen = { playlist -> openPlaylistTracks(playlist) },
            onDelete = { playlist ->
                host.repository.deletePlaylist(playlist.id) { res ->
                    res.onSuccess {
                        Toast.makeText(requireContext(), "Playlist removed", Toast.LENGTH_SHORT).show()
                        loadPlaylists()
                    }.onFailure { err ->
                        Toast.makeText(requireContext(), err.message ?: "Failed", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        )

        binding.playlistsRecycler.layoutManager = LinearLayoutManager(requireContext())
        binding.playlistsRecycler.adapter = adapter

        binding.createPlaylistBtn.setOnClickListener {
            val name = binding.newPlaylistInput.text.toString().trim()
            if (name.isEmpty()) return@setOnClickListener
            val user = host.repository.getCurrentUser()
            if (user == null || user.role == "guest") {
                Toast.makeText(requireContext(), "Sign in with a Listener account to save playlists.", Toast.LENGTH_SHORT).show()
                host.openAuthModal()
                return@setOnClickListener
            }
            binding.newPlaylistInput.setText("")
            host.repository.createPlaylist(name) { res ->
                res.onSuccess {
                    Toast.makeText(requireContext(), "Playlist \"$name\" created", Toast.LENGTH_SHORT).show()
                    loadPlaylists()
                }.onFailure { err ->
                    Toast.makeText(requireContext(), err.message ?: "Could not create playlist", Toast.LENGTH_SHORT).show()
                }
            }
        }

        loadPlaylists()
    }

    private fun openPlaylistTracks(playlist: Playlist) {
        val host = activity as? AppHost ?: return
        host.repository.getPlaylistSongs(playlist.id) { songs ->
            if (songs.isEmpty()) {
                Toast.makeText(requireContext(), "${playlist.name} has no tracks yet. Tap + on any song!", Toast.LENGTH_SHORT).show()
                return@getPlaylistSongs
            }
            val labels = songs.map { "${it.title} — ${it.artist}" }.toTypedArray()
            MaterialAlertDialogBuilder(requireContext())
                .setTitle("${playlist.name} (${songs.size} tracks)")
                .setItems(labels) { _, idx ->
                    host.playerController.playSong(songs[idx], songs)
                }
                .setPositiveButton("Play All") { _, _ ->
                    host.playerController.playSong(songs.first(), songs)
                }
                .setNegativeButton("Close", null)
                .show()
        }
    }

    fun loadPlaylists() {
        val b = _binding ?: return
        val host = activity as? AppHost ?: return
        val user = host.repository.getCurrentUser()
        host.repository.fetchPlaylists { list ->
            adapter.submitList(list)
            val empty = list.isEmpty()
            b.libraryEmptyState.visibility = if (empty) View.VISIBLE else View.GONE
            b.playlistsRecycler.visibility = if (empty) View.GONE else View.VISIBLE
            b.libraryEmptyDesc.text = if (user != null && user.role != "guest") {
                "Create your first playlist above to start organizing tracks."
            } else {
                "Sign in as a Listener to create and sync playlists."
            }
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
