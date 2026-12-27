package com.livemusicmoment.app.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.livemusicmoment.app.databinding.FragmentHomeBinding

class HomeFragment : Fragment() {
    private var _binding: FragmentHomeBinding? = null
    private val binding get() = _binding!!
    private lateinit var adapter: SongAdapter

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = FragmentHomeBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val host = requireActivity() as AppHost

        adapter = SongAdapter(
            onPlay = { song ->
                host.repository.fetchSongs(1, 20, "", "All") { res ->
                    val queue = res.getOrNull()?.data ?: listOf(song)
                    host.playerController.playSong(song, queue)
                }
            },
            onDownload = { song -> host.queueDownload(song) },
            onAddToPlaylist = { song -> host.showAddToPlaylistPicker(song) }
        )

        binding.homeTracksRecycler.layoutManager = LinearLayoutManager(requireContext())
        binding.homeTracksRecycler.adapter = adapter
        binding.heroExploreBtn.setOnClickListener { host.navigateToExplore() }

        loadPopular()
    }

    fun loadPopular() {
        val b = _binding ?: return
        val host = activity as? AppHost ?: return
        host.repository.fetchSongs(page = 1, limit = 8) { res ->
            res.onSuccess { page ->
                b.homeTrackCount.text = "${page.pagination.total} tracks"
                adapter.submitList(page.data)
                host.playerController.updateQueue(page.data)
            }
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
