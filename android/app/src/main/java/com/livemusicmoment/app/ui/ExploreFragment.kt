package com.livemusicmoment.app.ui

import android.content.res.ColorStateList
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.core.content.ContextCompat
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.google.android.material.chip.Chip
import com.livemusicmoment.app.R
import com.livemusicmoment.app.databinding.FragmentExploreBinding
import com.livemusicmoment.app.model.Song

class ExploreFragment : Fragment() {
    private var _binding: FragmentExploreBinding? = null
    private val binding get() = _binding!!
    private lateinit var adapter: SongAdapter

    private val languages = listOf("All", "Hindi", "Indipop", "Punjabi", "Bhojpuri", "Haryanvi", "Tamil", "English")
    private var currentQuery = ""
    private var currentLanguage = "All"
    private var currentPage = 1
    private var currentSongs: List<Song> = emptyList()
    private val searchHandler = Handler(Looper.getMainLooper())
    private var pendingSearch: Runnable? = null

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = FragmentExploreBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val host = requireActivity() as AppHost

        adapter = SongAdapter(
            onPlay = { song -> host.playerController.playSong(song, currentSongs) },
            onDownload = { song -> host.queueDownload(song) },
            onAddToPlaylist = { song -> host.showAddToPlaylistPicker(song) }
        )

        binding.exploreTracksRecycler.layoutManager = LinearLayoutManager(requireContext())
        binding.exploreTracksRecycler.adapter = adapter

        setupLanguageChips()

        binding.exploreSearchInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                val q = s?.toString() ?: ""
                if (q == currentQuery) return
                currentQuery = q
                pendingSearch?.let { searchHandler.removeCallbacks(it) }
                val runnable = Runnable {
                    currentPage = 1
                    loadSongs()
                }
                pendingSearch = runnable
                searchHandler.postDelayed(runnable, 260L)
            }
        })

        binding.prevPageBtn.setOnClickListener {
            if (currentPage > 1) {
                currentPage--
                loadSongs()
            }
        }
        binding.nextPageBtn.setOnClickListener {
            currentPage++
            loadSongs()
        }
        binding.clearFiltersBtn.setOnClickListener {
            currentQuery = ""
            currentLanguage = "All"
            currentPage = 1
            binding.exploreSearchInput.setText("")
            val firstChip = binding.languageChipGroup.getChildAt(0) as? Chip
            firstChip?.isChecked = true
            loadSongs()
        }

        loadSongs()
    }

    private fun setupLanguageChips() {
        val ctx = requireContext()
        val accent = ContextCompat.getColor(ctx, R.color.lmm_accent)
        val surface = ContextCompat.getColor(ctx, R.color.lmm_surface)
        val textPrimary = ContextCompat.getColor(ctx, R.color.lmm_text_muted)
        val black = ContextCompat.getColor(ctx, R.color.lmm_black)

        val bgStateList = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
            intArrayOf(accent, surface)
        )
        val textStateList = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
            intArrayOf(black, textPrimary)
        )

        binding.languageChipGroup.removeAllViews()
        languages.forEachIndexed { idx, lang ->
            val chip = Chip(ctx).apply {
                id = View.generateViewId()
                text = lang
                isCheckable = true
                isChecked = lang == currentLanguage
                chipBackgroundColor = bgStateList
                setTextColor(textStateList)
                chipStrokeWidth = 1f
                chipStrokeColor = ColorStateList.valueOf(ContextCompat.getColor(ctx, R.color.lmm_border))
                setOnClickListener {
                    currentLanguage = lang
                    currentPage = 1
                    loadSongs()
                }
            }
            binding.languageChipGroup.addView(chip)
            if (idx == 0 && currentLanguage == "All") {
                chip.isChecked = true
            }
        }
    }

    fun loadSongs() {
        val b = _binding ?: return
        val host = activity as? AppHost ?: return
        host.repository.fetchSongs(page = currentPage, limit = 8, query = currentQuery, language = currentLanguage) { res ->
            res.onSuccess { paginated ->
                val p = paginated.pagination
                currentPage = p.page
                currentSongs = paginated.data
                adapter.submitList(paginated.data)

                val isEmpty = paginated.data.isEmpty()
                b.exploreEmptyState.visibility = if (isEmpty) View.VISIBLE else View.GONE
                b.exploreTracksRecycler.visibility = if (isEmpty) View.GONE else View.VISIBLE
                b.paginationBar.visibility = if (isEmpty) View.GONE else View.VISIBLE

                if (isEmpty) {
                    b.exploreEmptyDesc.text = "Nothing matched \"$currentQuery\" in $currentLanguage."
                } else {
                    b.paginationInfo.text = "Page ${p.page} of ${p.totalPages} (${p.total} total)"
                    b.prevPageBtn.isEnabled = p.hasPrev
                    b.nextPageBtn.isEnabled = p.hasNext
                }
            }
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        pendingSearch?.let { searchHandler.removeCallbacks(it) }
        _binding = null
    }
}
