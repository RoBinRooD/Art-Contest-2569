// Admin tab "เกียรติบัตร": render participation certificates on this computer, review them, publish to Drive,
// and open the public download page. The blank template is kept in the system's private Drive folder (admin only)
// and loaded automatically on any admin computer; it never appears on the public web.
(function () {
  const { el, tag, LEVEL_SHORT, AWARD_LABEL, Store } = App;
  const $ = id => document.getElementById(id);
  const NAME_BOX = { x0: 300, y0: 790, x1: 2039, y1: 1000 };   // measured on the 2339 x 1654 template
  let template = null, templateSig = '';

  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }

  /** Everyone gets the online participation certificate: every student and every coordinating teacher of every
   *  team, with or without a check-in record, winners included (they also get the printed award certificate). */
  function plan() {
    return Store.activeTeams().map(t => ({
      team: t,
      members: [
        ...t.members.map(m => ({ sid: m.sid, name: m.printName, status: 'cert', award: '', role: 'student' })),
        ...(t.teachers || []).map(m => { const o = Store.val('name:' + m.sid); return { sid: m.sid, name: o ? o.printName : m.name, status: 'cert', award: '', role: 'teacher' }; })
      ]
    }));
  }

  // Two centred lines in the name area: the student's name, and under it the school (smaller).
  const LAYOUT = 'name+school-v1';   // part of every certificate's hash: a layout change re-renders them all
  const fitFont = (ctx, text, maxW, from, to, step, weight) => {
    let px = from;
    for (; px > to; px -= step) { ctx.font = `${weight} ${px}px ${Poster.font}, sans-serif`; if (ctx.measureText(text).width <= maxW) break; }
    ctx.font = `${weight} ${px}px ${Poster.font}, sans-serif`;
    return px;
  };

  async function render(name, school, scale = 1, img = template, shift = 0) {
    await Poster.loadFonts();
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const sx = c.width / 2339, sy = c.height / 1654, maxW = (NAME_BOX.x1 - NAME_BOX.x0) * sx;
    const mid = ((NAME_BOX.y0 + NAME_BOX.y1) / 2) * sy + shift * c.height;
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const px = fitFont(ctx, name, maxW, 112 * sx, 56 * sx, 2 * sx, 600);
    ctx.fillText(name, c.width / 2, mid - 50 * sy);
    let spx = 0;
    if (school) {
      spx = fitFont(ctx, school, maxW, 66 * sx, 38 * sx, 2 * sx, 500);
      ctx.fillText(school, c.width / 2, mid + 62 * sy);
    }
    return { canvas: c, small: px < 76 * sx || (school && spx < 46 * sx) };
  }

  // setting:certGen is raised by "อัปโหลดใหม่ทั้งหมด": every hash changes, so every certificate is made and sent again
  // (for when files were deleted from the Drive folder by hand). 0 leaves the hashes as they always were.
  const certGen = () => Number(Store.val('setting:certGen')) || 0;
  const certHash = (name, school) => fnv(`${name}|${school}|${LAYOUT}|${certShift}|${Poster.font}|${templateSig}${certGen() ? '|g' + certGen() : ''}`);

  async function republishAll() {
    if (!(await App.confirmBox('สร้างและอัปโหลดเกียรติบัตรเข้าร่วมใหม่ทั้งหมด?\nใช้เมื่อไฟล์ในโฟลเดอร์ Drive ถูกลบหรือหาย ใช้เวลาราว 10–15 นาที และต้องเปิดหน้านี้ค้างไว้', 'อัปโหลดใหม่ทั้งหมด'))) return;
    await ensureTemplate();
    if (!template) throw new Error('ยังไม่มีเทมเพลต — อัปโหลดครั้งแรกในข้อ 1');
    const cur = Store.state['setting:certGen'];
    await Store.set('setting:certGen', certGen() + 1, cur ? cur.v : 0);
    await publish();
  }

  function renderSummary() {
    const box = $('certSummary');
    if (!Store.roster) return;
    const p = plan();
    const all = p.flatMap(x => x.members);
    const count = role => all.filter(m => m.role === role).length;
    const open = Store.val('setting:certOpen') === true;
    const done = all.filter(m => Store.val('cert:' + m.sid)).length;
    // uploaded, but the name (or the layout) changed since - e.g. a helper corrected a name on the phone
    const stale = templateSig ? p.reduce((n, x) => n + x.members.filter(m => { const c = Store.val('cert:' + m.sid); return c && c.hash !== certHash(m.name, x.team.school); }).length, 0) : 0;
    const noTeacher = p.filter(x => !x.members.some(m => m.role === 'teacher')).length;
    box.replaceChildren(...[
      el('div', { cls: 'stats' },
        ...[['นักเรียน', count('student') + ' ใบ'], ['คุณครู', count('teacher') + ' ใบ'], ['รวมทั้งหมด', all.length + ' ใบ'],
          ['อัปโหลดแล้ว', `${done} / ${all.length}`]].map(([l, v]) => el('div', { cls: 'stat' }, el('b', { text: String(v) }), l))),
      done < all.length ? el('div', { cls: 'banner warn', text: `ยังไม่ได้อัปโหลด ${all.length - done} ใบ — กด "อัปโหลดและเผยแพร่" (ทำล่วงหน้าก่อนวันงานได้ ไม่ต้องรอล็อกผล)` })
        : el('div', { cls: 'banner ok', text: 'อัปโหลดครบทุกคนแล้ว (ถ้าแก้ชื่อหรือเปลี่ยนตัวภายหลัง ให้กดอัปโหลดอีกครั้ง ระบบส่งเฉพาะใบที่เปลี่ยน)' }),
      stale ? el('div', { cls: 'banner bad', text: `มี ${stale} ใบที่ชื่อถูกแก้หลังอัปโหลด — กด "อัปโหลดและเผยแพร่" อีกครั้ง (ส่งเฉพาะใบที่เปลี่ยน)` }) : null,
      noTeacher ? el('div', { cls: 'banner warn', text: `${noTeacher} ทีมไม่มีชื่อครูในตารางรับสมัคร (ทีมเหล่านี้มีเฉพาะเกียรติบัตรนักเรียน)` }) : null,
      el('div', { cls: 'banner ' + (open ? 'ok' : 'warn'), text: open ? 'เปิดให้ดาวน์โหลดอยู่' : 'ยังไม่เปิดให้ดาวน์โหลด — ผู้เข้าร่วมสแกน QR แล้วจะยังไม่เห็นเกียรติบัตร' })].filter(Boolean));
    $('certOpen').textContent = open ? 'ปิดการดาวน์โหลด' : 'เปิดให้ดาวน์โหลด';
    $('certPublish').disabled = !template;
  }

  function showTemplate(img, label) {
    const okSize = img.naturalWidth === 2339 && img.naturalHeight === 1654;
    $('certTemplateStatus').replaceChildren(tag(okSize ? 'พร้อม' : 'ขนาดไม่ตรงเทมเพลตเดิม', okSize ? 'ok' : 'warn'), ` ${label} (${img.naturalWidth}×${img.naturalHeight})`);
  }

  /** Uploads a new template to the system (once); every admin computer then uses it. */
  async function loadTemplate(file) {
    $('certTemplateStatus').textContent = 'กำลังอัปโหลดเทมเพลตเข้าระบบ…';
    const img = await Photo.loadFile(file);
    const r = await Api.call('saveTemplate', { kind: 'participation', data: await Photo.blobToBase64(file), name: file.name,
      width: img.naturalWidth, height: img.naturalHeight, actor: App.actor() }, { timeoutMs: 120000 });
    template = img;
    templateSig = 'sha:' + r.sha;
    await Store.loadState();
    showTemplate(img, `${file.name} · เก็บในระบบแล้ว`);
    renderSummary();
  }

  /** Loads the stored template the first time it is needed on this computer. */
  let fetching = null;
  function ensureTemplate() {
    const stored = Store.val('template:participation');
    if (!stored) {
      if (!template) $('certTemplateStatus').textContent = 'ยังไม่มีเทมเพลตในระบบ — อัปโหลดครั้งเดียว';
      return Promise.resolve(template);
    }
    if (template && templateSig === 'sha:' + stored.sha) return Promise.resolve(template);
    if (!fetching) fetching = (async () => {
      $('certTemplateStatus').textContent = 'กำลังโหลดเทมเพลตจากระบบ…';
      try {
        const r = await Api.call('getTemplate', { kind: 'participation' }, { timeoutMs: 180000 });
        const img = (await templateFrom(r)).img;
        template = img; templateSig = 'sha:' + r.sha;
        showTemplate(img, `${stored.name || 'เทมเพลต'} · จากระบบ`);
        renderSummary();
        return img;
      } finally { fetching = null; }
    })();
    return fetching;
  }

  // ---------------------------------------------------------------- templates from the owner's Google Drive folder
  const KIND_LABEL = { participation: 'เกียรติบัตรผู้เข้าร่วม', award: 'เกียรติบัตรรางวัล (แบบเดียว)', 'award-1': 'ชนะเลิศ',
    'award-2': 'รองชนะเลิศอันดับ 1', 'award-3': 'รองชนะเลิศอันดับ 2', 'award-4': 'ชมเชย' };
  const STATUS_LABEL = { stored: ['เก็บเข้าระบบแล้ว', 'ok'], unchanged: ['มีอยู่แล้ว (ไม่เปลี่ยน)', 'ok'], duplicate_kind: ['ซ้ำประเภท — ใช้ไฟล์แรก', 'warn'],
    not_template: ['ไม่ใช่เทมเพลต (ข้าม)', 'muted'], too_big: ['ไฟล์ใหญ่เกิน 15 MB', 'bad'] };

  async function importFromDrive() {
    const box = $('tplResult');
    // empty = the saved link, else the folder set in the Apps Script (CONFIG.TEMPLATE_FOLDER_ID)
    const link = $('tplFolder').value.trim();
    box.textContent = 'กำลังดึงเทมเพลตจาก Google Drive…';
    let r;
    try { r = await Api.call('importTemplates', { folder: link, actor: App.actor() }, { retries: 0, timeoutMs: 300000 }); }
    catch (err) {
      if (err.code === 'not_found') throw new Error('ไม่พบโฟลเดอร์เทมเพลตใน Google Drive (ถูกย้าย/ลบ หรือบัญชี Apps Script เปิดไม่ได้) — ใช้เทมเพลตที่เก็บในระบบไว้แล้วแทน');
      throw err;
    }
    const cur = Store.state['setting:templateFolder'];
    if (link && Store.val('setting:templateFolder') !== link) await Store.set('setting:templateFolder', link, cur ? cur.v : 0);
    $('tplFolder').value = '';
    await Store.loadState();
    template = null; templateSig = '';           // the stored participation template may have changed
    await ensureTemplate();
    const kinds = new Set(r.templates.filter(t => t.status === 'stored' || t.status === 'unchanged').map(t => t.kind));
    box.replaceChildren(
      el('div', { cls: 'banner ' + (kinds.has('participation') ? 'ok' : 'warn'), text: `โฟลเดอร์ "${r.folderName}": พบเทมเพลต ${kinds.size} แบบ — ${[...kinds].map(k => KIND_LABEL[k]).join(' · ') || 'ไม่พบ'}` }),
      el('table', {}, el('tbody', {}, r.templates.map(t => el('tr', {},
        el('td', { text: t.name }), el('td', { text: (KIND_LABEL[t.kind] || '—') + (t.pdf ? ' (PDF)' : '') }),
        el('td', {}, tag(...(STATUS_LABEL[t.status] || [t.status, 'muted']))))))),
      ...r.notes.map(n => el('details', { attrs: { style: 'margin-top:8px' } },
        el('summary', { text: `ไฟล์ตั้งค่า: ${n.name}` }),
        el('button', { cls: 'link', text: 'คัดลอกข้อความ', on: { click: async () => { await navigator.clipboard.writeText(n.text); } } }),
        el('pre', { attrs: { style: 'max-height:240px;overflow:auto;white-space:pre-wrap;font-size:12px' }, text: n.text }))));
  }

  // ---------------------------------------------------------------- award certificates (printed)
  // Same name position as the participation certificate; a small up/down shift (setting:awardNameShift, share of
  // the height) fixes a template whose name line sits elsewhere.
  let nameShift = 0;
  // Participation certificate: the same kind of shift (setting:certNameShift); by default 2% lower than the
  // original name box, which left the name too close to the line above it on the real template.
  const CERT_SHIFT_DEFAULT = 0.02;
  let certShift = CERT_SHIFT_DEFAULT;
  const shiftText = v => v > 0 ? `ลง ${(v * 100).toFixed(0)}%` : v < 0 ? `ขึ้น ${(-v * 100).toFixed(0)}%` : 'ตำแหน่งเดิม';
  const AWARD_KINDS = ['award-1', 'award-2', 'award-3', 'award-4', 'award'];
  const awardTpl = {};   // kind -> {img, sha}

  // PDF templates (the printed award certificate) are drawn with PDF.js at print resolution (long side 3508 px,
  // 300 dpi on A4); the page size in points is kept so the exported PDF has the template's own page size.
  let pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) pdfjsReady = new Promise((resolve, reject) => {
      if (window.pdfjsLib) return resolve(window.pdfjsLib);
      const sc = document.createElement('script');
      sc.src = 'js/vendor/pdfjs/pdf.min.js';
      sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdfjs/pdf.worker.min.js'; resolve(window.pdfjsLib); };
      sc.onerror = () => { pdfjsReady = null; reject(new Error('โหลดตัวอ่าน PDF ไม่ได้')); };
      document.head.appendChild(sc);
    });
    return pdfjsReady;
  }

  async function pdfTemplate(base64) {
    const lib = await loadPdfJs();
    const bin = atob(base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const doc = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 3508 / Math.max(vp1.width, vp1.height) });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    doc.destroy();
    c.naturalWidth = c.width; c.naturalHeight = c.height;   // render() reads these like an <img>
    return { img: c, pageW: vp1.width, pageH: vp1.height };
  }

  async function templateFrom(r) {
    if (r.mime === 'application/pdf') return pdfTemplate(r.data);
    return { img: await Photo.loadFile(Photo.base64ToBlob(r.data, r.mime)) };
  }

  async function loadAwardTemplates() {
    for (const kind of AWARD_KINDS) {
      const stored = Store.val('template:' + kind);
      if (!stored) { delete awardTpl[kind]; continue; }
      if (awardTpl[kind] && awardTpl[kind].sha === stored.sha) continue;
      const r = await Api.call('getTemplate', { kind }, { timeoutMs: 180000 });
      awardTpl[kind] = { ...(await templateFrom(r)), sha: r.sha, pdf: r.mime === 'application/pdf' };
    }
  }
  // The award's own template or the general award one; a PDF (the printed certificate) wins over an image.
  const awardTplFor = a => [awardTpl['award-' + a], awardTpl.award].filter(Boolean).sort((x, y) => (y.pdf ? 1 : 0) - (x.pdf ? 1 : 0))[0] || null;
  const tplForAward = a => (awardTplFor(a) || {}).img || null;

  /** One award certificate per member of every winning team (a team of 3 = 3 certificates). Members recorded as
   *  absent are still listed, flagged for the admin to check. */
  function awardItems() {
    const out = [];
    App.LEVEL_ORDER.forEach((level, li) => Store.awardRows(level).filter(r => r.team).forEach(r => {
      const t = Store.team(r.team);
      if (!t) return;
      t.members.forEach(m => out.push({ level, li, award: r.award, order: r.order, team: t, name: m.printName, absent: App.isAbsent(t, m) }));
    }));
    return out.sort((a, b) => a.li - b.li || a.award - b.award || a.order - b.order);
  }

  async function awardPreview() {
    const msg = $('awardMsg'), grid = $('awardGrid');
    grid.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
    grid.replaceChildren();
    msg.textContent = 'กำลังโหลดเทมเพลตรางวัล…';
    await loadAwardTemplates();
    const items = awardItems();
    if (!items.length) { msg.textContent = 'ยังไม่มีผลรางวัล — ใส่ผลที่แท็บผลรางวัลก่อน (หรือใช้ "เตรียมข้อมูลทดสอบ" เพื่อลอง)'; return; }
    const missingTpl = [...new Set(items.filter(i => !tplForAward(i.award)).map(i => AWARD_LABEL[i.award]))];
    let done = 0;
    for (const it of items) {
      const img = tplForAward(it.award);
      const cell = el('div', { cls: 'cert-cell' });
      if (img) {
        const r = await render(it.name, it.team.school, 0.22, img, nameShift);
        const pic = el('img', { cls: 'cert-thumb', attrs: { alt: it.name } });
        pic.src = URL.createObjectURL(await Photo.toBlob(r.canvas, 0.8));
        r.canvas.width = r.canvas.height = 0;
        cell.append(pic);
        if (r.small) cell.append(tag('ชื่อหรือโรงเรียนยาว ตัวอักษรถูกย่อ', 'warn'));
      } else cell.append(tag('ไม่มีเทมเพลตของรางวัลนี้', 'bad'));
      if (it.absent) cell.append(tag('บันทึกว่าไม่มาแข่ง — ตรวจก่อนพิมพ์', 'warn'));
      cell.append(el('div', { cls: 'muted', text: `${App.LEVEL_SHORT[it.level]} · ${AWARD_LABEL[it.award]} · ${it.team.short} · ${it.team.school}` }));
      grid.appendChild(cell);
      if (++done % 10 === 0) msg.textContent = `กำลังสร้าง ${done}/${items.length} ใบ…`;
    }
    const teams = new Set(items.map(i => i.team.code)).size, absent = items.filter(i => i.absent).length;
    msg.textContent = `${items.length} ใบ จาก ${teams} ทีมที่ได้รางวัล (ใบละคน)${absent ? ` · ${absent} คนบันทึกว่าไม่มา (มีป้ายเตือน)` : ''}` +
      (missingTpl.length ? ` · ⚠ ไม่มีเทมเพลต: ${missingTpl.join(', ')} — ดึงเทมเพลตจาก Drive ในข้อ 1` : ' · ตรวจชื่อและตำแหน่งทุกใบ');
  }

  // Minimal PDF writer: one A4-landscape page per JPEG, the image filling the page (templates are A4 proportion).
  function pdfFromJpegs(jpegs) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let size = 0;
    const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
    const obj = (n, body) => { offsets[n] = size; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
    const n = jpegs.length;
    // page size: the PDF template's own, else A4 in the image's orientation
    const pageSize = j => j.pw ? [j.pw, j.ph] : (j.w >= j.h ? [841.89, 595.28] : [595.28, 841.89]);
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
    jpegs.forEach((j, i) => {
      const page = 3 + i * 3, content = page + 1, image = page + 2;
      const [W, H] = pageSize(j);
      const draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(page, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`));
      obj(content, () => { push(`<< /Length ${draw.length} >>\nstream\n`); push(draw); push('\nendstream'); });
      obj(image, () => { push(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.bytes.length} >>\nstream\n`); push(j.bytes); push('\nendstream'); });
    });
    const xref = size, count = 3 + n * 3;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let i = 1; i < count; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();

  /** PDFs per person in level/award folders, plus one print-ready PDF per level. */
  // Printed award certificates go straight into the system's Google Drive (no folder picker, no permission prompt):
  // one PDF per person in level/award folders, plus one print-ready PDF per level. Progress shows on the button
  // and in a banner. Pages are drawn at ~210 dpi on A4 (long side 2480 px) to keep each upload small.
  const PRINT_LONG_SIDE = 2480;

  async function awardExport() {
    const btn = $('awardExport'), label = btn.textContent;
    btn.disabled = true;
    try { await awardExportRun(); } finally { btn.disabled = false; btn.textContent = label; }
  }

  async function uploadPdf(folders, name, blob) {
    const data = await Photo.blobToBase64(blob);
    for (let attempt = 1; ; attempt++) {
      try { return await Api.call('saveAwardPdf', { folders, name, data, actor: App.actor() }, { timeoutMs: 300000, retries: 0 }); }
      catch (err) {
        if (attempt >= 3 || !TRANSIENT.includes(err.code)) throw err;
        await new Promise(r => setTimeout(r, 4000 * attempt));
      }
    }
  }

  async function awardExportRun() {
    const box = $('awardMsg'), btn = $('awardExport');
    const show = (t, done) => { box.replaceChildren(el('div', { cls: 'banner ' + (done ? 'ok' : 'warn'), text: t })); btn.textContent = done ? 'ส่งออกเสร็จ' : 'กำลังส่งออก…'; };
    if (!Store.locked()) throw new Error('ต้องล็อกผลรางวัลก่อนจึงส่งออกเกียรติบัตรรางวัลได้');
    if (!awardItems().length) throw new Error('ยังไม่มีผลรางวัล');
    show('กำลังโหลดเทมเพลตรางวัลจากระบบ (PDF อาจใช้เวลา 10–30 วินาที)…');
    await Promise.race([loadAwardTemplates(), new Promise((_, no) => setTimeout(() => no(new Error('โหลดเทมเพลตรางวัลนานเกิน 2 นาที — ลองกดอีกครั้ง')), 120000))]);
    const items = awardItems();
    const noTpl = items.filter(i => !tplForAward(i.award));
    if (noTpl.length) throw new Error('ยังไม่มีเทมเพลตของรางวัล: ' + [...new Set(noTpl.map(i => AWARD_LABEL[i.award]))].join(', '));
    const byLevel = {};
    let folderUrl = '';
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      show(`กำลังสร้างและอัปโหลดขึ้น Google Drive ${i + 1}/${items.length} ใบ… (อย่าปิดหน้านี้)`);
      const img = tplForAward(it.award);
      const scale = Math.min(1, PRINT_LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const r = await render(it.name, it.team.school, scale, img, nameShift);
      const blob = await Photo.toBlob(r.canvas, 0.9);
      const t = awardTplFor(it.award);
      const jpeg = { bytes: new Uint8Array(await blob.arrayBuffer()), w: r.canvas.width, h: r.canvas.height, pw: t.pageW, ph: t.pageH };
      r.canvas.width = r.canvas.height = 0;
      const lv = `${it.li + 1}_${App.LEVEL_SHORT[it.level]}`;
      // one flat folder, named so the files sort in print order: level → award → team → person
      const seq = String(i + 1).padStart(3, '0');
      folderUrl = (await uploadPdf([], `${seq}_${App.LEVEL_SHORT[it.level]}_${AWARD_LABEL[it.award]}_${safeName(it.team.short + '_' + it.name)}.pdf`, pdfFromJpegs([jpeg]))).folderUrl || folderUrl;
      (byLevel[lv] = byLevel[lv] || []).push(jpeg);
    }
    for (const [lv, list] of Object.entries(byLevel)) {
      show(`กำลังรวมไฟล์สำหรับพิมพ์ ${lv} (${list.length} หน้า) และอัปโหลด…`);
      folderUrl = (await uploadPdf([], `000_รวมพิมพ์_${lv}.pdf`, pdfFromJpegs(list))).folderUrl || folderUrl;
    }
    show(`เสร็จ: ${items.length} ใบ อยู่ในโฟลเดอร์ Drive "เกียรติบัตรรางวัล PDF (ฉบับพิมพ์)" โฟลเดอร์เดียว เรียงตามลำดับพิมพ์ + ไฟล์รวมพิมพ์ของแต่ละระดับ (000_รวมพิมพ์_…)`, true);
    if (folderUrl) box.appendChild(el('a', { cls: 'btn', text: 'เปิดโฟลเดอร์ใน Google Drive', attrs: { href: folderUrl, target: '_blank', rel: 'noopener', style: 'margin-top:8px;display:inline-block' } }));
  }

  async function saveNameShift(delta) {
    nameShift = Math.round((nameShift + delta) * 1000) / 1000;
    const cur = Store.state['setting:awardNameShift'];
    await Store.set('setting:awardNameShift', nameShift, cur ? cur.v : 0);
    $('awardShift').textContent = 'ตำแหน่งชื่อ: ' + shiftText(nameShift);
    await awardPreview();
  }

  async function preview() {
    await ensureTemplate();
    if (!template) { $('certPreviewMsg').textContent = 'ยังไม่มีเทมเพลต — อัปโหลดครั้งแรกในข้อ 1'; return; }
    const grid = $('certGrid');
    grid.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
    grid.replaceChildren();
    const items = plan().flatMap(x => x.members.filter(m => m.status === 'cert').map(m => ({ ...m, team: x.team })));
    $('certPreviewMsg').textContent = `กำลังสร้าง ${items.length} ใบ…`;
    // Each thumbnail becomes a small JPEG and its canvas is freed: a thousand live canvases would exhaust the
    // browser's memory on a big contest.
    let done = 0;
    for (const it of items) {
      const r = await render(it.name, it.team.school, 0.22, template, certShift);
      const img = el('img', { cls: 'cert-thumb', attrs: { alt: it.name, loading: 'lazy' } });
      img.src = URL.createObjectURL(await Photo.toBlob(r.canvas, 0.8));
      r.canvas.width = r.canvas.height = 0;
      grid.appendChild(el('div', { cls: 'cert-cell' }, img,
        el('div', { cls: 'muted', text: `${it.role === 'teacher' ? 'ครู · ' : ''}${it.team.short} · ${it.team.school}` }), r.small ? tag('ชื่อหรือโรงเรียนยาว ตัวอักษรถูกย่อ', 'warn') : null));
      if (++done % 20 === 0) $('certPreviewMsg').textContent = `กำลังสร้าง ${done}/${items.length} ใบ…`;
    }
    $('certPreviewMsg').textContent = `${items.length} ใบ · ตรวจชื่อทุกใบก่อนเผยแพร่`;
  }

  const PUBLISH_WORKERS = 3;                       // parallel uploads; Apps Script handles a few at once
  const TRANSIENT = ['busy', 'timeout', 'network', 'server_error', 'not_json'];

  async function publishOne(it, hash) {
    const r = await render(it.name, it.team.school, 1, template, certShift);
    const data = await Photo.blobToBase64(await Photo.toBlob(r.canvas, 0.88));
    r.canvas.width = r.canvas.height = 0;
    for (let attempt = 1; ; attempt++) {
      try {
        return await Api.call('publishCert', { sid: it.sid, code: it.team.code, data, hash, actor: App.actor() }, { timeoutMs: 120000 });
      } catch (err) {
        if (attempt >= 3 || !TRANSIENT.includes(err.code)) throw err;
        await new Promise(res => setTimeout(res, 3000 * attempt));
      }
    }
  }

  async function publish() {
    const msg = $('certPublishMsg');
    const btn = $('certPublish');
    btn.disabled = true;
    try {
      // Fresh state first, so a second press after an interruption skips everything already uploaded.
      msg.textContent = 'กำลังตรวจว่าอัปโหลดอะไรไปแล้วบ้าง…';
      await Store.loadState();
      await ensureTemplate();
      if (!template) throw new Error('ยังไม่มีเทมเพลต — อัปโหลดครั้งแรกในข้อ 1');
      const p = plan();
      const items = p.flatMap(x => x.members.filter(m => m.status === 'cert').map(m => ({ ...m, team: x.team })));
      const todo = [];
      let sent = 0, same = 0;
      items.forEach(it => {
        const hash = certHash(it.name, it.team.school);
        const cur = Store.val('cert:' + it.sid);
        if (cur && cur.hash === hash) same++; else todo.push({ it, hash });
      });
      const failed = [];
      const started = Date.now();
      let next = 0;
      const show = () => {
        const finished = sent + failed.length, left = todo.length - finished;
        const eta = finished ? Math.ceil((Date.now() - started) / finished * left / 60000) : null;
        msg.textContent = `กำลังอัปโหลด ${finished}/${todo.length} ใบ (ไม่เปลี่ยน ${same} ใบ)${eta ? ` · เหลืออีกราว ${eta} นาที` : ''} — อย่าปิดหน้านี้`;
      };
      show();
      await Promise.all(Array.from({ length: PUBLISH_WORKERS }, async () => {
        while (next < todo.length) {
          const { it, hash } = todo[next++];
          try { const res = await publishOne(it, hash); if (res.unchanged) same++; else sent++; }
          catch (err) { failed.push(`${it.team.short} ${it.name} (${Api.message(err)})`); }
          show();
        }
      }));
      if (failed.length) {
        await Store.loadState();
        msg.textContent = `อัปโหลดสำเร็จ ${sent} ใบ · ไม่สำเร็จ ${failed.length} ใบ: ${failed.slice(0, 5).join(' · ')}${failed.length > 5 ? ' …' : ''} — กด "เผยแพร่" อีกครั้ง ระบบจะทำต่อเฉพาะใบที่ยังไม่สำเร็จ`;
        return;
      }
      await finishPublish(p, sent, same);
    } finally {
      btn.disabled = !template;
    }
  }

  async function finishPublish(p, sent, same) {
    const msg = $('certPublishMsg');
    msg.textContent = 'กำลังบันทึกรายชื่อของแต่ละทีม…';
    await Api.call('publishTeams', {
      teams: p.map(x => ({ code: x.team.code, members: x.members.map(m => ({ sid: m.sid, name: m.name, status: m.status, award: m.award })) })),
      actor: App.actor()
    }, { timeoutMs: 120000 });
    await Store.loadState();
    msg.textContent = `เสร็จ: อัปโหลดใหม่ ${sent} ใบ · ไม่เปลี่ยน ${same} ใบ · บันทึก ${p.length} ทีม`;
  }

  async function toggleOpen() {
    const cur = Store.state['setting:certOpen'];
    const open = Store.val('setting:certOpen') === true;
    if (!open && !(await App.confirmBox('เปิดให้ครูดาวน์โหลดเกียรติบัตร? ตรวจรายชื่อครบแล้วใช่ไหม'))) return;
    await Store.set('setting:certOpen', !open, cur ? cur.v : 0);
  }

  async function showLinks() {
    const r = await Api.call('tokens');
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    $('certLinkList').replaceChildren(...Store.activeTeams().map(t => {
      const url = `${base}cert.html?openExternalBrowser=1#t=${r.tokens[t.code]}`;
      return el('div', { cls: 'row', attrs: { style: 'margin:4px 0' } },
        el('b', { cls: 'code', text: t.short }), el('span', { text: `${LEVEL_SHORT[t.levelKey]} · ${t.school}` }),
        el('button', { cls: 'link', text: 'คัดลอกลิงก์', on: { click: async () => { await navigator.clipboard.writeText(url); } } }));
    }));
  }

  async function guarded(fn, msgEl) {
    try { await fn(); } catch (err) {
      const m = err.code ? Api.message(err) : String(err.message || err);
      (msgEl ? $(msgEl) : $('globalBanner')).textContent = m;
    }
  }

  $('certTemplate').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) guarded(() => loadTemplate(f), 'certTemplateStatus'); });
  // One QR for everybody at the event: opens the certificate page, where they type team code + the teacher's last 4 phone digits.
  $('certQrBtn').addEventListener('click', () => {
    const url = location.origin + location.pathname.replace(/[^/]*$/, '') + 'cert.html?openExternalBrowser=1';
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const holder = el('div', { cls: 'qrbox' });
    holder.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 4 });   // SVG from the QR library, no sheet data
    $('certQr').replaceChildren(holder, el('div', { cls: 'muted', text: url }),
      el('button', { cls: 'link', text: 'ซ่อน QR', on: { click: () => $('certQr').replaceChildren() } }));
  });
  $('certPreview').addEventListener('click', () => guarded(preview, 'certPreviewMsg'));
  $('awardPreview').addEventListener('click', () => guarded(awardPreview, 'awardMsg'));
  $('awardExport').addEventListener('click', () => guarded(awardExport, 'awardMsg'));
  $('awardUp').addEventListener('click', () => guarded(() => saveNameShift(-0.01), 'awardMsg'));
  $('awardDown').addEventListener('click', () => guarded(() => saveNameShift(0.01), 'awardMsg'));
  Store.on(() => {
    const v = Store.val('setting:awardNameShift'); nameShift = typeof v === 'number' ? v : 0;
    const w = Store.val('setting:certNameShift'); certShift = typeof w === 'number' ? w : CERT_SHIFT_DEFAULT;
    $('awardShift').textContent = 'ตำแหน่งชื่อ: ' + shiftText(nameShift);
    $('certShift').textContent = 'ตำแหน่งชื่อ: ' + shiftText(certShift);
  });
  async function saveCertShift(delta) {
    certShift = Math.round((certShift + delta) * 1000) / 1000;
    const cur = Store.state['setting:certNameShift'];
    await Store.set('setting:certNameShift', certShift, cur ? cur.v : 0);
    await preview();
  }
  $('certUp').addEventListener('click', () => guarded(() => saveCertShift(-0.01), 'certPreviewMsg'));
  $('certDown').addEventListener('click', () => guarded(() => saveCertShift(0.01), 'certPreviewMsg'));
  $('tplImport').addEventListener('click', () => guarded(importFromDrive, 'tplResult'));
  $('certPublish').addEventListener('click', () => guarded(publish, 'certPublishMsg'));
  $('certRepublish').addEventListener('click', () => guarded(republishAll, 'certPublishMsg'));
  $('certOpen').addEventListener('click', () => guarded(toggleOpen, 'certPublishMsg'));
  $('certLinks').addEventListener('click', () => guarded(showLinks));
  // Only while this tab is open; opening the tab renders it.
  const certsVisible = () => !$('tab-certs').classList.contains('hidden');
  // Links to the four Drive folders (participation / award PDF / posters / templates), loaded once per page.
  const FOLDER_LABEL = { participation: 'เกียรติบัตรผู้เข้าร่วม (ออนไลน์)', awardPdf: 'เกียรติบัตรรางวัล PDF', posters: 'ภาพประกาศรางวัล', templates: 'เทมเพลต (ห้ามแชร์)' };
  let foldersShown = false;
  async function showFolders() {
    if (foldersShown) return;
    foldersShown = true;
    try {
      const r = await Api.call('driveFolders', {}, { timeoutMs: 120000 });
      $('driveFolders').replaceChildren(...Object.keys(FOLDER_LABEL).filter(k => r.folders[k]).map(k =>
        el('a', { cls: 'btn ' + (k === 'templates' ? 'secondary' : ''), text: '📁 ' + FOLDER_LABEL[k], attrs: { href: r.folders[k].url, target: '_blank', rel: 'noopener', title: r.folders[k].name } })));
    } catch (err) { foldersShown = false; $('driveFolders').textContent = Api.message(err); }
  }

  // The first time the tab opens on this page load, the templates are pulled from Drive by themselves.
  let autoImported = false;
  const onShow = () => {
    renderSummary();
    showFolders();
    const load = () => ensureTemplate().catch(err => { $('certTemplateStatus').textContent = Api.message(err); });
    if (!autoImported) {
      autoImported = true;
      // whatever happens with Drive, the templates already stored in the system are still loaded
      guarded(importFromDrive, 'tplResult').finally(load);
      return;
    }
    load();
  };
  Store.on(() => { if (certsVisible()) onShow(); });
  const tabBtn = document.querySelector('#tabs button[data-tab="certs"]');
  if (tabBtn) tabBtn.addEventListener('click', onShow);
  window.CertsTab = { plan, render, _setTemplate: (img, sig) => { template = img; templateSig = sig; renderSummary(); } };
})();
