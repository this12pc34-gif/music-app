const state = {
  user: null,
  tab: 'home',
  songs: [],
  pagination: { page: 1, limit: 6, total: 0, totalPages: 1, hasNext: false, hasPrev: false },
  search: '',
  language: 'All',
  playlists: [],
  downloads: [],
  currentSong: null,
  isPlaying: false,
  loadingSongs: false,
  authMode: 'login',
  audioCtx: null,
  osc: null,
};

const LANGUAGES = ['All', 'Hindi', 'Indipop', 'Punjabi', 'Bhojpuri', 'Haryanvi', 'Tamil', 'English'];
let searchController = null;
let searchTimer = null;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function withViewTransition(fn) {
  if (document.startViewTransition) {
    document.startViewTransition(fn);
  } else {
    fn();
  }
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function getAudioEl() {
  return document.getElementById('audio-player');
}

function updatePlayerBar() {
  const song = state.currentSong || state.songs[0];
  if (!song) return;
  state.currentSong = song;
  document.getElementById('player-cover').src = song.cover_url;
  document.getElementById('player-title').textContent = song.title;
  document.getElementById('player-artist').textContent = `${song.artist} · ${song.language}`;
  const playIcon = document.getElementById('play-icon');
  playIcon.innerHTML = state.isPlaying
    ? '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>'
    : '<path d="M8 5v14l11-7z"/>';
}

function playSong(song) {
  const audio = getAudioEl();
  const isNewSong = state.currentSong?.id !== song.id;
  state.currentSong = song;
  state.isPlaying = true;
  if (audio) {
    if (isNewSong || !audio.src) {
      audio.src = `/api/songs/${song.id}/stream`;
    }
    audio.play().catch(() => {});
  }
  updatePlayerBar();
}

async function fetchSongs({ page = 1 } = {}) {
  if (searchController) searchController.abort();
  searchController = new AbortController();

  state.loadingSongs = true;
  if (state.tab === 'explore' || state.tab === 'home') render();

  const params = new URLSearchParams({
    page: String(page),
    limit: '6',
    q: state.search,
    language: state.language,
  });

  try {
    const res = await fetch(`/api/songs?${params.toString()}`, {
      signal: searchController.signal,
      credentials: 'same-origin',
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || `Failed to load songs (${res.status})`);
    }
    state.songs = json.data || [];
    state.pagination = json.pagination || state.pagination;
    if (!state.currentSong && state.songs.length > 0) {
      state.currentSong = state.songs[0];
      updatePlayerBar();
    }
  } catch (err) {
    if (err.name !== 'AbortError') showToast(err.message);
  } finally {
    state.loadingSongs = false;
    render();
  }
}

async function fetchPlaylists() {
  if (!state.user || state.user.role === 'guest') {
    state.playlists = [];
    return;
  }
  try {
    const json = await apiFetch('/api/playlists');
    state.playlists = json.data || [];
  } catch {
    state.playlists = [];
  }
}

async function fetchDownloads() {
  if (!state.user || state.user.role === 'guest') {
    state.downloads = [];
    return;
  }
  try {
    const json = await apiFetch('/api/downloads');
    state.downloads = json.data || [];
  } catch {
    state.downloads = [];
  }
}

// Optimistic UI: Create Playlist
async function createPlaylistOptimistic(name) {
  if (!state.user || state.user.role === 'guest') {
    showToast('Sign in with a Listener account to save playlists.');
    document.getElementById('auth-modal').showModal();
    return;
  }
  const tempId = `temp-${Date.now()}`;
  const optimistic = { id: tempId, name, songCount: 0, songIds: [] };
  const prev = [...state.playlists];
  state.playlists = [optimistic, ...state.playlists];
  render();

  try {
    const key = `pl-${crypto.randomUUID()}`;
    const res = await apiFetch('/api/playlists', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ name }),
    });
    state.playlists = state.playlists.map((p) => (p.id === tempId ? res.playlist : p));
    showToast(`Playlist "${name}" created`);
    render();
  } catch (err) {
    state.playlists = prev; // Rollback on failure
    showToast(`Rollback: ${err.message}`);
    render();
  }
}

// Optimistic UI: Delete Playlist
async function deletePlaylistOptimistic(id) {
  const prev = [...state.playlists];
  state.playlists = state.playlists.filter((p) => p.id !== id);
  render();

  try {
    await apiFetch(`/api/playlists/${id}`, { method: 'DELETE' });
    showToast('Playlist removed');
  } catch (err) {
    state.playlists = prev;
    showToast(`Rollback: ${err.message}`);
    render();
  }
}

// Optimistic UI + Background Job Queue: Queue Download
async function queueDownloadOptimistic(song) {
  if (!state.user || state.user.role === 'guest') {
    showToast('Sign in with a Listener account to save offline downloads.');
    document.getElementById('auth-modal').showModal();
    return;
  }

  const prev = [...state.downloads];
  if (!state.downloads.some((d) => d.song_id === song.id)) {
    state.downloads = [{ ...song, song_id: song.id, status: 'processing' }, ...state.downloads];
    render();
  }

  try {
    const res = await apiFetch('/api/downloads', {
      method: 'POST',
      headers: { 'Idempotency-Key': `dl-${song.id}-${Date.now()}` },
      body: JSON.stringify({ songId: song.id }),
    });
    showToast(`Queued "${song.title}" in background worker`);
    setTimeout(async () => {
      await fetchDownloads();
      if (state.tab === 'downloads') render();
    }, 180);
    return res;
  } catch (err) {
    state.downloads = prev;
    showToast(`Rollback: ${err.message}`);
    render();
  }
}

function renderSkeletons(count = 6) {
  return `<div class="track-grid">${Array.from({ length: count })
    .map(() => '<div class="skeleton skeleton-card"></div>')
    .join('')}</div>`;
}

function renderTrackCard(song, { showDownload = true } = {}) {
  return `
    <article class="track-card">
      <img class="track-cover" src="${escapeHtml(song.cover_url)}" alt="${escapeHtml(song.title)} cover" width="56" height="56" loading="lazy" decoding="async" />
      <div class="track-info">
        <div class="track-title">${escapeHtml(song.title)}</div>
        <div class="track-meta">${escapeHtml(song.artist)} · ${escapeHtml(song.language)} · ${formatDuration(song.duration_sec || 210)}</div>
      </div>
      <div class="track-actions">
        <button class="icon-btn play-track-btn" data-song-id="${song.id}" aria-label="Play ${escapeHtml(song.title)}">▶</button>
        ${showDownload ? `<button class="icon-btn dl-track-btn" data-song-id="${song.id}" aria-label="Download ${escapeHtml(song.title)}">↓</button>` : ''}
      </div>
    </article>
  `;
}

function renderHome() {
  return `
    <section class="hero-banner">
      <div>
        <div class="hero-eyebrow">LIVE MUSIC MOMENT</div>
        <h1>Feel every beat.</h1>
        <p class="subtitle">Discover Hindi, Punjabi, Bhojpuri, Haryanvi, and English tracks built for fast, reliable listening.</p>
        <button class="btn btn-primary" id="hero-explore-btn">Explore catalog →</button>
      </div>
      <img class="hero-art" src="/assets/covers/hindi-soul.webp" alt="Featured album art" width="140" height="140" />
    </section>

    <div class="section-head">
      <h2>Popular right now</h2>
      <span class="pagination-info">${state.pagination.total} tracks</span>
    </div>
    ${state.loadingSongs ? renderSkeletons(6) : `<div class="track-grid">${state.songs.map((s) => renderTrackCard(s)).join('')}</div>`}
  `;
}

function renderExplore() {
  const { page, totalPages, hasPrev, hasNext, total } = state.pagination;
  return `
    <h1>Explore</h1>
    <p class="subtitle">Debounced instant search across languages, artists, and moods.</p>

    <div class="toolbar">
      <input id="explore-search" class="search-input" type="search" placeholder="Search songs, artists, languages..." value="${escapeHtml(state.search)}" />
      <div class="filter-chips">
        ${LANGUAGES.map(
          (lang) => `<button class="chip ${state.language === lang ? 'active' : ''}" data-lang="${lang}">${lang}</button>`
        ).join('')}
      </div>
    </div>

    ${
      state.loadingSongs
        ? renderSkeletons(6)
        : state.songs.length === 0
        ? `<div class="empty-state">
             <h2>No matching tracks</h2>
             <p>Nothing matched "${escapeHtml(state.search)}" in ${escapeHtml(state.language)}.</p>
             <button class="btn btn-secondary" id="clear-filters-btn">Clear filters</button>
           </div>`
        : `<div class="track-grid">${state.songs.map((s) => renderTrackCard(s)).join('')}</div>
           <div class="pagination">
             <button class="btn btn-secondary btn-sm" id="prev-page-btn" ${hasPrev ? '' : 'disabled'}>← Previous</button>
             <span class="pagination-info">Page ${page} of ${totalPages} (${total} total)</span>
             <button class="btn btn-secondary btn-sm" id="next-page-btn" ${hasNext ? '' : 'disabled'}>Next →</button>
           </div>`
    }
  `;
}

function renderLibrary() {
  return `
    <h1>Your Library</h1>
    <p class="subtitle">Create and organize playlists with optimistic UI updates and idempotent saves.</p>

    <form id="create-playlist-form" class="inline-form">
      <input id="new-playlist-name" class="search-input" type="text" placeholder="New playlist name..." maxlength="60" required />
      <button type="submit" class="btn btn-primary">Create playlist</button>
    </form>

    ${
      state.playlists.length === 0
        ? `<div class="empty-state">
             <h2>No playlists yet</h2>
             <p>${state.user && state.user.role !== 'guest' ? 'Create your first playlist above to start organizing tracks.' : 'Sign in as a Listener to create and sync cloud playlists.'}</p>
           </div>`
        : `<div class="playlist-list">
            ${state.playlists
              .map(
                (p) => `
              <div class="playlist-row">
                <div>
                  <strong>${escapeHtml(p.name)}</strong>
                  <div class="track-meta">${p.songCount || 0} tracks</div>
                </div>
                <button class="btn btn-ghost btn-sm delete-pl-btn" data-pl-id="${p.id}">Delete</button>
              </div>
            `
              )
              .join('')}
           </div>`
    }
  `;
}

function renderDownloads() {
  return `
    <h1>Downloads</h1>
    <p class="subtitle">Processed asynchronously by the background job queue.</p>
    ${
      state.downloads.length === 0
        ? `<div class="empty-state">
             <h2>No offline tracks yet</h2>
             <p>Open Explore and tap the download button on any track to queue an offline bundle.</p>
             <button class="btn btn-primary" id="empty-dl-explore-btn">Browse Explore</button>
           </div>`
        : `<div class="track-grid">
            ${state.downloads
              .map(
                (d) => `
              <article class="track-card">
                <img class="track-cover" src="${escapeHtml(d.cover_url)}" alt="${escapeHtml(d.title)}" width="56" height="56" loading="lazy" />
                <div class="track-info">
                  <div class="track-title">${escapeHtml(d.title)}</div>
                  <div class="track-meta">${escapeHtml(d.artist)} · Status: ${escapeHtml(d.status)}</div>
                </div>
                <button class="btn btn-ghost btn-sm remove-dl-btn" data-song-id="${d.song_id}">Remove</button>
              </article>
            `
              )
              .join('')}
           </div>`
    }
  `;
}

function renderProfile() {
  const user = state.user;
  return `
    <h1>Profile</h1>
    <p class="subtitle">Stateless JWT session · Argon2id authentication · Server-enforced RBAC.</p>
    <div class="hero-banner">
      <div>
        <div class="hero-eyebrow">${user ? escapeHtml(user.role.toUpperCase()) : 'NOT SIGNED IN'}</div>
        <h2>${user ? escapeHtml(user.displayName) : 'Guest Session'}</h2>
        <p class="subtitle" style="margin-bottom: 14px;">${user ? escapeHtml(user.email) : 'Sign in to unlock playlists, downloads, and role-based features.'}</p>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          ${
            user
              ? `<button class="btn btn-secondary" id="signout-btn">Sign out</button>`
              : `<button class="btn btn-primary" id="profile-signin-btn">Sign in</button>`
          }
          ${
            user?.role === 'admin'
              ? `<button class="btn btn-primary" id="load-admin-metrics-btn">Load p95 & Reliability Metrics</button>
                 <button class="btn btn-secondary" id="trigger-backup-btn">Run DB Backup</button>`
              : ''
          }
        </div>
      </div>
    </div>
    <div id="admin-metrics-slot"></div>
  `;
}

function bindViewEvents() {
  document.getElementById('hero-explore-btn')?.addEventListener('click', () => switchTab('explore'));
  document.getElementById('empty-dl-explore-btn')?.addEventListener('click', () => switchTab('explore'));
  document.getElementById('profile-signin-btn')?.addEventListener('click', () => document.getElementById('auth-modal').showModal());

  document.querySelectorAll('.play-track-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.songId);
      const song = state.songs.find((s) => s.id === id);
      if (song) playSong(song);
    });
  });

  document.querySelectorAll('.dl-track-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.songId);
      const song = state.songs.find((s) => s.id === id);
      if (song) queueDownloadOptimistic(song);
    });
  });

  const searchInput = document.getElementById('explore-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => fetchSongs({ page: 1 }), 300);
    });
  }

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.language = chip.dataset.lang;
      fetchSongs({ page: 1 });
    });
  });

  document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
    state.search = '';
    state.language = 'All';
    fetchSongs({ page: 1 });
  });

  document.getElementById('prev-page-btn')?.addEventListener('click', () => {
    if (state.pagination.hasPrev) fetchSongs({ page: state.pagination.page - 1 });
  });

  document.getElementById('next-page-btn')?.addEventListener('click', () => {
    if (state.pagination.hasNext) fetchSongs({ page: state.pagination.page + 1 });
  });

  document.getElementById('create-playlist-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('new-playlist-name');
    const name = input.value.trim();
    if (!name) return;
    input.value = '';
    createPlaylistOptimistic(name);
  });

  document.querySelectorAll('.delete-pl-btn').forEach((btn) => {
    btn.addEventListener('click', () => deletePlaylistOptimistic(btn.dataset.plId));
  });

  document.querySelectorAll('.remove-dl-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const songId = Number(btn.dataset.songId);
      await apiFetch(`/api/downloads/${songId}`, { method: 'DELETE' });
      await fetchDownloads();
      render();
    });
  });

  document.getElementById('signout-btn')?.addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.playlists = [];
    state.downloads = [];
    updateSidebarUser();
    showToast('Signed out');
    render();
  });

  document.getElementById('load-admin-metrics-btn')?.addEventListener('click', async () => {
    try {
      const m = await apiFetch('/api/admin/metrics');
      document.getElementById('admin-metrics-slot').innerHTML = `
        <div class="metrics-grid">
          <div class="metric-box"><div class="metric-label">p95 API Latency</div><div class="metric-value">${m.latency.p95Ms} ms</div></div>
          <div class="metric-box"><div class="metric-label">Cache Hit Rate</div><div class="metric-value">${m.cache.hitRate}%</div></div>
          <div class="metric-box"><div class="metric-label">Circuit Breaker</div><div class="metric-value">${m.circuitBreaker.state}</div></div>
          <div class="metric-box"><div class="metric-label">Jobs Completed</div><div class="metric-value">${m.queue.completed}</div></div>
        </div>
      `;
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('trigger-backup-btn')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch('/api/admin/backup', { method: 'POST' });
      showToast(`Backup created: ${res.backup.file}`);
    } catch (err) {
      showToast(err.message);
    }
  });
}

function render() {
  const container = document.getElementById('view-container');
  const activeSearchFocus = document.activeElement?.id === 'explore-search';
  const cursorPos = activeSearchFocus ? document.activeElement.selectionStart : null;

  if (state.tab === 'home') container.innerHTML = renderHome();
  else if (state.tab === 'explore') container.innerHTML = renderExplore();
  else if (state.tab === 'library') container.innerHTML = renderLibrary();
  else if (state.tab === 'downloads') container.innerHTML = renderDownloads();
  else if (state.tab === 'profile') container.innerHTML = renderProfile();

  bindViewEvents();

  if (activeSearchFocus) {
    const el = document.getElementById('explore-search');
    if (el) {
      el.focus();
      if (cursorPos !== null) el.setSelectionRange(cursorPos, cursorPos);
    }
  }
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });
  withViewTransition(() => render());
}

function updateSidebarUser() {
  const btn = document.getElementById('open-auth-btn');
  const mob = document.getElementById('mobile-auth-btn');
  const label = state.user ? `${state.user.displayName} (${state.user.role})` : 'Sign in / Account';
  btn.textContent = label;
  mob.textContent = state.user ? state.user.role : 'Sign in';
}

async function init() {
  document.querySelectorAll('[data-tab]').forEach((el) => {
    el.addEventListener('click', () => switchTab(el.dataset.tab));
  });

  const authModal = document.getElementById('auth-modal');
  document.getElementById('open-auth-btn').addEventListener('click', () => authModal.showModal());
  document.getElementById('mobile-auth-btn').addEventListener('click', () => authModal.showModal());
  document.getElementById('close-auth-modal').addEventListener('click', () => authModal.close());

  document.querySelectorAll('.auth-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      state.authMode = tabBtn.dataset.mode;
      document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t === tabBtn));
      document.getElementById('display-name-field').hidden = state.authMode !== 'register';
      document.getElementById('auth-submit-btn').textContent =
        state.authMode === 'register' ? 'Create Account' : 'Sign In';
    });
  });

  document.getElementById('fill-listener-btn').addEventListener('click', () => {
    document.getElementById('auth-email').value = 'listener@livemusicmoment.app';
    document.getElementById('auth-password').value = 'ListenerPass123!';
  });

  document.getElementById('fill-admin-btn').addEventListener('click', () => {
    document.getElementById('auth-email').value = 'admin@livemusicmoment.app';
    document.getElementById('auth-password').value = 'AdminPass123!';
  });

  document.getElementById('guest-btn').addEventListener('click', async () => {
    const res = await apiFetch('/api/auth/guest', { method: 'POST' });
    state.user = res.user;
    updateSidebarUser();
    authModal.close();
    showToast('Entered Guest mode');
    render();
  });

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const displayName = document.getElementById('auth-name').value.trim();

    try {
      const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload = state.authMode === 'register' ? { email, password, displayName } : { email, password };
      const res = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      state.user = res.user;
      updateSidebarUser();
      authModal.close();
      await Promise.all([fetchPlaylists(), fetchDownloads()]);
      showToast(`Welcome, ${res.user.displayName}`);
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  const audio = getAudioEl();
  const seekSlider = document.getElementById('player-seek');
  const curLabel = document.getElementById('player-time-cur');
  const durLabel = document.getElementById('player-time-dur');

  audio?.addEventListener('timeupdate', () => {
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 12;
    seekSlider.value = String(Math.round((audio.currentTime / dur) * 100));
    curLabel.textContent = formatDuration(Math.floor(audio.currentTime));
    durLabel.textContent = formatDuration(Math.floor(dur));
  });

  audio?.addEventListener('ended', () => {
    document.getElementById('player-next').click();
  });

  seekSlider?.addEventListener('input', () => {
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = (Number(seekSlider.value) / 100) * audio.duration;
  });

  document.getElementById('player-toggle').addEventListener('click', () => {
    if (!state.currentSong) return;
    state.isPlaying = !state.isPlaying;
    if (state.isPlaying) {
      if (!audio.src) audio.src = `/api/songs/${state.currentSong.id}/stream`;
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
    updatePlayerBar();
  });

  document.getElementById('player-next').addEventListener('click', () => {
    if (state.songs.length === 0) return;
    const idx = state.songs.findIndex((s) => s.id === state.currentSong?.id);
    playSong(state.songs[(idx + 1) % state.songs.length]);
  });

  document.getElementById('player-prev').addEventListener('click', () => {
    if (state.songs.length === 0) return;
    const idx = state.songs.findIndex((s) => s.id === state.currentSong?.id);
    playSong(state.songs[(idx - 1 + state.songs.length) % state.songs.length]);
  });

  const lyricsModal = document.getElementById('lyrics-modal');
  document.getElementById('close-lyrics-modal').addEventListener('click', () => lyricsModal.close());
  document.getElementById('player-lyrics-btn').addEventListener('click', async () => {
    if (!state.currentSong) return;
    document.getElementById('lyrics-title').textContent = `${state.currentSong.title} — Lyrics`;
    document.getElementById('lyrics-body').textContent = 'Loading via server-side API proxy...';
    lyricsModal.showModal();
    try {
      const data = await apiFetch(`/api/songs/${state.currentSong.id}/lyrics`);
      document.getElementById('lyrics-body').textContent = data.lines.join('\n');
    } catch (err) {
      document.getElementById('lyrics-body').textContent = err.message;
    }
  });

  try {
    const me = await apiFetch('/api/auth/me');
    state.user = me.user;
  } catch {
    state.user = null;
  }
  updateSidebarUser();

  await Promise.all([fetchSongs({ page: 1 }), fetchPlaylists(), fetchDownloads()]);
}

init();
