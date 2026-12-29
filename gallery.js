/* Photos de la collection : vues d'ensemble, vitrines, étagères, pièces de la maison.
   Fichiers dans le bucket privé collection-photos (<user>/gallery/<id>.jpg + miniature <id>_t.jpg),
   infos dans la table collection_photos. Accueil : bandeau de photos ; « Tout voir » : galerie plein écran. */
(function () {
  'use strict';
  const BUCKET = 'collection-photos';
  const ROOMS = ['Salon', 'Bureau', 'Chambre', 'Chambre d\'enfant', 'Couloir', 'Vitrine', 'Bibliothèque', 'Grenier', 'Garage'];
  let photos = [], loaded = false, loading = null, roomFilter = '';
  const urls = new Map();
  const esc = (v) => escapeHtml(v == null ? '' : String(v));
  const $ = (sel, root = document) => root.querySelector(sel);
  const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const thumbPath = (p) => p.path.replace(/\.jpg$/, '_t.jpg');
  // Les sets peuvent ne pas être chargés si on n'est pas encore passé par Collection : on les charge ici.
  let mySets = null;
  const setsList = () => (typeof allSets !== 'undefined' && allSets.length ? allSets : mySets || []);
  async function ensureSets() {
    if (setsList().length) return;
    const { data } = await sb.from('owned_sets').select('*').order('name');
    mySets = data || [];
  }
  const setName = (id) => { const s = setsList().find((x) => x.id === id); return s ? s.name : null; };

  async function load(force = false) {
    if (!currentUser) return [];
    if (loaded && !force) return photos;
    loading = loading || (async () => {
      const { data, error } = await sb.from('collection_photos').select('*').order('is_cover', { ascending: false }).order('taken_on', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
      loading = null;
      if (error) throw error;
      photos = data || []; loaded = true;
      return photos;
    })();
    return loading;
  }

  // URLs signées par lot (1 h), miniature et grand format.
  async function sign(paths) {
    const need = paths.filter((p) => { const u = urls.get(p); return !u || u.exp < Date.now(); });
    if (need.length) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(need, 3600);
      if (!error) (data || []).forEach((d) => d.signedUrl && urls.set(d.path, { url: d.signedUrl, exp: Date.now() + 3500e3 }));
    }
    return (p) => urls.get(p)?.url || '';
  }

  // Décode la photo une seule fois (createImageBitmap, sinon <img>), puis produit grand format et miniature.
  async function decode(file) {
    if (file.type && !/^image\//.test(file.type)) throw Error('Ce fichier n\'est pas une image.');
    if ('createImageBitmap' in window) {
      try { const bmp = await createImageBitmap(file); return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close && bmp.close() }; } catch (_) { /* on essaie avec <img> */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(Error('Format de photo non pris en charge. Choisis une photo JPEG ou PNG.')); i.src = url; });
      if (img.decode) await img.decode().catch(() => {});
      return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
    } catch (e) { URL.revokeObjectURL(url); throw e; }
  }
  function toJpeg(src, w, h, max, quality) {
    const scale = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob((b) => (b ? res({ blob: b, width: c.width, height: c.height, canvas: c }) : rej(Error('Compression de la photo impossible.'))), 'image/jpeg', quality));
  }
  async function prepare(file) {
    const d = await decode(file);
    try {
      const big = await toJpeg(d.src, d.w, d.h, 2000, 0.85);
      const small = await toJpeg(big.canvas, big.width, big.height, 520, 0.8);
      big.canvas.width = big.canvas.height = 0; small.canvas.width = small.canvas.height = 0;
      return { big, small };
    } finally { d.done(); }
  }

  /* ---------- Accueil : bandeau ---------- */
  async function renderStrip() {
    const box = document.getElementById('dashboard-photos');
    if (!box) return;
    try { await load(); } catch (_) { box.hidden = true; return; }
    box.hidden = false;
    const head = `<header class="ph-head"><h3 class="section-highlight">Ma collection en photos</h3>${photos.length ? `<button type="button" class="ph-all" data-ph="all">Tout voir (${photos.length}) ›</button>` : ''}</header>`;
    if (!photos.length) {
      box.innerHTML = `${head}<button type="button" class="ph-empty" data-ph="add"><span class="ph-empty-ic" aria-hidden="true">📷</span><span><b>Montre ta collection</b><small>Une étagère, une vitrine, toute une pièce… ajoute tes plus belles vues.</small></span><em>Ajouter</em></button>`;
      return;
    }
    const list = photos.slice(0, 10);
    const get = await sign(list.map(thumbPath));
    box.innerHTML = `${head}<div class="ph-strip">
      <button type="button" class="ph-tile ph-add" data-ph="add" aria-label="Ajouter une photo"><span>+</span>Ajouter</button>
      ${list.map((p, i) => `<button type="button" class="ph-tile${i === 0 && p.is_cover ? ' is-cover' : ''}" data-open="${p.id}"><img src="${esc(get(thumbPath(p)))}" alt="${esc(p.caption || p.room || 'Photo de la collection')}" loading="lazy">${p.room ? `<em>${esc(p.room)}</em>` : ''}</button>`).join('')}
    </div>`;
  }

  /* ---------- Galerie plein écran ---------- */
  function openGallery() {
    closeLayer('.ph-gallery');
    const ov = document.createElement('div');
    ov.className = 'ph-layer ph-gallery';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Photos de la collection');
    ov.innerHTML = `<header class="ph-gal-top"><button type="button" class="ph-x" data-close aria-label="Fermer">✕</button><div><h2>Photos de la collection</h2><p class="ph-count"></p></div><button type="button" class="btn ph-add-btn" data-ph="add">+ Ajouter</button></header>
      <div class="ph-gal-body"><div class="ph-rooms studio-chips"></div><div class="ph-grid"></div></div>`;
    document.body.append(ov);
    document.documentElement.classList.add('ph-open');
    ov.addEventListener('click', onClick);
    renderGallery();
  }

  async function renderGallery() {
    const ov = $('.ph-gallery'); if (!ov) return;
    await load();
    const rooms = [...new Set(photos.map((p) => p.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    if (roomFilter && !rooms.includes(roomFilter)) roomFilter = '';
    const list = photos.filter((p) => !roomFilter || p.room === roomFilter);
    $('.ph-count', ov).textContent = `${photos.length} photo${photos.length > 1 ? 's' : ''}${rooms.length ? ` · ${rooms.length} pièce${rooms.length > 1 ? 's' : ''}` : ''}`;
    $('.ph-rooms', ov).innerHTML = rooms.length > 1 ? [['', 'Toutes'], ...rooms.map((r) => [r, r])].map(([v, l]) => `<button type="button" data-room="${esc(v)}" aria-pressed="${v === roomFilter}">${esc(l)}</button>`).join('') : '';
    const grid = $('.ph-grid', ov);
    if (!list.length) { grid.innerHTML = `<div class="ph-none"><p>Aucune photo pour l'instant.</p><button type="button" class="btn btn-primary" data-ph="add">Ajouter une photo</button></div>`; return; }
    const get = await sign(list.map(thumbPath));
    grid.innerHTML = list.map((p) => `<button type="button" class="ph-card" data-open="${p.id}" style="aspect-ratio:${p.width && p.height ? `${p.width}/${p.height}` : '4/3'}">
      <img src="${esc(get(thumbPath(p)))}" alt="${esc(p.caption || p.room || 'Photo')}" loading="lazy">
      ${p.is_cover ? '<i class="ph-star" title="Photo de couverture">★</i>' : ''}
      ${p.caption || p.room ? `<span>${p.caption ? `<b>${esc(p.caption)}</b>` : ''}${p.room ? `<small>${esc(p.room)}</small>` : ''}</span>` : ''}
    </button>`).join('');
  }

  /* ---------- Visionneuse ---------- */
  async function openViewer(id) {
    await ensureSets();
    const list = $('.ph-gallery') ? photos.filter((p) => !roomFilter || p.room === roomFilter) : photos;
    let idx = Math.max(0, list.findIndex((p) => p.id === id));
    closeLayer('.ph-viewer');
    const ov = document.createElement('div');
    ov.className = 'ph-layer ph-viewer';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Photo');
    document.body.append(ov);
    document.documentElement.classList.add('ph-open');
    if (typeof setStatusBarColor === 'function') setStatusBarColor('#0d0d0c');
    const paint = async () => {
      const p = list[idx]; if (!p) { closeLayer('.ph-viewer'); return; }
      const get = await sign([p.path, thumbPath(p)]);
      const sets = (p.set_ids || []).map((sid) => [sid, setName(sid)]).filter(([, n]) => n);
      ov.innerHTML = `<div class="ph-v-top"><button type="button" class="ph-x" data-close aria-label="Fermer">✕</button><span>${idx + 1} / ${list.length}</span><button type="button" class="ph-x" data-edit="${p.id}" aria-label="Modifier">✎</button></div>
        <div class="ph-v-img"><img src="${esc(get(thumbPath(p)))}" alt="${esc(p.caption || 'Photo')}"></div>
        ${list.length > 1 ? `<button type="button" class="ph-nav prev" data-step="-1" aria-label="Photo précédente">‹</button><button type="button" class="ph-nav next" data-step="1" aria-label="Photo suivante">›</button>` : ''}
        <div class="ph-v-info">
          ${p.caption ? `<h3>${esc(p.caption)}</h3>` : ''}
          <p>${[p.room, fmtDate(p.taken_on)].filter(Boolean).map(esc).join(' · ')}</p>
          ${sets.length ? `<div class="ph-v-sets">${sets.map(([sid, n]) => `<button type="button" data-set="${sid}">${esc(n)}</button>`).join('')}</div>` : ''}
          <div class="ph-v-acts"><button type="button" data-cover="${p.id}">${p.is_cover ? '★ Photo de couverture' : '☆ Mettre en couverture'}</button><button type="button" class="danger" data-del="${p.id}">Supprimer</button></div>
        </div>`;
      const full = new Image(); full.onload = () => { const im = $('.ph-v-img img', ov); if (im) im.src = full.src; }; full.src = get(p.path);
    };
    ov.addEventListener('click', async (e) => {
      const step = e.target.closest('[data-step]');
      if (step) { idx = (idx + Number(step.dataset.step) + list.length) % list.length; paint(); return; }
      if (e.target.closest('[data-close]')) { closeLayer('.ph-viewer'); return; }
      const ed = e.target.closest('[data-edit]'); if (ed) { openEditor(null, photos.find((p) => p.id === ed.dataset.edit)); return; }
      const st = e.target.closest('[data-set]');
      if (st) { const s = setsList().find((x) => x.id === st.dataset.set); if (s) { closeLayer('.ph-viewer'); closeLayer('.ph-gallery'); openSetDetail(s); } return; }
      const cv = e.target.closest('[data-cover]');
      if (cv) {
        const p = photos.find((x) => x.id === cv.dataset.cover), on = !p.is_cover;
        if (on) await sb.from('collection_photos').update({ is_cover: false }).eq('user_id', currentUser.id).eq('is_cover', true);
        await sb.from('collection_photos').update({ is_cover: on }).eq('id', p.id);
        photos.forEach((x) => { x.is_cover = on ? x.id === p.id : (x.id === p.id ? false : x.is_cover); });
        await load(true); paint(); refresh(); return;
      }
      const del = e.target.closest('[data-del]');
      if (del) {
        if (!confirm('Supprimer cette photo ?')) return;
        const p = photos.find((x) => x.id === del.dataset.del);
        await sb.storage.from(BUCKET).remove([p.path, thumbPath(p)]);
        await sb.from('collection_photos').delete().eq('id', p.id);
        photos = photos.filter((x) => x.id !== p.id); list.splice(idx, 1);
        if (idx >= list.length) idx = list.length - 1;
        refresh(); paint();
      }
    });
    // Balayage gauche/droite entre les photos, vers le bas pour fermer.
    let sx = 0, sy = 0;
    ov.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    ov.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) && list.length > 1) { idx = (idx + (dx < 0 ? 1 : -1) + list.length) % list.length; paint(); }
      else if (dy > 110 && Math.abs(dy) > Math.abs(dx)) closeLayer('.ph-viewer');
    }, { passive: true });
    paint();
  }

  /* ---------- Ajout / modification ---------- */
  // Le champ fichier reste attaché à la page : sinon Safari (iPhone) peut ignorer la photo choisie.
  function pickFiles() {
    let input = document.getElementById('ph-file-input');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*'; input.multiple = true; input.id = 'ph-file-input';
      input.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
      input.setAttribute('aria-hidden', 'true'); input.tabIndex = -1;
      input.addEventListener('change', () => {
        const files = [...input.files];
        input.value = '';
        if (files.length) openEditor(files, null);
      });
      document.body.append(input);
    }
    input.click();
  }

  async function openEditor(files, photo) {
    await ensureSets();
    closeLayer('.ph-editor');
    const ov = document.createElement('div');
    ov.className = 'ph-layer ph-editor';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', photo ? 'Modifier la photo' : 'Ajouter des photos');
    const rooms = [...new Set([...photos.map((p) => p.room).filter(Boolean), ...ROOMS])];
    let tagged = new Set(photo?.set_ids || []);
    const previews = files ? files.map((f) => URL.createObjectURL(f)) : [];
    ov.innerHTML = `<div class="ph-ed-panel">
      <header><button type="button" class="ph-x" data-close aria-label="Fermer">✕</button><h2>${photo ? 'Modifier la photo' : files.length > 1 ? `Ajouter ${files.length} photos` : 'Ajouter une photo'}</h2></header>
      <div class="ph-ed-prev">${photo ? '<img alt="">' : previews.map((u) => `<img src="${u}" alt="">`).join('')}</div>
      <label class="field">Légende<input type="text" id="ph-caption" maxlength="120" placeholder="Ex. Le mur Star Wars" value="${esc(photo?.caption || '')}"></label>
      <div class="field"><span>Pièce</span><div class="ph-room-chips studio-chips">${rooms.slice(0, 9).map((r) => `<button type="button" data-r="${esc(r)}" aria-pressed="${photo?.room === r}">${esc(r)}</button>`).join('')}</div>
        <input type="text" id="ph-room" maxlength="40" placeholder="Ou une autre pièce…" value="${esc(photo?.room || '')}" aria-label="Pièce"></div>
      <label class="field">Date de la photo<input type="date" id="ph-date" value="${esc(photo?.taken_on || (files && files[0].lastModified ? new Date(files[0].lastModified).toLocaleDateString('sv-SE') : today()))}"></label>
      <div class="field"><span>Sets visibles sur la photo <small>(facultatif)</small></span><div class="ph-tags"></div>
        <input type="search" id="ph-set-q" placeholder="Chercher un de tes sets…" aria-label="Chercher un set" autocomplete="off"><div class="ph-set-sugg"></div></div>
      <p class="error-text" id="ph-err" hidden></p>
      <button type="button" class="btn btn-primary ph-save">${photo ? 'Enregistrer' : 'Ajouter à la galerie'}</button>
    </div>`;
    document.body.append(ov);
    document.documentElement.classList.add('ph-open');
    if (photo) sign([photo.path]).then((get) => { $('.ph-ed-prev img', ov).src = get(photo.path); });
    const roomIn = $('#ph-room', ov);
    const paintTags = () => {
      $('.ph-tags', ov).innerHTML = [...tagged].map((id) => `<button type="button" data-untag="${id}">${esc(setName(id) || 'Set')} ✕</button>`).join('');
    };
    paintTags();
    $('#ph-set-q', ov).addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      const res = q.length < 2 ? [] : setsList().filter((s) => !tagged.has(s.id) && (`${s.name} ${s.set_num}`).toLowerCase().includes(q)).slice(0, 6);
      $('.ph-set-sugg', ov).innerHTML = res.map((s) => `<button type="button" data-tag="${s.id}">${s.img_url ? `<img src="${esc(s.img_url)}" alt="">` : ''}<span>${esc(s.name)}<small>${esc(String(s.set_num).replace(/-1$/, ''))}</small></span></button>`).join('');
    });
    ov.addEventListener('click', async (e) => {
      if (e.target === ov || e.target.closest('[data-close]')) { previews.forEach(URL.revokeObjectURL); closeLayer('.ph-editor'); return; }
      const r = e.target.closest('[data-r]');
      if (r) { const on = r.getAttribute('aria-pressed') !== 'true'; ov.querySelectorAll('[data-r]').forEach((b) => b.setAttribute('aria-pressed', 'false')); r.setAttribute('aria-pressed', String(on)); roomIn.value = on ? r.dataset.r : ''; return; }
      const t = e.target.closest('[data-tag]'); if (t) { tagged.add(t.dataset.tag); $('#ph-set-q', ov).value = ''; $('.ph-set-sugg', ov).innerHTML = ''; paintTags(); return; }
      const u = e.target.closest('[data-untag]'); if (u) { tagged.delete(u.dataset.untag); paintTags(); return; }
      if (!e.target.closest('.ph-save')) return;
      const btn = $('.ph-save', ov), err = $('#ph-err', ov);
      const fields = { caption: $('#ph-caption', ov).value.trim() || null, room: roomIn.value.trim() || null, taken_on: $('#ph-date', ov).value || null, set_ids: [...tagged] };
      btn.disabled = true; err.hidden = true;
      try {
        if (photo) {
          const { error } = await sb.from('collection_photos').update(fields).eq('id', photo.id);
          if (error) throw error;
        } else {
          for (let i = 0; i < files.length; i++) {
            btn.textContent = files.length > 1 ? `Envoi ${i + 1}/${files.length}…` : 'Envoi…';
            const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${i}`;
            const path = `${currentUser.id}/gallery/${id}.jpg`;
            const { big, small } = await prepare(files[i]);
            const up = await sb.storage.from(BUCKET).upload(path, big.blob, { contentType: 'image/jpeg' });
            if (up.error) throw up.error;
            const upT = await sb.storage.from(BUCKET).upload(path.replace(/\.jpg$/, '_t.jpg'), small.blob, { contentType: 'image/jpeg' });
            if (upT.error) { await sb.storage.from(BUCKET).remove([path]); throw upT.error; }
            const { error } = await sb.from('collection_photos').insert({ ...fields, user_id: currentUser.id, path, width: big.width, height: big.height });
            if (error) { await sb.storage.from(BUCKET).remove([path, path.replace(/\.jpg$/, '_t.jpg')]); throw error; }
          }
        }
        previews.forEach(URL.revokeObjectURL);
        closeLayer('.ph-editor');
        await load(true); refresh();
        if ($('.ph-viewer') && photo) openViewer(photo.id);
      } catch (error) {
        err.textContent = `Envoi impossible : ${error.message || error}. Réessaie.`; err.hidden = false;
        btn.disabled = false; btn.textContent = photo ? 'Enregistrer' : 'Ajouter à la galerie';
      }
    });
  }

  /* ---------- Fiche d'un set : « Dans tes photos » ---------- */
  async function fillSetPhotos(setId) {
    const box = document.getElementById('set-sheet-photos');
    if (!box) return;
    try { await load(); } catch (_) { return; }
    const list = photos.filter((p) => (p.set_ids || []).includes(setId));
    if (!list.length || box.dataset.id !== setId) { box.innerHTML = ''; return; }
    const get = await sign(list.map(thumbPath));
    box.innerHTML = `<h4>Dans tes photos</h4><div class="ph-strip ph-strip-sm">${list.map((p) => `<button type="button" class="ph-tile" data-open="${p.id}"><img src="${esc(get(thumbPath(p)))}" alt="${esc(p.caption || 'Photo')}" loading="lazy">${p.room ? `<em>${esc(p.room)}</em>` : ''}</button>`).join('')}</div>`;
  }

  function closeLayer(sel) {
    document.querySelectorAll(sel).forEach((n) => n.remove());
    if (!document.querySelector('.ph-layer')) document.documentElement.classList.remove('ph-open');
    if (sel === '.ph-viewer' && typeof setStatusBarColor === 'function') {
      const sheet = document.getElementById('set-modal-overlay');
      setStatusBarColor(sheet && !sheet.hidden && sheet.classList.contains('is-sheet') ? sheet.style.backgroundColor || undefined : undefined);
    }
  }
  function refresh() { renderStrip(); renderGallery(); }

  function onClick(e) {
    const add = e.target.closest('[data-ph="add"]'); if (add) { pickFiles(); return; }
    const all = e.target.closest('[data-ph="all"]'); if (all) { openGallery(); return; }
    const op = e.target.closest('[data-open]'); if (op) { openViewer(op.dataset.open); return; }
    const room = e.target.closest('.ph-gallery [data-room]'); if (room) { roomFilter = room.dataset.room; renderGallery(); return; }
    if (e.target.closest('.ph-gallery [data-close]')) closeLayer('.ph-gallery');
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#dashboard-photos, #set-sheet-photos, #coll-photos-open')) {
      if (e.target.closest('#coll-photos-open')) { openGallery(); return; }
      onClick(e);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const top = [...document.querySelectorAll('.ph-layer')].pop(); if (top) { e.stopPropagation(); closeLayer(`.${[...top.classList].find((c) => c !== 'ph-layer')}`); } }
    if ($('.ph-viewer') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) $(`.ph-viewer [data-step="${e.key === 'ArrowRight' ? 1 : -1}"]`)?.click();
  }, true);

  window.Gallery = { renderStrip, fillSetPhotos, open: openGallery, reset() { photos = []; loaded = false; mySets = null; urls.clear(); } };
  if (document.getElementById('dashboard-photos')) renderStrip();
})();
