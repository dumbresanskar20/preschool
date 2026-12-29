/**
 * Rainbow Preschool – Instagram-to-Gallery Loader
 * Injects synced Instagram post images directly into the existing Gallery section
 * (Home page #gallery-grid and Gallery page #events-gallery-grid) — no separate section.
 * Also activates the footer Instagram icon link when a profile URL is configured.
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
        <button id="ig-modal-close" type="button" aria-label="Close post preview"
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
                <p id="ig-modal-user" class="font-bold text-stone-800 text-sm">Rainbow Preschool</p>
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

  function createGalleryCard(post, idx, baseClasses) {
    const div = document.createElement('div');
    div.className = `relative rounded-xl overflow-hidden group shadow-md cursor-pointer ${baseClasses}`;
    div.setAttribute('data-ig-gallery-item', 'true');
    div.onclick = () => window.openInstagramModal(idx);

    const mediaUrl = safeHttpUrl(post.mediaUrl);
    const thumbUrl = safeHttpUrl(post.thumbnailUrl);
    const altText = (post.caption || 'Rainbow Preschool moment').slice(0, 100);

    let mediaHtml = '';
    if (post.mediaType === 'VIDEO' && !thumbUrl && mediaUrl) {
      mediaHtml = `<video src="${escapeHtml(mediaUrl)}" muted playsinline preload="metadata"
        class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 block"></video>`;
    } else {
      const displayImg = thumbUrl && post.mediaType === 'VIDEO' ? thumbUrl : mediaUrl;
      mediaHtml = `<img src="${escapeHtml(displayImg)}" alt="${escapeHtml(altText)}" loading="lazy"
        class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 block"
        onerror="this.src='assets/pic1.jpeg'; this.onerror=null;" />`;
    }

    const playBadge = post.mediaType === 'VIDEO'
      ? `<span class="absolute top-3 right-3 bg-black/60 text-white rounded-full p-1.5 flex items-center justify-center pointer-events-none" title="Video">
          <span class="material-symbols-outlined text-base">play_arrow</span>
        </span>`
      : '';

    div.innerHTML = `${mediaHtml}${playBadge}`;
    return div;
  }

  function injectIntoHomeGallery(posts) {
    const grid = document.getElementById('gallery-grid');
    if (!grid || !posts.length) return;

    // Remove any previously injected IG items if re-run
    grid.querySelectorAll('[data-ig-gallery-item]').forEach(el => el.remove());

    const existingItems = Array.from(grid.children);
    const targetCount = existingItems.length || 8; // Preserve exact 4x2 masonry balance (8 items)
    const igItems = posts.slice(0, targetCount).map((post, idx) => createGalleryCard(post, idx, ''));
    const keepStatic = existingItems.slice(0, Math.max(0, targetCount - igItems.length));
    const combined = [...igItems, ...keepStatic];

    grid.innerHTML = '';
    combined.forEach((el, index) => {
      // Re-apply the exact home gallery masonry pattern (every 4 items = perfect 4x2 rectangle)
      el.classList.remove('col-span-2', 'row-span-2', 'h-[400px]', 'md:h-[528px]', 'h-48', 'md:h-64');
      if (index % 4 === 0) {
        el.classList.add('col-span-2', 'row-span-2', 'h-[400px]', 'md:h-[528px]');
      } else if (index % 4 === 3) {
        el.classList.add('col-span-2', 'h-48', 'md:h-64');
      } else {
        el.classList.add('h-48', 'md:h-64');
      }
      grid.appendChild(el);
    });
  }

  function injectIntoEventsGallery(posts) {
    const grid = document.getElementById('events-gallery-grid');
    if (!grid || !posts.length) return;

    grid.querySelectorAll('[data-ig-gallery-item]').forEach(el => el.remove());

    const fragment = document.createDocumentFragment();
    posts.forEach((post, idx) => {
      fragment.appendChild(createGalleryCard(post, idx, 'h-48 md:h-64'));
    });
    grid.prepend(fragment);
  }

  async function initInstagramGallery() {
    if (typeof fetchInstagramFeed !== 'function') return;

    try {
      const res = await fetchInstagramFeed();
      if (!res || !res.success || !res.data || !res.data.enabled) return;

      const data = res.data;
      const safeProfile = safeHttpUrl(data.profileUrl);
      if (safeProfile) {
        updateFooterInstagramLink(safeProfile);
      }

      const posts = Array.isArray(data.posts)
        ? data.posts.filter(p => safeHttpUrl(p.mediaUrl) || safeHttpUrl(p.thumbnailUrl))
        : [];
      if (!posts.length) return;

      activePosts = posts;
      injectIntoHomeGallery(posts);
      injectIntoEventsGallery(posts);
    } catch (err) {
      console.warn('Could not load Instagram posts into gallery:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', initInstagramGallery);
})();
