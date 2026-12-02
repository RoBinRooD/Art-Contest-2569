// Public certificate page. Opened from the QR on the team slip (#t=<token>), or by searching a name, school or team code.
// Shows each team member's certificate as a real image (press and hold to save), with save/share buttons.
(function () {
  const { el, tag } = App;
  const $ = id => document.getElementById(id);
  const call = (action, payload) => Api.call(action, payload, { noKey: true, retries: 1 });

  if (/Line\/|FBAN|FBAV|Instagram|Messenger/i.test(navigator.userAgent)) $('inApp').classList.remove('hidden');

  function token() {
    const m = location.hash.match(/[#&]t=([a-z0-9]+)/);
    return m ? m[1] : '';
  }

  function showLookup(msg) {
    if (msg) $('status').textContent = msg;
  }

  async function load() {
    const t = token();
    $('team').replaceChildren(); $('certs').replaceChildren();
    if (!t) { showLookup('พิมพ์ชื่อ นามสกุล โรงเรียน หรือรหัสทีม ในช่องค้นหาด้านล่าง'); return; }
    $('status').textContent = 'กำลังโหลด…';
    let r;
    try { r = await call('cert', { token: t }); } catch (err) {
      showLookup(err.code === 'not_found' ? 'ลิงก์นี้ไม่ถูกต้อง ลองค้นด้วยชื่อ โรงเรียน หรือรหัสทีมด้านล่าง' : Api.message(err));
      return;
    }
    const box = $('certs');
    if (r.poster) {
      $('team').replaceChildren(el('h2', { text: `${r.school}` }), el('div', { cls: 'muted', text: `${r.level} · ทีม ${r.short}` }));
      box.appendChild(posterBlock({ token: t }, r.short));
    }
    if (!r.open && r.poster) { $('status').replaceChildren(el('div', { cls: 'banner ok', text: `ทีมนี้ได้รับรางวัล${r.award || ''} เกียรติบัตรรางวัลฉบับพิมพ์จะมอบให้ตามช่องทางที่ผู้จัดแจ้ง` })); return; }
    if (!r.open) { $('status').replaceChildren(el('div', { cls: 'banner warn', text: 'ยังไม่เปิดให้รับเกียรติบัตร ผู้จัดจะเปิดให้รับในวันงาน โปรดสแกนอีกครั้งภายหลัง' })); return; }
    if (!r.ready) { $('status').replaceChildren(el('div', { cls: 'banner warn', text: 'กำลังจัดทำเกียรติบัตรของทีมนี้ โปรดลองใหม่ภายหลัง' })); return; }
    $('status').replaceChildren();
    $('team').replaceChildren(el('h2', { text: `${r.school}` }), el('div', { cls: 'muted', text: `${r.level} · ทีม ${r.short}` }));
    if (r.award) box.appendChild(el('div', { cls: 'banner ok', text: `ทีมนี้ได้รับรางวัล${r.award} 🎉 เกียรติบัตรรางวัลฉบับพิมพ์จะมอบให้ตามช่องทางที่ผู้จัดแจ้ง ด้านล่างคือเกียรติบัตรเข้าร่วม` }));
    const hasCert = r.members.some(m => m.status === 'cert');
    if (hasCert) box.appendChild(el('p', { cls: 'muted', text: 'บันทึกรูป: กดปุ่มใต้รูป หรือกดค้างที่รูปแล้วเลือก "บันทึกรูปภาพ"' }));
    r.members.forEach(m => box.appendChild(memberBlock(t, m)));
  }

  /** The team's award poster with save/share buttons. */
  function posterBlock(by, short, quietIfNone, silent) {
    const block = el('div', { cls: 'cert' }, el('h3', { text: 'ภาพประกาศรางวัลของทีม' }));
    const slot = el('div', { cls: 'muted', text: 'กำลังโหลดภาพ…' });
    block.appendChild(slot);
    call('certPoster', by).then(r => {
      if (!short) $('team').replaceChildren(el('h2', { text: r.school }), el('div', { cls: 'muted', text: `${r.level} · ทีม ${r.short} · ${r.award}` }));
      slot.replaceWith(...imageWithSave(r.data, posterFileName(r), 'ภาพประกาศรางวัล'));
    }).catch(err => {
      if (!short && err.code === 'not_found' && quietIfNone) {
        block.remove();
        if (silent) return;
        $('lkMsg').textContent += ' · ไม่มีภาพประกาศของทีมนี้ (มีเฉพาะทีมที่ได้รางวัล และแอดมินเผยแพร่ภาพแล้ว)';
        return;
      }
      if (!short && err.code === 'not_found') { block.remove(); $('lkMsg').textContent = 'ไม่พบภาพประกาศของรหัสทีมนี้ (มีเฉพาะทีมที่ได้รางวัล และเผยแพร่แล้ว)'; return; }
      slot.replaceChildren(tag(Api.message(err), 'bad'));
    });
    return block;
  }

  /** "ประถม4-6_ชนะเลิศ_PZQ.jpg": level, then award, then the team code. */
  function posterFileName(r) {
    const level = String(r.level || '').replace(/^ระดับ/, '').replace(/ศึกษาปีที่\s*/, '').replace(/\s+/g, '');
    const award = String(r.award || '').replace(/\s+/g, '');
    return [level, award, r.short].filter(Boolean).join('_') + '.jpg';
  }

  function imageWithSave(b64, fileName, alt) {
    const blob = Photo.base64ToBlob(b64);
    const url = URL.createObjectURL(blob);
    const file = new File([blob], fileName, { type: 'image/jpeg' });
    const actions = el('div', { cls: 'row' }, el('a', { cls: 'btn', text: 'บันทึกรูป', attrs: { href: url, download: fileName } }));
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      actions.appendChild(el('button', { cls: 'secondary', text: 'แชร์ / บันทึกลงรูปภาพ', on: { click: () => navigator.share({ files: [file], title: alt }).catch(() => {}) } }));
    }
    return [el('img', { attrs: { src: url, alt } }), actions];
  }

  function memberBlock(t, m) {
    const block = el('div', { cls: 'cert' }, el('h3', { text: m.name + (m.role === 'teacher' ? ' (คุณครู)' : '') }));
    if (m.status === 'award') {
      block.appendChild(el('div', { cls: 'banner ok', text: `ทีมนี้ได้รับ${m.award ? 'รางวัล' + m.award : 'รางวัล'} เกียรติบัตรรางวัลฉบับพิมพ์จะมอบให้ตามช่องทางที่ผู้จัดแจ้ง` }));
      return block;
    }
    if (m.status === 'absent') {
      block.appendChild(el('div', { cls: 'banner warn', text: 'ไม่พบการบันทึกว่ามาร่วมกิจกรรม หากมาร่วมจริงโปรดติดต่อผู้จัดงาน' }));
      return block;
    }
    if (m.status !== 'cert') {
      block.appendChild(el('div', { cls: 'banner warn', text: 'กำลังจัดทำ โปรดลองใหม่ภายหลัง' }));
      return block;
    }
    const slot = el('div', { cls: 'muted', text: 'กำลังโหลดรูป…' });
    block.appendChild(slot);
    call('certImage', { token: t, sid: m.sid }).then(r => {
      const blob = Photo.base64ToBlob(r.data);
      const url = URL.createObjectURL(blob);
      const fileName = `เกียรติบัตร-${m.name.replace(/\s+/g, '-')}.jpg`;
      const file = new File([blob], fileName, { type: 'image/jpeg' });
      const actions = el('div', { cls: 'row' },
        el('a', { cls: 'btn', text: 'บันทึกรูป', attrs: { href: url, download: fileName } }));
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        actions.appendChild(el('button', { cls: 'secondary', text: 'แชร์ / บันทึกลงรูปภาพ', on: { click: () => navigator.share({ files: [file], title: 'เกียรติบัตร' }).catch(() => {}) } }));
      }
      slot.replaceWith(el('img', { attrs: { src: url, alt: 'เกียรติบัตรของ ' + m.name } }), actions);
    }).catch(err => { slot.replaceChildren(tag(Api.message(err), 'bad')); });
    return block;
  }

  /** Search by name, surname, school or team code. One team found: open it. Several: list them to pick from. */
  async function search() {
    const q = $('lkQ').value.trim();
    const results = $('lkResults');
    results.replaceChildren();
    if (q.replace(/\s+/g, '').length < 2) { $('lkMsg').textContent = 'พิมพ์อย่างน้อย 2 ตัวอักษร'; return; }
    $('lkMsg').textContent = 'กำลังค้นหา…';
    $('lkGo').disabled = true;
    try {
      const r = await call('certSearch', { q });
      if (!r.teams.length) {
        $('lkMsg').textContent = 'ไม่พบชื่อ โรงเรียน หรือรหัสทีมที่ตรงกัน ลองพิมพ์เฉพาะชื่อ หรือเฉพาะบางส่วนของชื่อโรงเรียน';
        // a team code whose certificates are not published yet may still have an award poster
        if (/^[A-Za-z0-9-]{2,30}$/.test(q)) { $('team').replaceChildren(); $('certs').replaceChildren(posterBlock({ code: q }, '', true, true)); $('status').textContent = ''; }
        return;
      }
      if (r.teams.length === 1) { $('lkMsg').textContent = ''; open(r.teams[0].token); return; }
      $('lkMsg').textContent = `พบ ${r.teams.length} ทีม${r.more ? ' (แสดงเฉพาะ ' + r.teams.length + ' ทีมแรก พิมพ์ให้เจาะจงขึ้น)' : ''} แตะทีมที่ต้องการ`;
      r.teams.forEach(t => results.appendChild(el('button', { cls: 'secondary result', on: { click: () => open(t.token) } },
        el('b', { text: t.names.join(' · ') }),
        el('span', { cls: 'muted', text: `${t.school} · ${t.level} · ทีม ${t.short}` }))));
    } catch (err) {
      if (err.code === 'not_open') {
        // certificates are not open yet, but a winning team's poster may already be there (by team code)
        $('lkMsg').textContent = 'ยังไม่เปิดให้รับเกียรติบัตร ผู้จัดจะเปิดให้รับในวันงาน';
        if (/^[A-Za-z0-9-]{2,30}$/.test(q)) { $('team').replaceChildren(); $('certs').replaceChildren(posterBlock({ code: q }, '', true)); $('status').textContent = ''; }
        return;
      }
      $('lkMsg').textContent = Api.message(err);
    } finally { $('lkGo').disabled = false; }
  }

  function open(token) {
    if (token === tokenNow()) load(); else location.hash = 't=' + token;
    $('status').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const tokenNow = token;

  $('lkGo').addEventListener('click', search);
  $('lkQ').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  window.addEventListener('hashchange', load);
  load();
})();
