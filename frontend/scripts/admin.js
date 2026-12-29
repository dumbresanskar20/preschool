// Admin logic
document.addEventListener('DOMContentLoaded', () => {
  if(getAdminToken()) {
    adminFetch('/auth/verify').then(res => {
      if(res.success) { showDashboard(); }
      else { localStorage.removeItem('adminToken'); }
    });
  }

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = document.getElementById('login-user').value;
    const p = document.getElementById('login-pass').value;
    const res = await adminLogin(u, p);
    if(res.success) {
      localStorage.setItem('adminToken', res.token);
      document.getElementById('login-err').classList.add('hidden');
      showDashboard();
    } else {
      document.getElementById('login-err').classList.remove('hidden');
    }
  });

  // Forms
  document.getElementById('form-program').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('prog-id').value;
    const data = {
      title: document.getElementById('prog-title').value,
      ageGroup: document.getElementById('prog-age').value,
      description: document.getElementById('prog-desc').value
    };
    if (id) await adminFetch(`/program/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await adminFetch('/program', { method: 'POST', body: JSON.stringify(data) });
    e.target.reset(); document.getElementById('prog-id').value = '';
    document.getElementById('prog-form-container').classList.add('hidden');
    loadProgramsList();
  });

  document.getElementById('form-announcement').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('ann-id').value;
    const data = {
      title: document.getElementById('ann-title').value,
      description: document.getElementById('ann-desc').value
    };
    if (id) await adminFetch(`/announcement/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    else await adminFetch('/announcement', { method: 'POST', body: JSON.stringify(data) });
    e.target.reset(); document.getElementById('ann-id').value = '';
    document.getElementById('ann-form-container').classList.add('hidden');
    loadAnnouncementsList();
  });

  document.getElementById('form-content').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
      aboutText: document.getElementById('cont-about').value,
      contactEmail: document.getElementById('cont-email').value,
      phoneNumber: document.getElementById('cont-phone').value,
      address: document.getElementById('cont-address').value,
      schoolTimings: document.getElementById('cont-timings').value
    };
    await adminFetch('/content', { method: 'PUT', body: JSON.stringify(data) });
    alert('Content updated successfully.');
  });

  document.getElementById('form-gallery').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const fileInp = document.getElementById('gal-file');
    const urlInp = document.getElementById('gal-url');
    const altInp = document.getElementById('gal-alt');
    
    let imageUrl = urlInp.value;
    btn.disabled = true;
    btn.textContent = 'Processing...';

    try {
      // If file is selected, upload it first
      if (fileInp.files.length > 0) {
        btn.textContent = 'Uploading Image...';
        const formData = new FormData();
        formData.append('image', fileInp.files[0]);
        
        const uploadRes = await fetch(`${API_BASE}/upload`, {
          method: 'POST',
          headers: { 'x-admin-token': getAdminToken() },
          body: formData
        }).then(r => r.json());

        if (uploadRes.success) {
          imageUrl = uploadRes.url;
        } else {
          throw new Error(uploadRes.message || 'Upload failed');
        }
      }

      if (!imageUrl) {
        throw new Error('Please select a file or enter an image URL.');
      }

      btn.textContent = 'Saving to Database...';
      const data = { imageUrl, altText: altInp.value };
      const res = await adminFetch('/gallery', { method: 'POST', body: JSON.stringify(data) });
      
      if (res.success) {
        alert('Gallery updated successfully!');
        e.target.reset();
        document.getElementById('gal-form-container').classList.add('hidden');
        loadGalleryList();
      } else {
        throw new Error(res.message || 'Failed to save to gallery');
      }
    } catch (err) {
      console.error('Gallery Error:', err);
      alert('Error: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Add to Gallery';
    }
  });

  // Instagram Mode radio switcher
  document.querySelectorAll('input[name="ig-mode"]').forEach(radio => {
    radio.addEventListener('change', () => setInstagramMode(radio.value));
  });

  // Instagram Settings Form
  const igForm = document.getElementById('form-instagram');
  if (igForm) {
    igForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveInstagramSettings();
    });
  }

  // Instagram Pin Post URL Form
  const igPinForm = document.getElementById('form-ig-pin');
  if (igPinForm) {
    igPinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const urlInput = document.getElementById('ig-pin-url');
      const captionInput = document.getElementById('ig-pin-caption');
      const btn = igPinForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const res = await adminFetch('/instagram/posts/pin', {
          method: 'POST',
          body: JSON.stringify({
            url: urlInput.value.trim(),
            caption: captionInput.value.trim()
          })
        });
        if (res.success) {
          urlInput.value = '';
          captionInput.value = '';
          showIgAlert(res.message || 'Post pinned!', 'success');
          if (res.data?.settings) renderPinnedPostsList(res.data.settings.pinnedPostUrls || []);
        } else {
          showIgAlert(res.message || 'Could not add post URL.', 'error');
        }
      } catch (err) {
        showIgAlert(err.message || 'Network error.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }
});

function showDashboard() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('dashboard-view').classList.remove('hidden');
  showTab('dashboard');
}

function logout() {
  localStorage.removeItem('adminToken');
  location.reload();
}

window.showTab = function(tabId) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
  document.getElementById('tab-' + tabId).classList.remove('hidden');
  
  if (tabId === 'dashboard') loadStats();
  if (tabId === 'registrations') loadRegistrations();
  if (tabId === 'reviews') loadReviewsList();
  if (tabId === 'programs') loadProgramsList();
  if (tabId === 'announcements') loadAnnouncementsList();
  if (tabId === 'messages') loadMessagesList();
  if (tabId === 'gallery') loadGalleryList();
  if (tabId === 'instagram') loadInstagramSettings();
  if (tabId === 'content') loadContentData();
};

async function loadStats() {
  // Set today's date
  const dateEl = document.getElementById('dash-date');
  if (dateEl) dateEl.textContent = new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const [reg, rev, prog, msg] = await Promise.all([
    adminFetch('/registration'),
    adminFetch('/review/all'),
    fetchPrograms(),
    adminFetch('/contact')
  ]);

  // Stat counters
  if (reg.success) document.getElementById('stat-reg').textContent = reg.data.length;
  if (rev.success) document.getElementById('stat-rev').textContent = rev.data.length;
  if (prog.success) document.getElementById('stat-prog').textContent = prog.data.length;

  // Recent Registrations (last 5)
  const regEl = document.getElementById('dash-recent-reg');
  if (regEl && reg.success) {
    const recent = reg.data.slice(0, 5);
    regEl.innerHTML = recent.length ? recent.map(r => `
      <div class="flex items-center justify-between border-b pb-2">
        <div>
          <p class="font-semibold text-gray-700">${r.parentName}</p>
          <p class="text-xs text-gray-400">${r.phone} &bull; Age: ${r.childAge}</p>
        </div>
        <span class="text-xs text-gray-400 whitespace-nowrap ml-2">${new Date(r.createdAt).toLocaleDateString('en-IN')}</span>
      </div>`).join('') : '<p class="text-center py-4 opacity-50">No registrations yet.</p>';
  }

  // Recent Reviews (last 5)
  const revEl = document.getElementById('dash-recent-rev');
  if (revEl && rev.success) {
    const recent = rev.data.slice(0, 5);
    revEl.innerHTML = recent.length ? recent.map(r => `
      <div class="flex items-center justify-between border-b pb-2">
        <div class="flex-1 min-w-0">
          <p class="font-semibold text-gray-700">${r.parentName} <span class="text-orange-400 font-normal">${'★'.repeat(r.rating)}</span></p>
          <p class="text-xs text-gray-400 truncate">${r.reviewText.substring(0, 60)}...</p>
        </div>
        <span class="text-xs text-gray-400 whitespace-nowrap ml-2">${new Date(r.createdAt).toLocaleDateString('en-IN')}</span>
      </div>`).join('') : '<p class="text-center py-4 opacity-50">No reviews yet.</p>';
  }

  // Recent Messages (last 5)
  const msgEl = document.getElementById('dash-recent-msg');
  if (msgEl && msg.success) {
    const recent = msg.data.slice(0, 5);
    msgEl.innerHTML = recent.length ? recent.map(m => `
      <div class="flex items-start justify-between border-b pb-3">
        <div class="flex-1 min-w-0">
          <p class="font-semibold text-gray-700">${m.name} <span class="text-gray-400 font-normal text-xs">&lt;${m.email}&gt;</span></p>
          <p class="text-xs text-gray-400 mt-1 truncate">${m.message.substring(0, 80)}...</p>
        </div>
        <span class="text-xs text-gray-400 whitespace-nowrap ml-4">${new Date(m.createdAt).toLocaleDateString('en-IN')}</span>
      </div>`).join('') : '<p class="text-center py-4 opacity-50">No messages yet.</p>';
  }
}

async function loadRegistrations() {
  const res = await adminFetch('/registration');
  if(!res.success) return;
  const tbody = document.getElementById('list-registrations');
  tbody.innerHTML = res.data.map(r => `
    <tr class="border-b"><td class="p-4">${new Date(r.createdAt).toLocaleDateString()}</td><td class="p-4 font-bold">${r.parentName}</td><td class="p-4"><a href="mailto:${r.email}" class="text-blue-500 hover:underline">${r.email || 'N/A'}</a></td><td class="p-4">${r.childAge}</td><td class="p-4">${r.phone}</td><td class="p-4">${r.inquiryType}</td><td class="p-4 text-sm">${r.message}</td>
    <td class="p-4"><button onclick="deleteItem('/registration/${r._id}', loadRegistrations)" class="text-red-500 hover:underline">Delete</button></td></tr>
  `).join('');
}

async function loadReviewsList() {
  const res = await adminFetch('/review/all');
  if(!res.success) return;
  const tbody = document.getElementById('list-reviews');
  tbody.innerHTML = res.data.map(r => `
    <tr class="border-b">
      <td class="p-4">${new Date(r.createdAt).toLocaleDateString()}</td>
      <td class="p-4 font-bold">${r.parentName}</td>
      <td class="p-4"><a href="mailto:${r.email}" class="text-blue-500 hover:underline">${r.email || 'N/A'}</a></td>
      <td class="p-4">${r.rating}/5</td>
      <td class="p-4 text-sm max-w-xs truncate">${r.reviewText}</td>
      <td class="p-4">
        <button onclick="deleteItem('/review/${r._id}', loadReviewsList)" class="text-red-500 hover:underline font-bold">Delete</button>
      </td>
    </tr>
  `).join('');
}

window.toggleReview = async function(id, isApproved) {
  await adminFetch(`/review/${id}`, { method: 'PUT', body: JSON.stringify({ isApproved }) });
  loadReviewsList();
};

async function loadProgramsList() {
  const res = await fetchPrograms();
  if(!res.success) return;
  const tbody = document.getElementById('list-programs');
  tbody.innerHTML = res.data.map(p => {
    const escTitle = p.title.replace(/'/g, "\\'");
    const escAge = p.ageGroup.replace(/'/g, "\\'");
    const escDesc = p.description.replace(/'/g, "\\'").replace(/\n/g, '\\n');
    return `
    <tr class="border-b"><td class="p-4 font-bold">${p.title}</td><td class="p-4">${p.ageGroup}</td><td class="p-4 text-sm">${p.description}</td>
    <td class="p-4">
      <button onclick="editProgram('${p._id}', '${escTitle}', '${escAge}', '${escDesc}')" class="text-blue-500 hover:underline mr-2">Edit</button>
      <button onclick="deleteItem('/program/${p._id}', loadProgramsList)" class="text-red-500 hover:underline">Delete</button>
    </td></tr>`;
  }).join('');
}

async function loadAnnouncementsList() {
  const res = await fetchAnnouncements();
  if(!res.success) return;
  const tbody = document.getElementById('list-announcements');
  tbody.innerHTML = res.data.map(a => {
    const escTitle = a.title.replace(/'/g, "\\'");
    const escDesc = a.description.replace(/'/g, "\\'").replace(/\n/g, '\\n');
    return `
    <tr class="border-b"><td class="p-4">${new Date(a.date).toLocaleDateString()}</td><td class="p-4 font-bold">${a.title}</td><td class="p-4 text-sm">${a.description}</td>
    <td class="p-4">
      <button onclick="editAnnouncement('${a._id}', '${escTitle}', '${escDesc}')" class="text-blue-500 hover:underline mr-2">Edit</button>
      <button onclick="deleteItem('/announcement/${a._id}', loadAnnouncementsList)" class="text-red-500 hover:underline">Delete</button>
    </td></tr>`;
  }).join('');
}

async function loadMessagesList() {
  const res = await adminFetch('/contact');
  if(!res.success) return;
  const tbody = document.getElementById('list-messages');
  tbody.innerHTML = res.data.map(m => `
    <tr class="border-b"><td class="p-4">${new Date(m.createdAt).toLocaleDateString()}</td><td class="p-4 font-bold">${m.name}</td><td class="p-4"><a href="mailto:${m.email}" class="text-blue-500 hover:underline">${m.email}</a></td><td class="p-4 text-sm">${m.message}</td>
    <td class="p-4"><button onclick="deleteItem('/contact/${m._id}', loadMessagesList)" class="text-red-500 hover:underline">Delete</button></td></tr>
  `).join('');
}

async function loadContentData() {
  const res = await fetchContent();
  if(!res.success) return;
  const c = res.data;
  document.getElementById('cont-about').value = c.aboutText || '';
  document.getElementById('cont-email').value = c.contactEmail || '';
  document.getElementById('cont-phone').value = c.phoneNumber || '';
  document.getElementById('cont-address').value = c.address || '';
  document.getElementById('cont-timings').value = c.schoolTimings || '';
}

async function loadGalleryList() {
  const res = await fetchGallery();
  if(!res.success) return;
  const container = document.getElementById('list-gallery');
  container.innerHTML = res.data.map((img, index) => {
    const isLocal = img.imageUrl.startsWith('/uploads');
    const imageBase = (typeof RENDER_API !== 'undefined') ? RENDER_API.replace('/api', '') : API_BASE.replace('/api', '');
    const finalUrl = isLocal ? `${imageBase}${img.imageUrl}` : img.imageUrl;
    return `
    <div data-id="${img._id}" class="relative group border rounded-lg overflow-hidden h-40 cursor-move bg-white shadow-sm">
      <img src="${finalUrl}" class="w-full h-full object-cover pointer-events-none">
      <div class="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
        <div class="flex gap-2">
          <button onclick="moveGalleryItem('${img._id}', -1)" class="bg-blue-600 text-white p-1 rounded hover:bg-blue-700" title="Move Up">
            <span class="material-symbols-outlined text-sm">arrow_upward</span>
          </button>
          <button onclick="moveGalleryItem('${img._id}', 1)" class="bg-blue-600 text-white p-1 rounded hover:bg-blue-700" title="Move Down">
            <span class="material-symbols-outlined text-sm">arrow_downward</span>
          </button>
        </div>
        <button onclick="deleteItem('/gallery/${img._id}', loadGalleryList)" class="bg-white text-red-600 px-3 py-1 rounded text-sm font-bold hover:bg-red-50">Delete</button>
      </div>
      <div class="absolute bottom-0 left-0 right-0 bg-white/90 p-1 text-[10px] truncate pointer-events-none">${img.altText}</div>
    </div>
  `;
  }).join('');

  // Initialize Sortable
  new Sortable(container, {
    animation: 150,
    ghostClass: 'opacity-50',
    onEnd: async function() {
      const orderings = Array.from(container.children).map((el, idx) => ({
        id: el.getAttribute('data-id'),
        order: idx
      }));
      
      await adminFetch('/gallery/order', {
        method: 'PUT',
        body: JSON.stringify({ orderings })
      });
    }
  });
}

window.moveGalleryItem = async function(id, direction) {
  const res = await fetchGallery();
  if (!res.success) return;
  
  let items = res.data;
  const index = items.findIndex(item => item._id === id);
  if (index === -1) return;
  
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= items.length) return;
  
  // Swap items
  [items[index], items[newIndex]] = [items[newIndex], items[index]];
  
  // Create ordering array for backend
  const orderings = items.map((item, idx) => ({ id: item._id, order: idx }));
  
  const saveRes = await adminFetch('/gallery/order', {
    method: 'PUT',
    body: JSON.stringify({ orderings })
  });
  
  if (saveRes.success) {
    loadGalleryList();
  }
};

window.deleteItem = async function(endpoint, callback) {
  if(!confirm('Are you sure you want to delete this item?')) return;
  await adminFetch(endpoint, { method: 'DELETE' });
  callback();
};

window.editProgram = function(id, title, ageGroup, description) {
  document.getElementById('prog-id').value = id;
  document.getElementById('prog-title').value = title;
  document.getElementById('prog-age').value = ageGroup;
  document.getElementById('prog-desc').value = description;
  document.getElementById('prog-form-container').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.editAnnouncement = function(id, title, description) {
  document.getElementById('ann-id').value = id;
  document.getElementById('ann-title').value = title;
  document.getElementById('ann-desc').value = description;
  document.getElementById('ann-form-container').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

// ── Instagram Integration Management ──────────────────────────
const igClearFlags = { apiToken: false, feedApiKey: false };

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

function showIgAlert(message, type = 'info') {
  const el = document.getElementById('ig-alert');
  if (!el) return;
  const styles = {
    success: 'bg-green-50 text-green-800 border-green-200',
    error:   'bg-red-50 text-red-700 border-red-200',
    info:    'bg-blue-50 text-blue-800 border-blue-200'
  };
  el.className = `mb-5 p-4 rounded-xl text-sm font-medium border ${styles[type] || styles.info}`;
  el.textContent = message;
  el.classList.remove('hidden');
}

function setInstagramMode(mode) {
  document.querySelectorAll('.ig-mode-fields').forEach(el => el.classList.add('hidden'));
  const target = document.getElementById('ig-fields-' + mode);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('input[name="ig-mode"]').forEach(radio => {
    const card = radio.closest('.ig-mode-card');
    if (radio.value === mode) {
      radio.checked = true;
      card?.classList.add('border-pink-500', 'bg-pink-50/40');
      card?.classList.remove('border-gray-200');
    } else {
      card?.classList.remove('border-pink-500', 'bg-pink-50/40');
      card?.classList.add('border-gray-200');
    }
  });
}

window.toggleSecretInput = function(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const icon = btn.querySelector('.material-symbols-outlined');
  if (inp.type === 'password') {
    inp.type = 'text';
    if (icon) icon.textContent = 'visibility_off';
  } else {
    inp.type = 'password';
    if (icon) icon.textContent = 'visibility';
  }
};

window.markClearSecret = function(field) {
  if (field === 'apiToken') {
    igClearFlags.apiToken = true;
    document.getElementById('ig-token-saved-note')?.classList.add('hidden');
    document.getElementById('ig-api-token').value = '';
    showIgAlert('Saved access token marked for removal. Click "Save & Connect Account" to apply.', 'info');
  } else if (field === 'feedApiKey') {
    igClearFlags.feedApiKey = true;
    document.getElementById('ig-feed-key-saved-note')?.classList.add('hidden');
    document.getElementById('ig-feed-api-key').value = '';
    showIgAlert('Saved Feed API key marked for removal. Click "Save & Connect Account" to apply.', 'info');
  }
};

function renderInstagramState(settings, posts = []) {
  if (!settings) return;
  igClearFlags.apiToken = false;
  igClearFlags.feedApiKey = false;

  // Status card
  const accEl = document.getElementById('ig-status-account');
  const badgeEl = document.getElementById('ig-status-badge');
  const metaEl = document.getElementById('ig-status-meta');
  const linkEl = document.getElementById('ig-status-link');
  const errEl = document.getElementById('ig-status-error');

  accEl.textContent = settings.username ? `@${settings.username}` : (settings.profileUrl ? 'Profile Connected' : 'Not connected');

  const modeLabels = {
    api: 'API Token',
    feed_url: 'Feed URL',
    profile_url: 'Profile URL'
  };

  if (!settings.enabled) {
    badgeEl.textContent = 'Hidden / Disabled';
    badgeEl.className = 'text-xs px-2.5 py-0.5 rounded-full font-semibold bg-gray-100 text-gray-600';
  } else if (settings.syncStatus === 'ok') {
    badgeEl.textContent = `Connected (${modeLabels[settings.connectionType] || settings.connectionType})`;
    badgeEl.className = 'text-xs px-2.5 py-0.5 rounded-full font-semibold bg-green-100 text-green-700';
  } else if (settings.syncStatus === 'error') {
    badgeEl.textContent = 'Sync Error';
    badgeEl.className = 'text-xs px-2.5 py-0.5 rounded-full font-semibold bg-red-100 text-red-700';
  } else {
    badgeEl.textContent = 'Pending Sync';
    badgeEl.className = 'text-xs px-2.5 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-700';
  }

  const lastSyncStr = settings.lastSyncedAt
    ? new Date(settings.lastSyncedAt).toLocaleString('en-IN')
    : 'Never synced';
  metaEl.textContent = `Mode: ${modeLabels[settings.connectionType] || settings.connectionType} • Last synced: ${lastSyncStr} • Cached posts: ${posts.length}`;

  const safeProfile = safeHttpUrl(settings.profileUrl);
  if (safeProfile) {
    linkEl.href = safeProfile;
    linkEl.classList.remove('hidden');
  } else {
    linkEl.classList.add('hidden');
  }

  if (settings.lastError) {
    errEl.textContent = `Last error: ${settings.lastError}`;
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
  }

  // Form fields
  document.getElementById('ig-enabled').checked = Boolean(settings.enabled);
  setInstagramMode(settings.connectionType || 'profile_url');

  document.getElementById('ig-api-token').value = '';
  document.getElementById('ig-feed-api-key').value = '';
  document.getElementById('ig-user-id').value = settings.igUserId || '';
  document.getElementById('ig-feed-url').value = settings.feedUrl || '';
  document.getElementById('ig-profile-url').value = settings.profileUrl || '';
  document.getElementById('ig-api-profile-url').value = settings.profileUrl || '';
  document.getElementById('ig-feed-profile-url').value = settings.profileUrl || '';
  document.getElementById('ig-title').value = settings.sectionTitle || 'Follow Us on Instagram';
  document.getElementById('ig-subtitle').value = settings.sectionSubtitle || '';
  document.getElementById('ig-limit').value = settings.displayLimit || 8;
  document.getElementById('ig-interval').value = settings.syncIntervalMinutes || 15;

  const tokenNote = document.getElementById('ig-token-saved-note');
  if (settings.hasApiToken) {
    document.getElementById('ig-token-preview').textContent = settings.apiTokenPreview;
    tokenNote.classList.remove('hidden');
  } else {
    tokenNote.classList.add('hidden');
  }

  const feedKeyNote = document.getElementById('ig-feed-key-saved-note');
  if (settings.hasFeedApiKey) {
    document.getElementById('ig-feed-key-preview').textContent = settings.feedApiKeyPreview;
    feedKeyNote.classList.remove('hidden');
  } else {
    feedKeyNote.classList.add('hidden');
  }

  renderPinnedPostsList(settings.pinnedPostUrls || []);
  renderIgPostsPreview(posts);
}

function renderPinnedPostsList(pins) {
  const listEl = document.getElementById('ig-pinned-list');
  if (!listEl) return;
  if (!pins.length) {
    listEl.innerHTML = '<p class="text-xs text-gray-400">No pinned post URLs added yet.</p>';
    return;
  }
  listEl.innerHTML = pins.map(p => {
    const href = safeHttpUrl(p.url);
    return `
      <div class="flex items-center justify-between gap-3 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
        <div class="min-w-0 flex-1">
          <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="text-pink-600 hover:underline font-medium text-xs truncate block">${escapeHtml(p.url)}</a>
          ${p.caption ? `<p class="text-xs text-gray-500 truncate">${escapeHtml(p.caption)}</p>` : ''}
        </div>
        <button type="button" onclick="removePinnedIgPost('${escapeHtml(p._id)}')" class="text-red-500 hover:text-red-700 text-xs font-bold shrink-0">Remove</button>
      </div>`;
  }).join('');
}

function renderIgPostsPreview(posts) {
  const grid = document.getElementById('ig-posts-preview');
  const countEl = document.getElementById('ig-posts-count');
  if (!grid) return;
  if (countEl) countEl.textContent = `${posts.length} post${posts.length === 1 ? '' : 's'} cached`;

  if (!posts.length) {
    grid.innerHTML = '<p class="col-span-full text-center text-sm text-gray-400 py-6">No synced posts yet. Connect an API key/token or Feed URL and click "Sync Now".</p>';
    return;
  }

  grid.innerHTML = posts.map(post => {
    const isVideo = post.mediaType === 'VIDEO';
    const directSrc = safeHttpUrl(isVideo && post.thumbnailUrl ? post.thumbnailUrl : post.mediaUrl);
    const proxyParams = new URLSearchParams({ id: String(post.igId || '') });
    if (isVideo) proxyParams.set('kind', 'thumb');
    const proxySrc = post.igId ? `${API_BASE}/instagram/image?${proxyParams.toString()}` : directSrc;
    const badge = isVideo
      ? '<span class="absolute top-2 right-2 bg-black/70 text-white text-[10px] px-2 py-0.5 rounded-full">VIDEO</span>'
      : post.mediaType === 'CAROUSEL_ALBUM'
        ? '<span class="absolute top-2 right-2 bg-black/70 text-white text-[10px] px-2 py-0.5 rounded-full">ALBUM</span>'
        : '';
    return `
      <div class="group relative block rounded-xl overflow-hidden border border-gray-200 bg-gray-100 aspect-square hover:shadow-md transition">
        <img src="${escapeHtml(proxySrc)}" data-fallback="${escapeHtml(directSrc)}" alt="Instagram post"
          referrerpolicy="no-referrer"
          onerror="if(!this.dataset.retried && this.dataset.fallback){this.dataset.retried='1';this.src=this.dataset.fallback;}else{this.classList.add('hidden');this.nextElementSibling?.classList.remove('hidden');}"
          class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" loading="lazy">
        <div class="hidden w-full h-full flex flex-col items-center justify-center text-gray-400 text-xs p-3 text-center">
          <span class="material-symbols-outlined text-3xl mb-1">broken_image</span>
          <span>Image unavailable — click Sync Now</span>
        </div>
        ${badge}
      </div>`;
  }).join('');
}

async function loadInstagramSettings() {
  try {
    const res = await adminFetch('/instagram/settings');
    if (res.success && res.data) {
      renderInstagramState(res.data.settings, res.data.posts || []);
    } else {
      showIgAlert(res.message || 'Failed to load Instagram settings.', 'error');
    }
  } catch (err) {
    showIgAlert('Could not load Instagram settings: ' + err.message, 'error');
  }
}

async function saveInstagramSettings() {
  const btn = document.getElementById('ig-save-btn');
  const selectedMode = document.querySelector('input[name="ig-mode"]:checked')?.value || 'profile_url';

  let profileUrl = '';
  if (selectedMode === 'api') profileUrl = document.getElementById('ig-api-profile-url').value.trim();
  else if (selectedMode === 'feed_url') profileUrl = document.getElementById('ig-feed-profile-url').value.trim();
  else profileUrl = document.getElementById('ig-profile-url').value.trim();

  const payload = {
    enabled: document.getElementById('ig-enabled').checked,
    connectionType: selectedMode,
    profileUrl,
    apiToken: document.getElementById('ig-api-token').value.trim(),
    clearApiToken: igClearFlags.apiToken,
    igUserId: document.getElementById('ig-user-id').value.trim(),
    feedUrl: document.getElementById('ig-feed-url').value.trim(),
    feedApiKey: document.getElementById('ig-feed-api-key').value.trim(),
    clearFeedApiKey: igClearFlags.feedApiKey,
    sectionTitle: document.getElementById('ig-title').value.trim() || 'Follow Us on Instagram',
    sectionSubtitle: document.getElementById('ig-subtitle').value.trim(),
    displayLimit: Number(document.getElementById('ig-limit').value) || 8,
    syncIntervalMinutes: Number(document.getElementById('ig-interval').value) || 15,
    syncNow: true
  };

  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = 'Saving & Connecting...';
  try {
    const res = await adminFetch('/instagram/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    if (res.data?.settings) {
      renderInstagramState(res.data.settings, res.data.posts || []);
    }
    showIgAlert(res.message || (res.success ? 'Instagram connected!' : 'Failed to connect.'), res.success ? 'success' : 'error');
  } catch (err) {
    showIgAlert('Error saving Instagram settings: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

window.syncInstagramNow = async function() {
  const btn = document.getElementById('ig-sync-btn');
  if (!btn) return;
  btn.disabled = true;
  btn.innerHTML = '<span class="material-symbols-outlined text-base animate-spin">sync</span> Syncing...';
  try {
    const res = await adminFetch('/instagram/sync', { method: 'POST' });
    if (res.data?.settings) {
      renderInstagramState(res.data.settings, res.data.posts || []);
    }
    showIgAlert(res.message || (res.success ? 'Sync complete!' : 'Sync failed.'), res.success ? 'success' : 'error');
  } catch (err) {
    showIgAlert('Sync error: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span class="material-symbols-outlined text-base">sync</span> Sync Now';
  }
};

window.removePinnedIgPost = async function(pinId) {
  if (!confirm('Remove this pinned Instagram post?')) return;
  try {
    const res = await adminFetch(`/instagram/posts/pin/${encodeURIComponent(pinId)}`, { method: 'DELETE' });
    if (res.success && res.data?.settings) {
      renderPinnedPostsList(res.data.settings.pinnedPostUrls || []);
      showIgAlert('Pinned post removed.', 'success');
    } else {
      showIgAlert(res.message || 'Could not remove pinned post.', 'error');
    }
  } catch (err) {
    showIgAlert('Error: ' + err.message, 'error');
  }
};

window.disconnectInstagram = async function() {
  if (!confirm('Disconnect the current Instagram account and clear all saved tokens & cached posts?')) return;
  try {
    const res = await adminFetch('/instagram/disconnect', { method: 'POST' });
    if (res.success && res.data?.settings) {
      renderInstagramState(res.data.settings, []);
      showIgAlert(res.message || 'Instagram account disconnected.', 'info');
    } else {
      showIgAlert(res.message || 'Could not disconnect account.', 'error');
    }
  } catch (err) {
    showIgAlert('Error: ' + err.message, 'error');
  }
};
