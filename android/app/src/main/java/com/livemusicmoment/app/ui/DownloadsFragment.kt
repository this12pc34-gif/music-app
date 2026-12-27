package com.livemusicmoment.app.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.livemusicmoment.app.databinding.FragmentDownloadsBinding

class DownloadsFragment : Fragment() {
    private var _binding: FragmentDownloadsBinding? = null
    private val binding get() = _binding!!
    private lateinit var adapter: DownloadAdapter

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = FragmentDownloadsBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val host = requireActivity() as AppHost

        adapter = DownloadAdapter(
            onPlay = { item ->
                host.repository.fetchDownloads { all ->
                    val songs = all.map { it.toSong() }
                    host.playerController.playSong(item.toSong(), songs)
                }
            },
            onRemove = { item ->
                host.repository.removeDownload(item.songId) {
                    loadDownloads()
                }
            }
        )

        binding.downloadsRecycler.layoutManager = LinearLayoutManager(requireContext())
        binding.downloadsRecycler.adapter = adapter
        binding.emptyDownloadsExploreBtn.setOnClickListener { host.navigateToExplore() }

        loadDownloads()
    }

    fun loadDownloads() {
        val b = _binding ?: return
        val host = activity as? AppHost ?: return
        host.repository.fetchDownloads { items ->
            adapter.submitList(items)
            val empty = items.isEmpty()
            b.downloadsEmptyState.visibility = if (empty) View.VISIBLE else View.GONE
            b.downloadsRecycler.visibility = if (empty) View.GONE else View.VISIBLE
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
