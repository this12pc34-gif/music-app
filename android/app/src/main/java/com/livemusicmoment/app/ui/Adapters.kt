package com.livemusicmoment.app.ui

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.livemusicmoment.app.databinding.ItemDownloadRowBinding
import com.livemusicmoment.app.databinding.ItemPlaylistRowBinding
import com.livemusicmoment.app.databinding.ItemTrackCardBinding
import com.livemusicmoment.app.model.DownloadItem
import com.livemusicmoment.app.model.Playlist
import com.livemusicmoment.app.model.Song

class SongAdapter(
    private val onPlay: (Song) -> Unit,
    private val onDownload: (Song) -> Unit,
    private val onAddToPlaylist: (Song) -> Unit
) : RecyclerView.Adapter<SongAdapter.Holder>() {

    private var items: List<Song> = emptyList()

    fun submitList(newItems: List<Song>) {
        items = newItems
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val binding = ItemTrackCardBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return Holder(binding)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val song = items[position]
        holder.binding.apply {
            trackCover.setImageResource(song.coverDrawableRes())
            trackTitle.text = song.title
            trackMeta.text = "${song.artist} · ${song.language} · ${song.formattedDuration()}"
            trackPlayBtn.setOnClickListener { onPlay(song) }
            root.setOnClickListener { onPlay(song) }
            trackDownloadBtn.setOnClickListener { onDownload(song) }
            trackAddPlBtn.setOnClickListener { onAddToPlaylist(song) }
        }
    }

    override fun getItemCount(): Int = items.size

    class Holder(val binding: ItemTrackCardBinding) : RecyclerView.ViewHolder(binding.root)
}

class PlaylistAdapter(
    private val onOpen: (Playlist) -> Unit,
    private val onDelete: (Playlist) -> Unit
) : RecyclerView.Adapter<PlaylistAdapter.Holder>() {

    private var items: List<Playlist> = emptyList()

    fun submitList(newItems: List<Playlist>) {
        items = newItems
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val binding = ItemPlaylistRowBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return Holder(binding)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val pl = items[position]
        holder.binding.apply {
            playlistName.text = pl.name
            playlistCount.text = "${pl.songCount} tracks"
            root.setOnClickListener { onOpen(pl) }
            playlistDeleteBtn.setOnClickListener { onDelete(pl) }
        }
    }

    override fun getItemCount(): Int = items.size

    class Holder(val binding: ItemPlaylistRowBinding) : RecyclerView.ViewHolder(binding.root)
}

class DownloadAdapter(
    private val onPlay: (DownloadItem) -> Unit,
    private val onRemove: (DownloadItem) -> Unit
) : RecyclerView.Adapter<DownloadAdapter.Holder>() {

    private var items: List<DownloadItem> = emptyList()

    fun submitList(newItems: List<DownloadItem>) {
        items = newItems
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val binding = ItemDownloadRowBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return Holder(binding)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
        val item = items[position]
        holder.binding.apply {
            dlCover.setImageResource(item.toSong().coverDrawableRes())
            dlTitle.text = item.title
            dlStatus.text = "${item.artist} · Status: ${item.status}"
            dlPlayBtn.setOnClickListener { onPlay(item) }
            root.setOnClickListener { onPlay(item) }
            dlRemoveBtn.setOnClickListener { onRemove(item) }
        }
    }

    override fun getItemCount(): Int = items.size

    class Holder(val binding: ItemDownloadRowBinding) : RecyclerView.ViewHolder(binding.root)
}
