/**
 * Rainbow Preschool – Public Instagram Feed Loader
 * Safely renders synced Instagram posts (API / Feed URL) or profile/post embeds
 * configured via the Admin Panel (/admin → Instagram).
 */
(function () {
  'use strict';

  const INSTAGRAM_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="w-5 h-5" fill="currentColor" aria-hidden="true">
      <path d="M7.75 2h8.5A5.75 5.75 0 0 1 22 7.75v8.5A5.75 5.75 0 0 1 16.25 22h-8.5A5.75 5.75 0 0 1 2 16.25v-8.5A5.75 5.75 0 0 1 7.75 2zm0 1.8A3.95 3.95 0 0 0 3.8 7.75v8.5a3.95 3.95 0 0 0 3.95 3.95h8.5a3.95 3.95 0 0 0 3.95-3.95v-8.5a3.95 3.95 0 0 0-3.95-3.95h-8.5zm8.9 1.35a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 1.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z"/>
    </svg>`;

  let activePosts = [];

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHttpUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const u = new URL(url.trim());
      return (u.protocol === 'https:' || u.protocol === 'http:') ? u.toString() : '';
    } catch {
      return '';
    }
  }

  function formatPostDate(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function loadInstagramEmbedScript() {
    if (window.instgrm && window.instgrm.Embeds) {
      window.instgrm.Embeds.process();
      return;
    }
    if (document.getElementById('instagram-embed-script')) return;
    const script = document.createElement('script');
    script.id = 'instagram-embed-script';
    script.src = 'https://www.instagram.com/embed.js';
    script.async = true;
    script.onload = () => {
      if (window.instgrm && window.instgrm.Embeds) {
        window.instgrm.Embeds.process();
      }
    };
    document.body.appendChild(script);
  }

  function updateFooterInstagramLink(profileUrl) {
    const safeUrl = safeHttpUrl(profileUrl);
    if (!safeUrl) return;
    document.querySelectorAll('[data-instagram-footer-link]').forEach(el => {
      el.href = safeUrl;
      el.classList.remove('hidden');
    });
  }

  function ensureModal() {
    let modal = document.getElementById('ig-post-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'ig-post-modal';
    modal.className = 'fixed inset-0 z-[110] bg-black/85 hidden flex items-center justify-center p-4 backdrop-blur-sm';
    modal.innerHTML = `
      <div class="relative bg-white rounded-3xl shadow-2xl max-w-4xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-2 max-h-[90vh]">
        <button id="ig-modal-close" type="button" aria-label="Close Instagram post"
          class="absolute top-3 right-3 z-10 w-10 h-10 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center text-2xl transition">
          &times;
        </button>
        <div id="ig-modal-media" class="bg-black flex items-center justify-center min-h-[280px] max-h-[55vh] md:max-h-[90vh] overflow-hidden"></div>
        <div class="p-6 md:p-8 flex flex-col justify-between overflow-y-auto max-h-[35vh] md:max-h-[90vh]">
          <div>
            <div class="flex items-center gap-3 mb-4 pb-3 border-b border-stone-100">
              <div class="w-10 h-10 rounded-full bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600 p-0.5 text-white flex items-center justify-center">
                ${INSTAGRAM_SVG}
              </div>
              <div>
                <p id="ig-modal-user" class="font-bold text-stone-800 text-sm">Instagram</p>
                <p id="ig-modal-date" class="text-xs text-stone-400"></p>
              </div>
            </div>
            <p id="ig-modal-caption" class="text-stone-700 text-sm leading-relaxed whitespace-pre-line"></p>
          </div>
          <a id="ig-modal-link" href="#" target="_blank" rel="noopener noreferrer"
            class="mt-6 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-yellow-500 via-pink-500 to-purple-600 text-white font-bold px-6 py-3 rounded-full hover:opacity-90 transition shadow-md text-sm">
            ${INSTAGRAM_SVG}
            <span>View on Instagram</span>
          </a>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const closeModal = () => {
      modal.classList.add('hidden');
      const mediaBox = document.getElementById('ig-modal-media');
      if (mediaBox) mediaBox.innerHTML = ''; // Stop video playback
      document.body.style.overflow = '';
    };

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal.querySelector('#ig-modal-close')?.addEventListener('click', closeModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });

    return modal;
  }

  window.openInstagramModal = function (index) {
    const post = activePosts[index];
    if (!post) return;

    const modal = ensureModal();
    const mediaBox = document.getElementById('ig-modal-media');
    const userEl = document.getElementById('ig-modal-user');
    const dateEl = document.getElementById('ig-modal-date');
    const captionEl = document.getElementById('ig-modal-caption');
    const linkEl = document.getElementById('ig-modal-link');

    const mediaUrl = safeHttpUrl(post.mediaUrl);
    const thumbUrl = safeHttpUrl(post.thumbnailUrl);
    const permalink = safeHttpUrl(post.permalink);

    if (post.mediaType === 'VIDEO' && mediaUrl) {
      mediaBox.innerHTML = `<video src="${escapeHtml(mediaUrl)}" poster="${escapeHtml(thumbUrl)}" controls autoplay playsinline class="w-full h-full object-contain max-h-[55vh] md:max-h-[90vh]"></video>`;
    } else if (mediaUrl) {
      mediaBox.innerHTML = `<img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml((post.caption || 'Instagram post').slice(0, 100))}" class="w-full h-full object-contain max-h-[55vh] md:max-h-[90vh]">`;
    }

    userEl.textContent = post.accountUsername ? `@${post.accountUsername}` : 'Instagram Post';
    dateEl.textContent = formatPostDate(post.timestamp);
    captionEl.textContent = post.caption || 'Click below to view this post on Instagram.';
    linkEl.href = permalink || 'https://www.instagram.com/';

    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };

  function renderPostsGrid(grid, posts) {
    activePosts = posts;
    grid.innerHTML = posts.map((post, idx) => {
      const displayImg = safeHttpUrl(post.mediaType === 'VIDEO' && post.thumbnailUrl ? post.thumbnailUrl : post.mediaUrl);
      const caption = (post.caption || '').trim();
      const shortCaption = caption.length > 90 ? caption.slice(0, 90) + '...' : caption;
      const dateStr = formatPostDate(post.timestamp);

      let typeBadge = '';
      if (post.mediaType === 'VIDEO') {
        typeBadge = `<span class="absolute top-3 right-3 bg-black/65 backdrop-blur-sm text-white rounded-full p-1.5 shadow flex items-center justify-center" title="Video / Reel">
          <span class="material-symbols-outlined text-base">play_arrow</span>
        </span>`;
      } else if (post.mediaType === 'CAROUSEL_ALBUM') {
        typeBadge = `<span class="absolute top-3 right-3 bg-black/65 backdrop-blur-sm text-white rounded-full p-1.5 shadow flex items-center justify-center" title="Multiple photos">
          <span class="material-symbols-outlined text-base">collections</span>
        </span>`;
      }

      return `
        <button type="button" onclick="openInstagramModal(${idx})"
          class="group relative aspect-square rounded-2xl overflow-hidden shadow-md bg-white border-2 border-white hover:shadow-xl hover:-translate-y-1 transition-all duration-300 text-left focus:outline-none focus:ring-4 focus:ring-pink-300">
          <img src="${escapeHtml(displayImg)}" alt="${escapeHtml(caption.slice(0, 80) || 'Rainbow Preschool Instagram post')}"
            loading="lazy"
            class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
            onerror="this.closest('button').classList.add('bg-pink-50');" />
          ${typeBadge}
          <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-end p-4 text-white">
            ${shortCaption ? `<p class="text-xs leading-snug line-clamp-3 font-medium">${escapeHtml(shortCaption)}</p>` : ''}
            <div class="flex items-center justify-between mt-2 text-[11px] opacity-90">
              <span>${escapeHtml(dateStr)}</span>
              <span class="inline-flex items-center gap-1 font-semibold">View ${INSTAGRAM_SVG.replace('w-5 h-5', 'w-3.5 h-3.5')}</span>
            </div>
          </div>
        </button>`;
    }).join('');
    grid.classList.remove('hidden');
  }

  function renderPinnedEmbeds(container, pinnedPosts) {
    container.innerHTML = pinnedPosts.map(p => {
      const safeUrl = safeHttpUrl(p.url);
      if (!safeUrl) return '';
      return `
        <div class="flex justify-center">
          <blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="${escapeHtml(safeUrl)}" data-instgrm-version="14"
            style="background:#fff; border:0; border-radius:16px; box-shadow:0 4px 16px rgba(0,0,0,0.08); margin:0; max-width:420px; width:100%;">
            <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="block p-6 text-center text-pink-600 font-semibold text-sm">
              ${escapeHtml(p.caption || 'View this post on Instagram')}
            </a>
          </blockquote>
        </div>`;
    }).join('');
    container.classList.remove('hidden');
    loadInstagramEmbedScript();
  }

  function renderProfileEmbed(container, username, profileUrl) {
    if (!username) return;
    const safeProfile = safeHttpUrl(profileUrl) || `https://www.instagram.com/${encodeURIComponent(username)}/`;
    const embedSrc = `https://www.instagram.com/${encodeURIComponent(username)}/embed/`;
    container.innerHTML = `
      <div class="max-w-xl mx-auto bg-white rounded-3xl shadow-lg border-2 border-pink-100 overflow-hidden">
        <iframe src="${escapeHtml(embedSrc)}" class="w-full" height="520" frameborder="0" scrolling="no" allowtransparency="true"
          title="Instagram profile preview for @${escapeHtml(username)}"></iframe>
        <div class="p-4 text-center bg-pink-50/50 border-t border-pink-100">
          <a href="${escapeHtml(safeProfile)}" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center gap-2 text-pink-600 font-bold text-sm hover:underline">
            ${INSTAGRAM_SVG}
            <span>See all posts from @${escapeHtml(username)} on Instagram</span>
          </a>
        </div>
      </div>`;
    container.classList.remove('hidden');
  }

  async function initInstagramFeed() {
    const section = document.getElementById('instagram');
    if (typeof fetchInstagramFeed !== 'function') return;

    try {
      const res = await fetchInstagramFeed();
      if (!res || !res.success || !res.data || !res.data.enabled) return;

      const data = res.data;
      const safeProfile = safeHttpUrl(data.profileUrl);
      if (safeProfile) {
        updateFooterInstagramLink(safeProfile);
      }

      if (!section) return;

      const posts = Array.isArray(data.posts) ? data.posts : [];
      const pinned = Array.isArray(data.pinnedPostUrls) ? data.pinnedPostUrls : [];
      if (!posts.length && !pinned.length && !data.username) return;

      const titleEl = document.getElementById('instagram-title');
      const subtitleEl = document.getElementById('instagram-subtitle');
      const handleEl = document.getElementById('instagram-handle');
      const followBtn = document.getElementById('instagram-follow-btn');
      const gridEl = document.getElementById('instagram-grid');
      const embedsEl = document.getElementById('instagram-embeds');
      const profileEmbedEl = document.getElementById('instagram-profile-embed');

      if (titleEl && data.sectionTitle) titleEl.textContent = data.sectionTitle;
      if (subtitleEl && data.sectionSubtitle) subtitleEl.textContent = data.sectionSubtitle;

      if (handleEl) {
        if (data.username) {
          handleEl.textContent = `@${data.username}`;
          handleEl.classList.remove('hidden');
        } else {
          handleEl.classList.add('hidden');
        }
      }

      if (followBtn) {
        if (safeProfile) {
          followBtn.href = safeProfile;
          followBtn.classList.remove('hidden');
        } else {
          followBtn.classList.add('hidden');
        }
      }

      if (posts.length && gridEl) {
        renderPostsGrid(gridEl, posts);
      }

      if (pinned.length && embedsEl) {
        renderPinnedEmbeds(embedsEl, pinned);
      }

      if (!posts.length && !pinned.length && data.username && profileEmbedEl) {
        renderProfileEmbed(profileEmbedEl, data.username, safeProfile);
      }

      section.classList.remove('hidden');
    } catch (err) {
      console.warn('Could not load Instagram feed:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', initInstagramFeed);
})();
