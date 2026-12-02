// Admin tab "ภาพประกาศ": bring photos in, attach them to teams, straighten, review, export for Facebook.
(function () {
  const { el, tag, LEVEL_ORDER, LEVEL_SHORT, LEVEL_FULL, AWARD_LABEL, Store } = App;
  const $ = id => document.getElementById(id);
  const LEVEL_FILE = { primary: '1_primary-4-6', m1: '2_secondary-1-3', m4: '3_secondary-4-6' };
  const LEVEL_NAME = { primary: 'ประถม4-6', m1: 'มัธยม1-3', m4: 'มัธยม4-6' };   // start of a saved poster's file name
  const CORNER_STORE = 'artcontest.lastCorners';
  let level = 'primary';
  let editor = null;            // { code, sha, corners, rot, fit, paper, v }
  const fullCache = new Map();  // sha -> Promise<canvas>
  const thumbCache = new Map(); // sha -> Promise<objectURL>
  const localUploads = [];

  // ---------------------------------------------------------------- data helpers
  const photofiles = () => Object.keys(Store.state).filter(k => k.startsWith('photofile:') && Store.state[k].value)
    .map(k => ({ key: k, sha: k.slice(10), v: Store.state[k].v, at: Store.state[k].at, ...Store.state[k].value }));
  // A photo's team: the full code read from the card QR, or a code the photographer typed on the phone
  // (usually the 3 characters on the card, matched leniently for O/0, I/1 ...). A typed code that fits
  // no team, or more than one, stays unassigned for the admin to pick.
  function resolveTeam(guess) {
    if (!guess || !Store.roster) return null;
    const g = guess.toUpperCase();
    const exact = Store.roster.teams.find(t => t.code.toUpperCase() === g);
    if (exact) return exact;
    const f = App.fold(g);
    const hits = Store.roster.teams.filter(t => App.fold(t.short) === f || App.fold(t.code) === f);
    return hits.length === 1 ? hits[0] : null;
  }
  const typedCode = p => { const m = /^\[ทีม ([A-Z0-9-]+)\]/.exec(p.name || ''); return m ? m[1] : ''; };
  const photoTeam = p => resolveTeam(p.team) || (!p.team && p.teamSource !== 'manual' ? resolveTeam(typedCode(p)) : null);
  const photosOfTeam = code => photofiles().filter(p => { const t = photoTeam(p); return t && t.code === code; });
  const chosen = code => Store.val('photo:' + code);
  const posterNamesOn = () => !!Store.val('setting:posterNames');
  const hideNames = code => !!Store.val('hidenames:' + code);

  function slots(lv) {
    return Store.awardRows(lv).filter(r => r.team).map((r, i) => ({ ...r, n: i + 1, teamObj: Store.team(r.team) }));
  }

  function jobFor(slot, photoCanvas) {
    const t = slot.teamObj, ph = chosen(slot.team) || {};
    return {
      level: slot.level, award: slot.award, photo: photoCanvas, corners: ph.corners, rot: ph.rot || 0, fit: ph.fit || 'auto', paper: ph.paper || 'auto',
      school: t ? t.school : '', names: posterNamesOn() && t && !hideNames(t.code) ? t.members.map(m => m.printName) : null,
      text: ph.text || null
    };
  }

  function proofHash(lv) {
    const s = JSON.stringify({
      font: Poster.font, names: posterNamesOn(),
      slots: slots(lv).map(sl => ({ a: sl.award, o: sl.order, t: sl.team, s: sl.teamObj && sl.teamObj.school,
        m: sl.teamObj && sl.teamObj.members.map(m => m.printName), h: hideNames(sl.team), p: chosen(sl.team) }))
    });
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }

  // At most a few thumbnail requests at a time: hundreds of simultaneous calls make Apps Script refuse them.
  const THUMB_PARALLEL = 4;
  let thumbActive = 0;
  const thumbQueue = [];
  function thumbSlot() {
    if (thumbActive < THUMB_PARALLEL) { thumbActive++; return Promise.resolve(); }
    return new Promise(res => thumbQueue.push(res));
  }
  function thumbDone() { const next = thumbQueue.shift(); if (next) next(); else thumbActive--; }

  async function thumbUrl(p) {
    if (!thumbCache.has(p.sha)) {
      const job = (async () => {
        await thumbSlot();
        try {
          const r = await Api.call('getPhoto', { fileId: p.thumbId || p.fileId });
          return URL.createObjectURL(Photo.base64ToBlob(r.data));
        } finally { thumbDone(); }
      })();
      thumbCache.set(p.sha, job);
      job.catch(() => thumbCache.delete(p.sha));   // a failed thumbnail is tried again next time it is shown
    }
    return thumbCache.get(p.sha);
  }

  async function fullCanvas(sha) {
    if (!fullCache.has(sha)) fullCache.set(sha, (async () => {
      const p = photofiles().find(x => x.sha === sha);
      if (!p) throw new Error('missing photo');
      const r = await Api.call('getPhoto', { fileId: p.fileId }, { timeoutMs: 120000 });
      const img = await Photo.loadFile(Photo.base64ToBlob(r.data));
      return Photo.drawScaled(img, 4096);
    })());
    return fullCache.get(sha);
  }

  // Thumbnails load only when they scroll into view.
  const thumbSeen = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    thumbSeen.unobserve(e.target);
    e.target._load();
  }), { rootMargin: '300px' }) : null;

  function lazyThumb(p, cls = 'thumb') {
    const img = el('img', { cls, attrs: { alt: '' } });
    img._load = () => thumbUrl(p).then(u => { img.src = u; }).catch(() => { img.alt = 'โหลดไม่ได้'; });
    if (thumbSeen) thumbSeen.observe(img); else img._load();
    return img;
  }

  async function guarded(fn) {
    try { await fn(); } catch (err) {
      const msg = err.code ? Api.message(err) : (err.message === 'heic' ? 'ไฟล์ HEIC เปิดบน Windows ไม่ได้ ให้ตั้งกล้อง iPhone เป็น "เข้ากันได้มากที่สุด"' : String(err.message || err));
      $('globalBanner').replaceChildren(el('div', { cls: 'banner bad', text: msg }));
      if (err.code === 'conflict') await Store.loadState();
    }
  }

  // ---------------------------------------------------------------- intake
  async function showPhoneQr() {
    await guarded(async () => {
      const r = await Api.call('photoLink');
      const base = location.origin + location.pathname.replace(/[^/]*$/, '');
      const url = `${base}upload.html?openExternalBrowser=1#k=${r.photoKey}`;
      const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
      const box = $('phoneQr');
      box.replaceChildren(el('div', { cls: 'muted', text: 'สแกนด้วยกล้องของมือถือที่ใช้ถ่ายรูป (ไม่ใช่ใน LINE) แล้วเปิดลิงก์ · QR นี้ใช้ส่งรูปได้อย่างเดียว อ่านรายชื่อไม่ได้' }));
      const holder = el('div', { cls: 'qrbox' });
      holder.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 4 });   // SVG from the QR library, no sheet data
      box.append(holder, el('button', { cls: 'link', text: 'ซ่อน QR', on: { click: () => box.replaceChildren() } }));
    });
  }

  async function uploadLocal(files) {
    for (const file of files) {
      const it = { name: file.name, state: 'เตรียม' };
      localUploads.push(it); renderIntake();
      try {
        const norm = await Photo.normalize(file);
        it.code = Photo.decodeCode(norm.canvas);
        it.state = 'กำลังส่ง'; renderIntake();
        await Photo.upload(norm, { team: it.code, name: file.name, takenAt: new Date(file.lastModified || Date.now()).toISOString() });
        norm.canvas.width = norm.canvas.height = 0;
        it.state = 'ส่งแล้ว';
      } catch (err) {
        it.state = err.message === 'heic' ? 'HEIC เปิดไม่ได้' : err.message === 'decode' ? 'เปิดไม่ได้' : Api.message(err);
      }
      renderIntake();
    }
    await Store.loadState();
  }

  function renderIntake() {
    $('localUploads').replaceChildren(...localUploads.slice(-12).map(it =>
      el('div', { cls: 'muted', text: `${it.name} — ${it.state}${it.code ? ' · ทีม ' + it.code.split('-').pop() : ''}` })));
  }

  // ---------------------------------------------------------------- photo library
  function renderLibrary() {
    const all = photofiles().sort((a, b) => (a.at < b.at ? 1 : -1));
    const unknown = all.filter(p => !photoTeam(p));
    $('libCount').textContent = `${all.length} รูป · ระบุทีมไม่ได้ ${unknown.length} รูป`;
    const teams = Store.activeTeams();
    $('library').replaceChildren(...all.map(p => {
      const t = photoTeam(p);
      // The full team list is added only when the menu is opened: hundreds of photos x hundreds of teams
      // as ready-made options froze the page.
      const label = x => `${x.short} · ${LEVEL_SHORT[x.levelKey]}`;
      const sel = el('select', {}, el('option', { text: t ? '' : '— ระบุทีม —', attrs: { value: '' } }),
        t ? el('option', { text: label(t), attrs: { value: t.code } }) : null);
      sel.value = t ? t.code : '';
      const fill = () => {
        if (sel.dataset.full) return;
        sel.dataset.full = '1';
        sel.replaceChildren(el('option', { text: t ? '' : '— ระบุทีม —', attrs: { value: '' } }),
          ...teams.map(x => el('option', { text: label(x), attrs: { value: x.code } })));
        sel.value = t ? t.code : '';
      };
      sel.addEventListener('mousedown', fill);
      sel.addEventListener('focus', fill);
      sel.addEventListener('keydown', fill);
      sel.addEventListener('change', () => guarded(() => Store.set(p.key, { team: sel.value }, p.v)));
      const usedBy = t && chosen(t.code) && chosen(t.code).sha === p.sha;
      const del = el('button', { cls: 'link', text: 'ลบรูปนี้', on: { click: () => guarded(async () => {
        if (!(await App.confirmBox(usedBy ? 'รูปนี้ใช้ในภาพประกาศอยู่ ลบแล้วต้องจัดภาพทีมนี้ใหม่ ยืนยันลบ?' : 'ลบรูปนี้? (ไฟล์จะไปอยู่ในถังขยะ Drive กู้คืนได้ภายใน 30 วัน)', 'ลบ'))) return;
        await Api.call('deletePhoto', { sha: p.sha, force: !!usedBy, actor: App.actor() }, { retries: 0 });
        await Store.loadState();
      }) } });
      return el('div', { cls: 'lib-item' + (t ? '' : ' unknown') }, lazyThumb(p),
        el('div', { cls: 'lib-meta' },
          t ? el('b', { cls: 'code', text: t.short }) : tag('ไม่พบป้ายรหัส', 'warn'),
          p.teamSource === 'manual' ? tag('ระบุด้วยมือ', 'muted') : null,
          p.teamSource !== 'manual' && t && !/^[A-Z0-9]{2,12}-[A-Z0-9]{2,8}$/.test(String(p.team || '').toUpperCase()) ? tag('ช่างภาพกรอกรหัส', 'muted') : null,
          !t && typedCode(p) ? tag(`ช่างภาพกรอก ${typedCode(p)} — ไม่ตรงกับทีมใด`, 'bad') : null,
          usedBy ? tag('ใช้ในภาพประกาศ', 'ok') : null),
        sel, del);
    }));
  }

  // ---------------------------------------------------------------- slots per level
  function renderSlots() {
    const seg = $('psLevels');
    seg.replaceChildren(...LEVEL_ORDER.map(k => el('button', { cls: k === level ? 'active' : '', text: LEVEL_SHORT[k], on: { click: () => { level = k; renderAll(); } } })));
    const list = slots(level);
    if (!list.length) { $('slots').replaceChildren(el('p', { cls: 'muted', text: 'ยังไม่มีผลรางวัลของระดับนี้ (ใส่ที่แท็บผลรางวัล)' })); return; }
    $('slots').replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, ['#', 'รางวัล', 'ทีม', 'รูป', ''].map(h => el('th', { text: h })))),
      el('tbody', {}, list.map(sl => {
        const t = sl.teamObj, ph = chosen(sl.team), cands = photosOfTeam(sl.team);
        const status = ph ? tag('จัดภาพแล้ว', 'ok') : cands.length ? tag(`มีรูป ${cands.length} รูป ยังไม่ได้จัด`, 'warn') : tag('ยังไม่มีรูป', 'bad');
        return el('tr', {},
          el('td', { text: String(sl.n).padStart(2, '0') }),
          el('td', { text: AWARD_LABEL[sl.award] }),
          el('td', {}, el('b', { cls: 'code', text: t ? t.short : sl.team }), ' ', t ? t.school : tag('ไม่พบทีม', 'bad')),
          el('td', {}, status),
          el('td', {}, el('button', { cls: 'secondary small', text: 'จัดภาพ', attrs: { disabled: t ? null : '' }, on: { click: () => openEditor(sl) } })));
      }))));
  }

  // ---------------------------------------------------------------- editor
  function defaultCorners() {
    try { const c = JSON.parse(localStorage.getItem(CORNER_STORE) || 'null'); if (c && c.length === 4) return c; } catch (e) { /* ignore */ }
    return [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]];
  }

  function openEditor(sl) {
    const ph = chosen(sl.team);
    const cands = photosOfTeam(sl.team);
    editor = {
      slot: sl, code: sl.team, v: Store.state['photo:' + sl.team] ? Store.state['photo:' + sl.team].v : 0,
      sha: ph ? ph.sha : (cands[0] && cands[0].sha) || '', corners: ph && ph.corners ? ph.corners : defaultCorners(),
      rot: ph ? ph.rot : 0, fit: ph ? ph.fit : 'auto', paper: ph ? ph.paper : 'auto', src: null, drag: -1,
      text: { school: '', names: '', size: 1, dx: 0, dy: 0, ...(ph && ph.text || {}) }
    };
    $('editorCard').classList.remove('hidden');
    renderEditorShell();
    loadEditorPhoto();
    $('editorCard').scrollIntoView({ behavior: 'smooth' });
  }

  function renderEditorShell() {
    const sl = editor.slot, t = sl.teamObj;
    $('edTitle').textContent = `${AWARD_LABEL[sl.award]} · ${LEVEL_SHORT[sl.level]} · ทีม ${t.short} · ${t.school}`;
    const cands = photosOfTeam(editor.code);
    const others = photofiles().filter(p => !cands.includes(p));
    $('edPhotos').replaceChildren(...[
      ...cands.map(p => { const i = lazyThumb(p, 'pick' + (p.sha === editor.sha ? ' active' : '')); i.addEventListener('click', () => { editor.sha = p.sha; renderEditorShell(); loadEditorPhoto(); }); return i; }),
      cands.length ? null : el('span', { cls: 'muted', text: 'ยังไม่มีรูปที่อ่านป้ายรหัสได้เป็นทีมนี้ ' }),
      (() => {
        const s = el('select', {}, el('option', { text: 'เลือกรูปอื่น…', attrs: { value: '' } }),
          ...others.map(p => el('option', { text: `${photoTeam(p) ? 'ทีม ' + photoTeam(p).short : 'ไม่พบรหัส'} · ${p.name || p.sha.slice(0, 8)}`, attrs: { value: p.sha } })));
        s.addEventListener('change', () => { if (s.value) { editor.sha = s.value; renderEditorShell(); loadEditorPhoto(); } });
        return s;
      })()].filter(Boolean));
    $('edPaper').value = editor.paper;
    $('edFit').value = editor.fit;
    fillTextControls();
  }

  // ---------------------------------------------------------------- caption arranged by hand
  /** The caption exactly as the system would write it: what the boxes show until someone types over it. */
  function autoText() {
    const j = jobFor(editor.slot, null);
    return { school: j.school || '', names: j.names ? Poster.autoNames(j.names) : null };
  }

  function fillTextControls() {
    const a = autoText(), t = editor.text;
    $('edTxtSchool').value = t.school || a.school;
    $('edTxtNames').value = t.names || a.names || '';
    $('edTxtNames').disabled = a.names === null;
    $('edTxtNamesNote').textContent = a.names === null ? '(ภาพนี้ไม่แสดงรายชื่อ)' : '';
    $('edTxtSize').value = Math.round(t.size * 100);
    $('edTxtDy').value = Math.round(t.dy * 1000);
    $('edTxtDx').value = Math.round(t.dx * 1000);
    showTextValues();
  }

  function showTextValues() {
    const t = editor.text;
    $('edTxtSizeVal').textContent = Math.round(t.size * 100) + '%';
    $('edTxtDyVal').textContent = t.dy === 0 ? 'กลาง' : (t.dy < 0 ? 'ขึ้น ' : 'ลง ') + Math.abs(Math.round(t.dy * 1000));
    $('edTxtDxVal').textContent = t.dx === 0 ? 'กลาง' : (t.dx < 0 ? 'ซ้าย ' : 'ขวา ') + Math.abs(Math.round(t.dx * 1000));
  }

  /** Read the controls into editor.text. Text left the same as the automatic wording is stored as '' (stays automatic). */
  function readTextControls() {
    if (!editor) return;
    const a = autoText(), clean = v => v.split('\n').map(l => l.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 3).join('\n');
    const same = (x, y) => x.replace(/[ \t]+/g, ' ') === String(y || '').replace(/[ \t]+/g, ' ');   // line breaks count
    const school = clean($('edTxtSchool').value), names = a.names === null ? '' : clean($('edTxtNames').value);
    editor.text = {
      school: same(school, a.school) ? '' : school,
      names: a.names === null ? editor.text.names : (same(names, a.names) ? '' : names),
      size: Number($('edTxtSize').value) / 100, dy: Number($('edTxtDy').value) / 1000, dx: Number($('edTxtDx').value) / 1000
    };
    showTextValues();
    schedulePreview();
  }

  function resetText() {
    if (!editor) return;
    editor.text = { school: '', names: '', size: 1, dx: 0, dy: 0 };
    fillTextControls();
    schedulePreview();
  }

  /** What is saved: nothing at all when every control is back at automatic. */
  function textToSave() {
    const t = editor.text;
    return (t.school || t.names || t.size !== 1 || t.dx || t.dy) ? t : null;
  }

  async function loadEditorPhoto() {
    editor.src = null;
    drawSource();
    if (!editor.sha) { $('edPreview').replaceChildren(el('p', { cls: 'muted', text: 'ยังไม่ได้เลือกรูป' })); return; }
    $('edPreview').replaceChildren(el('p', { cls: 'muted', text: 'กำลังโหลดรูปเต็ม…' }));
    await guarded(async () => {
      const sha = editor.sha;
      const c = await fullCanvas(sha);
      if (!editor || editor.sha !== sha) return;
      editor.base = c;
      editor.src = Poster.rotated(c, editor.rot);
      drawSource();
      schedulePreview();
    });
  }

  function drawSource() {
    const cv = $('edSource'), ctx = cv.getContext('2d');
    if (!editor || !editor.src) { cv.width = 600; cv.height = 60; ctx.clearRect(0, 0, 600, 60); return; }
    // A margin around the photo, so a corner handle on (or a little past) the photo's edge stays whole and grabbable.
    const P = SRC_PAD;
    const maxW = Math.min(900, $('edSourceWrap').clientWidth || 900) - 2 * P;
    const s = Math.min(maxW / editor.src.width, 640 / editor.src.height);
    const w = Math.round(editor.src.width * s), h = Math.round(editor.src.height * s);
    cv.width = w + 2 * P; cv.height = h + 2 * P;
    cv.style.maxWidth = '100%';
    ctx.fillStyle = '#d9d9d9'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(editor.src, P, P, w, h);
    const pts = editor.corners.map(([x, y]) => [P + clampCorner(x) * w, P + clampCorner(y) * h]);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.rect(P, P, w, h);
    ctx.moveTo(...pts[0]); pts.slice(1).reverse().forEach(p => ctx.lineTo(...p)); ctx.closePath();
    ctx.fill('evenodd');
    ctx.strokeStyle = '#ff3b6b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(...pts[0]); pts.slice(1).forEach(p => ctx.lineTo(...p)); ctx.closePath(); ctx.stroke();
    pts.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
      ctx.fillStyle = i === editor.drag ? '#ffd400' : '#ffffff'; ctx.fill(); ctx.stroke();
    });
  }

  const SRC_PAD = 56;   // a handle may sit 5% past the edge (up to ~45px) and has a 9px radius
  const clampCorner = v => Math.min(1.05, Math.max(-0.05, v));

  let previewTimer = 0;
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      if (!editor || !editor.base) return;
      await guarded(async () => {
        const job = { ...jobFor(editor.slot, editor.base), corners: editor.corners, rot: editor.rot, fit: editor.fit, paper: editor.paper, text: editor.text };
        const r = await Poster.render(job, 0.2);
        r.canvas.className = 'poster-preview';
        $('edPreview').replaceChildren(r.canvas,
          el('div', { cls: 'muted', text: `วางแบบ: ${r.mode === 'fill' ? 'เต็มกรอบ (ตัดขอบเล็กน้อย)' : 'ทั้งภาพในกรอบ'}` }),
          ...r.warnings.map(w => el('div', {}, tag(w, 'warn'))));
      });
    }, 180);
  }

  function hookSourceCanvas() {
    const cv = $('edSource');
    // pointer -> position on the photo (0..1), allowing for the margin and for the canvas being scaled by CSS
    const dims = () => ({ w: cv.width - 2 * SRC_PAD, h: cv.height - 2 * SRC_PAD });
    const pos = e => {
      const r = cv.getBoundingClientRect(), d = dims();
      return [((e.clientX - r.left) * cv.width / r.width - SRC_PAD) / d.w, ((e.clientY - r.top) * cv.height / r.height - SRC_PAD) / d.h];
    };
    cv.addEventListener('pointerdown', e => {
      if (!editor || !editor.src) return;
      const [x, y] = pos(e);
      let best = -1, bd = 1e9;
      const d0 = dims();
      editor.corners.forEach(([cx, cy], i) => { const d = Math.hypot((clampCorner(cx) - x) * d0.w, (clampCorner(cy) - y) * d0.h); if (d < bd) { bd = d; best = i; } });
      if (bd < 40) { editor.drag = best; cv.setPointerCapture(e.pointerId); drawSource(); }
    });
    cv.addEventListener('pointermove', e => {
      if (!editor || editor.drag < 0) return;
      const [x, y] = pos(e);
      editor.corners[editor.drag] = [clampCorner(x), clampCorner(y)];
      drawSource();
    });
    const end = () => { if (editor && editor.drag >= 0) { editor.drag = -1; drawSource(); schedulePreview(); } };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }

  function rotate(delta) {
    if (!editor || !editor.base) return;
    editor.rot = (editor.rot + delta + 360) % 360;
    editor.src = Poster.rotated(editor.base, editor.rot);
    editor.corners = defaultCorners();
    drawSource(); schedulePreview();
  }

  async function saveEditor() {
    if (!editor || !editor.sha) return;
    await guarded(async () => {
      readTextControls();
      const value = { sha: editor.sha, corners: editor.corners, rot: editor.rot, fit: editor.fit, paper: editor.paper };
      if (textToSave()) value.text = textToSave();
      await Store.set('photo:' + editor.code, value, editor.v);
      try { localStorage.setItem(CORNER_STORE, JSON.stringify(editor.corners)); } catch (e) { /* ignore */ }
      closeEditor();
    });
  }

  function closeEditor() { editor = null; $('editorCard').classList.add('hidden'); renderAll(); }

  // ---------------------------------------------------------------- proof + export
  function renderProof() {
    const list = slots(level);
    const proof = Store.val('proof:' + level), posted = Store.val('posted:' + level);
    const hash = proofHash(level);
    const ready = list.length && list.every(sl => sl.teamObj && chosen(sl.team));
    const box = $('proof');
    const parts = [el('p', { cls: 'muted', text: 'ให้ประธานกรรมการ (หรือหัวหน้างาน) ดูทีละภาพ: ภาพผลงานตรงกับรางวัลและโรงเรียน และรหัสบนป้ายในรูปดิบตรงกับทีม แล้วพิมพ์ชื่อผู้ยืนยัน' })];
    if (!ready) parts.push(el('div', { cls: 'banner warn', text: 'ยังจัดภาพไม่ครบทุกรางวัลของระดับนี้' }));
    const grid = el('div', { cls: 'proof-grid' });
    list.forEach(sl => {
      const ph = chosen(sl.team), p = ph && photofiles().find(x => x.sha === ph.sha);
      const cell = el('div', { cls: 'proof-cell' },
        el('div', { cls: 'proof-title', text: `${String(sl.n).padStart(2, '0')} ${AWARD_LABEL[sl.award]} · ${sl.teamObj ? sl.teamObj.short : sl.team}` }),
        el('div', { cls: 'muted', text: sl.teamObj ? sl.teamObj.school : '' }),
        p ? lazyThumb(p, 'proof-raw') : tag('ไม่มีรูป', 'bad'));
      grid.appendChild(cell);
      if (p) fullCanvas(p.sha).then(c => Poster.render(jobFor(sl, c), 0.1)).then(r => { r.canvas.className = 'proof-poster'; cell.insertBefore(r.canvas, cell.children[2]); }).catch(() => {});
    });
    parts.push(grid);
    if (proof && proof.hash === hash) parts.push(el('div', { cls: 'banner ok', text: `ยืนยันแล้วโดย ${proof.by}` }));
    else {
      if (proof) parts.push(el('div', { cls: 'banner warn', text: 'มีการเปลี่ยนแปลงหลังยืนยัน ต้องยืนยันใหม่' }));
      const who = el('input', { attrs: { type: 'text', placeholder: 'ชื่อผู้ยืนยัน (ประธานกรรมการ)' } });
      parts.push(el('div', { cls: 'row' }, who, el('button', { text: 'ยืนยันผลรางวัลและภาพ', attrs: { disabled: ready ? null : '' }, on: { click: () => guarded(async () => {
        if (!who.value.trim()) throw new Error('พิมพ์ชื่อผู้ยืนยันก่อน');
        const e = Store.state['proof:' + level];
        await Store.set('proof:' + level, { by: who.value.trim(), hash }, e ? e.v : 0);
      }) } })));
    }
    const approved = proof && proof.hash === hash;
    parts.push(el('div', { cls: 'row', attrs: { style: 'margin-top:12px' } },
      el('button', { text: 'ส่งออกไฟล์ Facebook + ภาพเต็ม', attrs: { disabled: approved ? null : '' }, on: { click: () => guarded(() => exportLevel(level)) } }),
      el('button', { cls: 'secondary', text: 'คัดลอกข้อความโพสต์', on: { click: () => guarded(async () => { await navigator.clipboard.writeText(captionText(level)); $('exportLog').textContent = 'คัดลอกข้อความโพสต์แล้ว'; }) } })));
    if (posted) parts.push(posted.hash === hash ? el('div', { cls: 'banner ok', text: `ทำเครื่องหมายว่าโพสต์แล้ว (${posted.by})` })
      : el('div', { cls: 'banner bad', text: 'ข้อมูลเปลี่ยนหลังโพสต์แล้ว: ต้องเปลี่ยนรูปหรือข้อความในโพสต์ Facebook ด้วยมือ' }));
    if (approved) {
      const done = list.filter(sl => { const v = Store.val('poster:' + sl.team); return v && v.hash === posterHash(sl, hash); }).length;
      parts.push(el('div', { cls: 'row', attrs: { style: 'margin-top:12px' } },
        el('button', { cls: 'secondary', text: 'เผยแพร่ภาพให้ทีมดาวน์โหลด', on: { click: () => guarded(() => publishPosters(level)) } }),
        el('button', { cls: 'link', text: 'เผยแพร่ใหม่ทั้งหมด (ไฟล์ใน Drive หาย)', on: { click: () => guarded(() => republishPosters(level)) } }),
        el('span', { cls: 'muted', text: Store.locked()
          ? `ทีมที่ได้รางวัลดาวน์โหลดภาพของทีมตัวเองได้ที่หน้าเกียรติบัตร (สแกน QR หางบัตร หรือกรอกรหัสทีม) · เผยแพร่แล้ว ${done}/${list.length} ภาพ`
          : 'ต้องล็อกผลรางวัลก่อนจึงเผยแพร่ได้' })));
    }
    if (approved) parts.push(el('button', { cls: 'link', text: 'ทำเครื่องหมายว่าโพสต์ระดับนี้แล้ว', on: { click: () => guarded(async () => {
      const e = Store.state['posted:' + level];
      await Store.set('posted:' + level, { by: App.actor(), hash }, e ? e.v : 0);
    }) } }));
    parts.push(el('div', { cls: 'muted', attrs: { id: 'exportLog' } }));
    box.replaceChildren(...parts);
  }

  // A poster is re-sent only when the approved level content, or this team's own slot, changed.
  // setting:posterGen is raised by "เผยแพร่ใหม่ทั้งหมด" (files deleted from Drive by hand): every poster is sent again.
  const posterGen = () => Number(Store.val('setting:posterGen')) || 0;
  const posterHash = (sl, levelHash) => `${levelHash}|${sl.award}-${sl.order}|${sl.team}${posterGen() ? '|g' + posterGen() : ''}`;
  async function republishPosters(lv) {
    if (!(await App.confirmBox('เผยแพร่ภาพประกาศของระดับนี้ใหม่ทั้งหมด?\nใช้เมื่อไฟล์ในโฟลเดอร์ Drive ถูกลบหรือหาย', 'เผยแพร่ใหม่ทั้งหมด'))) return;
    const cur = Store.state['setting:posterGen'];
    await Store.set('setting:posterGen', posterGen() + 1, cur ? cur.v : 0);
    await publishPosters(lv);
  }

  /** Uploads each winning team's poster (Facebook size, ~1 MB) so the team can download it on the certificate page. */
  async function publishPosters(lv) {
    if (!Store.locked()) throw new Error('ต้องล็อกผลรางวัลก่อนจึงเผยแพร่ภาพได้');
    const list = slots(lv), levelHash = proofHash(lv);
    const log = $('exportLog');
    let sent = 0, same = 0, renamed = 0;
    for (const sl of list) {
      const h = posterHash(sl, levelHash), cur = Store.val('poster:' + sl.team);
      if (cur && cur.hash === h) {
        // nothing to upload; the server only checks that the Drive file carries the level + award name
        same++;
        const chk = await Api.call('publishPoster', { code: sl.team, hash: h, actor: App.actor() }).catch(() => null);
        if (chk && chk.renamed) renamed++;
        continue;
      }
      log.textContent = `กำลังเผยแพร่ภาพ ${sent + same + 1}/${list.length}…`;
      const c = await fullCanvas(chosen(sl.team).sha);
      const r = await Poster.render(jobFor(sl, c), 1);
      const blob = await Photo.toBlob(Poster.facebookCopy(r.canvas), 0.9);
      r.canvas.width = r.canvas.height = 0;
      const res = await Api.call('publishPoster', { code: sl.team, data: await Photo.blobToBase64(blob), hash: h, actor: App.actor() }, { timeoutMs: 120000 });
      if (res.unchanged) same++; else sent++;
      if (res.renamed) renamed++;
    }
    await Store.loadState();
    $('exportLog').textContent = `เผยแพร่ภาพแล้ว: ใหม่ ${sent} · ไม่เปลี่ยน ${same}${renamed ? ` · เปลี่ยนชื่อไฟล์ใน Drive ${renamed}` : ''} — ทีมที่ได้รางวัลเปิดดูได้ทันที`;
  }

  function captionText(lv) {
    const lines = [`ประกาศผล${window.APP_CONFIG.TITLE || 'การประกวดวาดภาพ'}`, LEVEL_FULL[lv], ''];
    slots(lv).forEach(sl => {
      const t = sl.teamObj;
      if (!t) return;
      lines.push(`รางวัล${AWARD_LABEL[sl.award]}`);
      lines.push(t.school);
      if (!hideNames(t.code)) lines.push(t.members.map(m => m.printName).join(' · '));
      lines.push('');
    });
    return lines.join('\n').trim() + '\n';
  }

  async function exportLevel(lv) {
    const list = slots(lv);
    const log = $('exportLog');
    let dir = null;
    if (window.showDirectoryPicker) {
      try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return; }
    }
    const write = async (path, blob) => {
      // no folder access: plain downloads, named by the file alone (the full-size copy says so in its name)
      const flat = path.split('/').pop().replace(/(\.\w+)$/, (path.indexOf('full-size/') === 0 ? '_ภาพเต็ม' : '') + '$1');
      if (!dir) { const a = el('a', { attrs: { href: URL.createObjectURL(blob), download: flat } }); document.body.appendChild(a); a.click(); a.remove(); await new Promise(r => setTimeout(r, 400)); return; }
      const parts = path.split('/');
      let d = dir;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable(); await w.write(blob); await w.close();
    };
    for (const sl of list) {
      log.textContent = `กำลังสร้างภาพ ${sl.n}/${list.length}…`;
      const c = await fullCanvas(chosen(sl.team).sha);
      const r = await Poster.render(jobFor(sl, c), 1);
      // level then award, e.g. "ประถม4-6_ชนะเลิศ_PZQ.jpg" (the team code keeps the four ชมเชย apart)
      const name = `${LEVEL_NAME[lv]}_${AWARD_LABEL[sl.award].replace(/\s+/g, '')}_${sl.teamObj.short}.jpg`;
      await write(`facebook/${LEVEL_FILE[lv]}/${name}`, await Photo.toBlob(Poster.facebookCopy(r.canvas), 0.92));
      await write(`full-size/${LEVEL_FILE[lv]}/${name}`, await Photo.toBlob(r.canvas, 0.95));
      r.canvas.width = r.canvas.height = 0;
    }
    await write(`facebook/${LEVEL_FILE[lv]}/${LEVEL_NAME[lv]}_caption.txt`, new Blob(['﻿' + captionText(lv)], { type: 'text/plain;charset=utf-8' }));
    log.textContent = dir ? `บันทึกแล้ว ${list.length} ภาพ ในโฟลเดอร์ที่เลือก (facebook/ สำหรับโพสต์, full-size/ สำหรับเก็บ)` : `ดาวน์โหลดแล้ว ${list.length} ภาพ`;
  }

  // ---------------------------------------------------------------- render + wiring
  function renderAll() {
    if (!Store.roster) return;
    renderLibrary();
    renderSlots();
    renderProof();
    $('posterNames').checked = posterNamesOn();
    $('fontStatus').textContent = Poster.font === 'PosterLocal' ? 'ใช้ฟอนต์จากเครื่องนี้' : 'ใช้ฟอนต์ Mitr (ฟรี)';
  }

  function wire() {
    $('phoneQrBtn').addEventListener('click', showPhoneQr);
    $('localFiles').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; guarded(() => uploadLocal(f)); });
    $('reloadPhotos').addEventListener('click', () => guarded(() => Store.loadState()));
    $('posterNames').addEventListener('change', e => guarded(async () => {
      const cur = Store.state['setting:posterNames'];
      await Store.set('setting:posterNames', e.target.checked, cur ? cur.v : 0);
    }));
    $('fontFile').addEventListener('change', e => guarded(async () => { if (e.target.files[0]) { await Poster.useLocalFont(e.target.files[0]); renderAll(); if (editor) schedulePreview(); } }));
    $('edPaper').addEventListener('change', e => { if (editor) { editor.paper = e.target.value; schedulePreview(); } });
    $('edFit').addEventListener('change', e => { if (editor) { editor.fit = e.target.value; schedulePreview(); } });
    $('edRotL').addEventListener('click', () => rotate(-90));
    $('edRotR').addEventListener('click', () => rotate(90));
    $('edReset').addEventListener('click', () => { if (editor) { editor.corners = [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]]; drawSource(); schedulePreview(); } });
    $('edSave').addEventListener('click', saveEditor);
    ['edTxtSchool', 'edTxtNames', 'edTxtSize', 'edTxtDy', 'edTxtDx'].forEach(id => $(id).addEventListener('input', readTextControls));
    $('edTxtReset').addEventListener('click', resetText);
    $('edClose').addEventListener('click', closeEditor);
    hookSourceCanvas();
    // Only while this tab is open; opening the tab renders it.
    const visible = () => !$('tab-posters').classList.contains('hidden');
    Store.on(() => { if (!editor && visible()) renderAll(); });
    const tabBtn = document.querySelector('#tabs button[data-tab="posters"]');
    if (tabBtn) tabBtn.addEventListener('click', () => { if (!editor) renderAll(); });
    Poster.loadMeta().catch(() => {});
  }

  window.PostersTab = { wire, renderAll, _test: { resolveTeam, proofHash, captionText } };
  wire();
})();
