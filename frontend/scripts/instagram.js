/**
 * Rainbow Preschool – Instagram-to-Gallery Loader
 * Shows synced Instagram post images directly inside the existing Gallery section
 * (Home page #gallery-grid and Gallery page #events-gallery-grid) — no separate section,
 * no captions, and no "View on Instagram" buttons.
 * Uses the SSRF-safe backend media proxy (/api/instagram/image) to avoid Instagram CDN blocks.
 */
(function () {
  'use strict';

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

  function buildProxyUrl(igId, kind = '') {
    if (!igId || typeof API_BASE === 'undefined') return '';
    const params = new URLSearchParams({ id: String(igId) });
    if (kind) params.set('kind', kind);
    return `${API_BASE}/instagram/image?${params.toString()}`;
  }

  function updateFooterInstagramLink(profileUrl) {
    const safeUrl = safeHttpUrl(profileUrl);
    if (!safeUrl) return;
    document.querySelectorAll('[data-instagram-footer-link]').forEach(el => {
      el.href = safeUrl;
      el.classList.remove('hidden');
    });
  }

  function ensureVideoModal() {
    let modal = document.getElementById('ig-video-modal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'ig-video-modal';
    modal.className = 'fixed inset-0 z-[110] bg-black/90 hidden flex items-center justify-center p-4 backdrop-blur-sm';
    modal.innerHTML = `
      <button id="ig-video-modal-close" type="button" aria-label="Close preview"
        class="absolute top-6 right-6 text-white text-4xl hover:scale-110 transition-transform">&times;</button>
      <div id="ig-video-modal-body" class="max-w-full max-h-[90vh] flex items-center justify-center"></div>`;
    document.body.appendChild(modal);

    const closeModal = () => {
      modal.classList.add('hidden');
      const body = document.getElementById('ig-video-modal-body');
      if (body) body.innerHTML = ''; // Stop playback
      document.body.style.overflow = '';
    };

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal.querySelector('#ig-video-modal-close')?.addEventListener('click', closeModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });

    return modal;
  }

  function openMediaPreview(post) {
    const isVideo = post.mediaType === 'VIDEO';
    const directImage = safeHttpUrl(isVideo && post.thumbnailUrl ? post.thumbnailUrl : post.mediaUrl);
    const directVideo = safeHttpUrl(post.mediaUrl);

    if (isVideo && directVideo) {
      const modal = ensureVideoModal();
      const body = document.getElementById('ig-video-modal-body');
      const proxyVideo = buildProxyUrl(post.igId, 'video') || directVideo;
      const poster = buildProxyUrl(post.igId, 'thumb') || directImage;
      body.innerHTML = `<video src="${escapeHtml(proxyVideo)}" poster="${escapeHtml(poster)}" controls autoplay playsinline
        class="max-w-full max-h-[90vh] rounded-lg shadow-2xl"></video>`;
      const videoEl = body.querySelector('video');
      if (videoEl && directVideo !== proxyVideo) {
        videoEl.addEventListener('error', () => {
          videoEl.src = directVideo;
        }, { once: true });
      }
      modal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
      return;
    }

    const previewImg = buildProxyUrl(post.igId) || directImage;
    if (previewImg && typeof window.openGalleryModal === 'function') {
      window.openGalleryModal(previewImg);
      // If the proxy fails inside the modal, fall back to the direct URL
      const modalImg = document.getElementById('modal-img');
      if (modalImg && directImage && directImage !== previewImg) {
        modalImg.onerror = () => {
          modalImg.onerror = null;
          modalImg.src = directImage;
        };
      }
    }
  }

  function createGalleryCard(post, baseClasses) {
    const div = document.createElement('div');
    div.className = `relative rounded-xl overflow-hidden group shadow-md cursor-pointer bg-stone-100 ${baseClasses}`;
    div.setAttribute('data-ig-gallery-item', 'true');
    div.addEventListener('click', () => openMediaPreview(post));

    const isVideo = post.mediaType === 'VIDEO';
    const directThumb = safeHttpUrl(post.thumbnailUrl);
    const directMedia = safeHttpUrl(post.mediaUrl);
    const altText = 'Rainbow Preschool Gallery Image';

    if (isVideo && !directThumb && directMedia) {
      const video = document.createElement('video');
      const proxyVideo = buildProxyUrl(post.igId, 'video') || directMedia;
      video.src = proxyVideo;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.className = 'w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 block';
      if (proxyVideo !== directMedia) {
        video.addEventListener('error', () => {
          video.src = directMedia;
        }, { once: true });
      }
      div.appendChild(video);
    } else {
      const directImg = (isVideo && directThumb) ? directThumb : directMedia;
      const proxyImg = buildProxyUrl(post.igId, isVideo ? 'thumb' : '') || directImg;
      const img = document.createElement('img');
      img.alt = altText;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.className = 'w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 block';

      let step = 0;
      img.addEventListener('error', () => {
        step += 1;
        if (step === 1 && directImg && img.src !== directImg) {
          img.src = directImg;
        } else {
          // Never leave a blank box if an external Instagram image cannot be loaded
          div.remove();
        }
      });
      img.src = proxyImg;
      div.appendChild(img);
    }

    if (isVideo) {
      const badge = document.createElement('span');
      badge.className = 'absolute top-3 right-3 bg-black/60 text-white rounded-full p-1.5 flex items-center justify-center pointer-events-none';
      badge.innerHTML = '<span class="material-symbols-outlined text-base">play_arrow</span>';
      div.appendChild(badge);
    }

    return div;
  }

  function injectIntoHomeGallery(posts) {
    const grid = document.getElementById('gallery-grid');
    if (!grid || !posts.length) return;

    grid.querySelectorAll('[data-ig-gallery-item]').forEach(el => el.remove());

    const existingItems = Array.from(grid.children);
    const targetCount = existingItems.length || 8;
    const igItems = posts.slice(0, targetCount).map(post => createGalleryCard(post, ''));
    const keepStatic = existingItems.slice(0, Math.max(0, targetCount - igItems.length));
    const combined = [...igItems, ...keepStatic];

    grid.innerHTML = '';
    combined.forEach((el, index) => {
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
    posts.forEach(post => {
      fragment.appendChild(createGalleryCard(post, 'h-48 md:h-64'));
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

      injectIntoHomeGallery(posts);
      injectIntoEventsGallery(posts);
    } catch (err) {
      console.warn('Could not load Instagram posts into gallery:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', initInstagramGallery);
})();
