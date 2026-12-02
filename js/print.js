// Print pack. Every sheet is built from the live roster at the moment the page is opened,
// and every page carries the data time in its footer. ?demo=1 shows fictional data (no key needed).
(function () {
  const { el, LEVEL_ORDER, LEVEL_SHORT, LEVEL_FULL, AWARD_LABEL, DEFAULT_HM, Store, sortTeams } = App;
  const $ = id => document.getElementById(id);
  const DEMO = new URLSearchParams(location.search).has('demo');
  // ?new=1: only the teams added at the event (walk-ins), for a print run separate from the sheets printed before
  const ONLY_NEW = new URLSearchParams(location.search).has('new');
  const activeTeams = () => Store.activeTeams().filter(t => !ONLY_NEW || t.walkin);
  const SPARE_STICKERS_PER_LEVEL = 3;
  const SPARE_CARDS_PER_LEVEL = 2;
  let tokens = {};

  // ---------------------------------------------------------------- QR as crisp SVG
  function qrSvg(text, mode) {
    const qr = qrcode(0, 'Q');
    qr.addData(text, mode || 'Byte');
    qr.make();
    const n = qr.getModuleCount(), q = 4, size = n + q * 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#fff');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d); p.setAttribute('fill', '#000');
    svg.append(bg, p);
    return svg;
  }

  function certUrl(token) {
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return `${base}cert.html?openExternalBrowser=1#t=${token}`;
  }

  const teamsByLevel = level => activeTeams().filter(t => t.levelKey === level);

  // ---------------------------------------------------------------- sections
  function slips() {
    const teams = activeTeams();
    const sameSchoolLevel = {};
    teams.forEach(t => { const k = t.levelKey + '|' + t.school; sameSchoolLevel[k] = (sameSchoolLevel[k] || 0) + 1; });
    return teams.map(t => {
      const rows = t.members.map((m, i) => el('tr', {},
        el('td', { cls: 'box', text: String(i + 1) }),
        el('td', {}, el('div', { text: m.printName }),
          m.titleState === 'none' && m.script !== 'latin' ? el('div', { cls: 'untitled', text: 'ไม่มีคำนำหน้า โปรดวง: เด็กชาย / เด็กหญิง / นาย / นางสาว' }) : null,
          m.titleState === 'none' && m.script === 'latin' ? el('div', { cls: 'untitled', text: 'No title — please circle: Mr. / Ms. / Miss / Master · โปรดตรวจตัวสะกด' }) : null,
          m.titleState === 'check' ? el('div', { cls: 'untitled', text: 'ชื่อปนไทย-อังกฤษ โปรดเขียนชื่อที่ถูกต้องในช่องแก้ไข' }) : null),
        el('td', { cls: 'fix' }),
        el('td', { cls: 'box', text: '☐' })));
      const token = tokens[t.code];
      return el('div', { cls: 'slip' },
        el('div', { cls: 'slip-head' },
          el('div', { cls: 'code', text: t.short }),
          el('div', { cls: 'meta' }, el('div', { cls: 'school', text: t.school }), el('div', { text: LEVEL_FULL[t.levelKey] + ' · รหัส ' + t.code })),
          el('div', { cls: 'slip-tag', text: 'ใบทีม\nส่งคืนโต๊ะลงทะเบียน' })),
        el('table', {},
          el('thead', {}, el('tr', {}, el('th', { text: '#' }), el('th', { text: 'ชื่อที่จะพิมพ์บนเกียรติบัตร (โปรดตรวจ)' }),
            el('th', { text: 'ถ้าผิด แก้ไขเป็น' }), el('th', { text: 'ไม่มา ✓' }))),
          el('tbody', {}, rows)),
        sameSchoolLevel[t.levelKey + '|' + t.school] > 1 ? el('div', { cls: 'warn', text: '⚠ โรงเรียนนี้มีมากกว่า 1 ทีมในระดับนี้ — ตรวจรหัสบนสติกเกอร์ให้ตรงกับใบนี้' }) : null,
        el('div', { cls: 'lines' },
          el('span', { text: 'นักเรียนมาแข่งขัน ______ คน' }),
          el('span', { text: '☐ ไม่ประสงค์ให้เผยแพร่ชื่อนักเรียนในประกาศผลออนไลน์' })),
        el('div', { cls: 'sign', text: 'ลงชื่อครูผู้ควบคุม ...................................................   เวลา ..........' }),
        el('div', { cls: 'cut' }, el('span', { text: '✂ ฉีกส่วนล่างให้ครู' })),
        el('div', { cls: 'ticket' },
          token ? qrSvg(certUrl(token)) : el('div', { text: '(ไม่มีลิงก์)' }),
          el('div', {},
            el('div', { cls: 't1', text: 'เกียรติบัตรออนไลน์ผู้เข้าร่วมกิจกรรม' }),
            el('div', { cls: 't2', text: `ทีม ${t.short} · ${t.school}` }),
            el('div', { cls: 't2', text: 'สแกน QR นี้เพื่อรับเกียรติบัตรของนักเรียนในทีม (เปิดได้หลังประกาศผล)' }),
            el('div', { cls: 't2', text: 'โปรดเก็บหางบัตรนี้ไว้ ห้ามโพสต์ QR นี้ในที่สาธารณะ' }))));
    });
  }

  // Two slips per A4 sheet. A slip whose names do not fit its half page (big team, long names) gets a sheet of
  // its own at full height instead of being cut off or pushing every later slip out of step.
  function packSlips() {
    const all = [...$('out').querySelectorAll('.slip')];
    const tall = all.filter(s => s.scrollHeight > s.clientHeight + 1);
    tall.forEach(s => s.classList.add('tall'));
    const sheets = [];
    let open = null;
    all.forEach(s => {
      if (s.classList.contains('tall')) { sheets.push(el('div', { cls: 'slip-sheet' }, s)); return; }
      if (open && open.children.length < 2) { open.appendChild(s); return; }
      open = el('div', { cls: 'slip-sheet' }, s);
      sheets.push(open);
    });
    $('out').replaceChildren(...sheets);
    $('status').textContent = tall.length ? `พร้อมพิมพ์ · ${tall.length} ทีมชื่อยาวหรือคนเยอะ ใช้ใบเต็มหน้า` : $('status').textContent;
  }

  function stickers() {
    const labels = [];
    LEVEL_ORDER.forEach(level => {
      teamsByLevel(level).forEach(t => labels.push(el('div', { cls: 'label' },
        el('div', { cls: 'lv', text: LEVEL_SHORT[level] }), el('div', { cls: 'code', text: t.short }), el('div', { cls: 'full', text: t.code }))));
      for (let i = 0; i < (ONLY_NEW ? 0 : SPARE_STICKERS_PER_LEVEL); i++) labels.push(el('div', { cls: 'label' },
        el('div', { cls: 'lv', text: LEVEL_SHORT[level] + ' (สำรอง)' }), el('div', { cls: 'blank' }), el('div', { cls: 'full', text: 'เขียนรหัสด้วยปากกา' })));
    });
    const pages = [];
    for (let i = 0; i < labels.length; i += 21) pages.push(el('div', { cls: 'labels' }, labels.slice(i, i + 21)));
    return pages;
  }

  function cards() {
    const list = [];
    LEVEL_ORDER.forEach(level => {
      teamsByLevel(level).forEach(t => list.push(el('div', { cls: 'card' },
        qrSvg(t.code.toUpperCase(), /^[0-9A-Z $%*+\-./:]+$/.test(t.code.toUpperCase()) ? 'Alphanumeric' : 'Byte'),
        el('div', { cls: 'code', text: t.short }),
        el('div', { cls: 'lv', text: LEVEL_SHORT[level] }),
        el('div', { cls: 'note', text: 'ป้ายรหัสทีม — วางใต้ผลงานในทุกภาพที่ถ่าย ห้ามบังผลงาน' }))));
      for (let i = 0; i < (ONLY_NEW ? 0 : SPARE_CARDS_PER_LEVEL); i++) list.push(el('div', { cls: 'card' },
        el('div', { cls: 'blank', attrs: { style: 'width:70mm;height:30mm;border:0.5mm solid #000' } }),
        el('div', { cls: 'lv', text: LEVEL_SHORT[level] + ' (สำรอง — เขียนรหัสตัวใหญ่)' })));
    });
    const pages = [];
    for (let i = 0; i < list.length; i += 4) pages.push(el('div', { cls: 'cards' }, list.slice(i, i + 4)));
    return pages;
  }

  function judges() {
    return LEVEL_ORDER.map(level => {
      const rows = [];
      [1, 2, 3].forEach(a => rows.push([AWARD_LABEL[a]]));
      for (let i = 1; i <= DEFAULT_HM + 2; i++) rows.push([AWARD_LABEL[4] + ' ' + i]);
      const box = () => el('span', { cls: 'codebox' }, el('span'), el('span'), el('span'));
      const teams = teamsByLevel(level).slice().sort((a, b) => a.short.localeCompare(b.short));
      return el('div', { cls: 'break' },
        el('h1', { cls: 'doc', text: 'แบบฟอร์มผลการตัดสิน' }),
        el('h2', { cls: 'doc', text: LEVEL_FULL[level] + ' · ' + (window.APP_CONFIG.TITLE || '') }),
        el('table', { cls: 'form' },
          el('thead', {}, el('tr', {}, el('th', { text: 'รางวัล' }), el('th', { text: 'รหัสทีม (3 ตัว ดูจากสติกเกอร์หลังภาพ)' }), el('th', { text: 'หมายเหตุ' }))),
          el('tbody', {}, rows.map(r => el('tr', {}, el('td', { text: r[0] }), el('td', {}, box()), el('td'))))),
        el('div', { text: 'รางวัลที่ไม่มีผู้ได้รับ ให้เขียน "ไม่มี" ในช่องรหัส · ชมเชยที่ไม่ใช้ให้ขีดฆ่าทั้งแถว' }),
        // signatures stay on the same sheet as the results they sign, however long the code list below gets
        el('div', { cls: 'signs' },
          el('div', { text: 'ประธานกรรมการ' }), el('div', { text: 'กรรมการ' }), el('div', { text: 'กรรมการ' }), el('div', { text: 'วันที่ / เวลา' })),
        el('div', { cls: 'codes-title', text: `รหัสทีมทั้งหมดในระดับนี้ ${teams.length} ทีม (ใช้ตรวจว่าเขียนรหัสถูก — ขีดฆ่า = ทีมที่ไม่มาแข่ง):` }),
        el('div', { cls: 'codes' + (teams.length > 60 ? ' dense' : '') }, teams.map(t => el('span', { cls: 'code' + (Store.attend(t.code).state === 'absent' ? ' absent' : ''), text: t.short }))));
    });
  }

  function master() {
    return LEVEL_ORDER.map(level => el('div', { cls: 'break' },
      el('h1', { cls: 'doc', text: 'ใบรายชื่อรวม (สำรองเช็กอิน)' }),
      el('h2', { cls: 'doc', text: LEVEL_FULL[level] + ' · ใช้เมื่อระบบใช้ไม่ได้ ภายหลังให้คีย์เข้าแท็บเช็กอิน' }),
      el('table', { cls: 'form master' },
        el('thead', {}, el('tr', {}, ['รหัส', 'โรงเรียน', 'นักเรียน', 'มาครบ', 'ไม่มา', 'หมายเหตุ'].map(h => el('th', { text: h })))),
        el('tbody', {}, teamsByLevel(level).map(t => el('tr', { cls: 'avoid' },
          el('td', { cls: 'code', text: t.short }), el('td', { text: t.school }),
          el('td', {}, t.members.map(m => el('div', { text: m.printName }))),
          el('td', { text: '☐' }), el('td', { text: '☐' }), el('td')))))));
  }

  function station() {
    const li = t => el('li', { text: t });
    return [el('div', { cls: 'station' },
      el('h1', { cls: 'doc', text: 'คู่มือจุดถ่ายภาพผลงาน' }),
      el('h2', { cls: 'doc', text: 'กฎข้อเดียวที่ห้ามพลาด: ไม่มีป้ายรหัสทีมในภาพ = ไม่กดถ่าย' }),
      el('ol', {},
        li('ตั้งมือถือบนขาตั้ง ห่างบอร์ดตามเทปที่พื้น เลนส์อยู่ระดับกลางบอร์ด ขนานกับบอร์ด'),
        li('ตั้งกล้อง: ปิดแฟลช · โหมดถ่ายรูปธรรมดา (ไม่ใช่ Portrait ไม่ใส่ฟิลเตอร์) · เปิดเส้นตาราง · ใช้ปุ่ม 1x หรือ 2x เท่านั้น ห้าม 0.5x ห้ามถ่างนิ้วซูม'),
        li('iPhone: ตั้งค่า > กล้อง > รูปแบบ > "เข้ากันได้มากที่สุด" และปิด Live Photo'),
        li('คนถือภาพพลิกดูรหัส 3 ตัวที่สติกเกอร์หลังภาพ หยิบป้ายรหัสทีมที่ตรงกันมาหนีบไว้ใต้ผลงาน'),
        li('วางผลงานบนขอบบอร์ด เห็นครบ 4 มุม ผลงานกินพื้นที่ราว 80% ของภาพ ป้ายรหัสอยู่ในภาพแต่ไม่บังผลงาน'),
        li('แตะหน้าจอที่ผลงานเพื่อโฟกัส ถ่าย 2 ภาพ แล้วซูมดูว่าคมและอ่านรหัสบนป้ายได้'),
        li('ภาพที่สียังเปียกหรือมันเงา: วางราบกับพื้นใกล้หน้าต่าง ปิดไฟเพดาน ถ่ายตรงลงมา'),
        li('เก็บป้ายรหัสคืนเข้ากล่อง แล้วถ่ายผลงานถัดไป · ผลงานที่ได้รางวัลอยู่กับทีมงานจนกว่าแอดมินยืนยันว่ารูปครบ'),
        li('ตอนส่งรูป ถ้าหน้าส่งรูปขึ้น "รอกรอกรหัส" ให้ดูรหัส 3 ตัวบนป้ายในรูปนั้นแล้วกรอก ห้ามเดา ถ้าในรูปไม่มีป้ายให้กด "ส่งโดยไม่ระบุทีม"'),
        li('ห้ามส่งรูปผ่าน LINE (รูปจะถูกย่อ) ให้ส่งตามวิธีที่แอดมินกำหนด และห้ามลบรูปในเครื่องจนกว่าจะโพสต์ประกาศผลแล้ว')))];
  }

  function mc() {
    const out = [];
    if (!Store.locked()) out.push(el('div', { cls: 'draft', text: 'ร่าง — ยังไม่ล็อกผลรางวัล ห้ามใช้ประกาศจริง' }));
    out.push(el('h1', { cls: 'doc', text: 'รายชื่อผู้ได้รับรางวัล สำหรับพิธีกร' }));
    LEVEL_ORDER.forEach(level => {
      const rows = Store.awardRows(level).filter(r => r.team).sort((a, b) => b.award - a.award || a.order - b.order);
      const block = el('div', { cls: 'break' }, el('h2', { cls: 'doc', text: LEVEL_FULL[level] + ' (ประกาศจากชมเชยขึ้นไป)' }));
      rows.forEach(r => {
        const t = Store.team(r.team);
        if (!t) return;
        const present = { has: sid => !App.isAbsent(t, { sid }) };   // "(ไม่ได้มา)" only when check-in says so
        block.appendChild(el('div', { cls: 'avoid' },
          el('div', { cls: 'mc-award', text: AWARD_LABEL[r.award] + (r.award === 4 ? '' : '') }),
          el('div', { cls: 'mc-entry' },
            el('div', { cls: 'school', text: t.school + '  (ทีม ' + t.short + ')' }),
            t.members.map(m => el('div', { cls: present.has(m.sid) ? '' : 'absent', text: m.printName + (present.has(m.sid) ? '' : '  (ไม่ได้มา)') })))));
      });
      if (!rows.length) block.appendChild(el('div', { text: 'ยังไม่มีผลรางวัล' }));
      out.push(block);
    });
    return out;
  }

  // The same list on ONE landscape A4 sheet: a column per level; the type is shrunk until every column fits.
  function mc1() {
    const cols = LEVEL_ORDER.map(level => {
      const rows = Store.awardRows(level).filter(r => r.team).sort((a, b) => b.award - a.award || a.order - b.order);
      const col = el('div', { cls: 'mc1-col' }, el('div', { cls: 'mc1-level', text: LEVEL_FULL[level] }));
      rows.forEach(r => {
        const t = Store.team(r.team);
        if (!t) return;
        col.appendChild(el('div', { cls: 'mc1-entry' },
          el('div', { cls: 'mc1-award' }, AWARD_LABEL[r.award], el('span', { cls: 'mc1-code', text: ' · ทีม ' + t.short })),
          el('div', { cls: 'mc1-school', text: t.school }),
          t.members.map(m => el('div', { cls: App.isAbsent(t, m) ? 'absent' : '', text: m.printName + (App.isAbsent(t, m) ? '  (ไม่ได้มา)' : '') }))));
      });
      if (!rows.length) col.appendChild(el('div', { text: 'ยังไม่มีผลรางวัล' }));
      return col;
    });
    return [el('div', { cls: 'mc1' },
      el('div', { cls: 'mc1-head' }, el('b', { text: 'รายชื่อผู้ได้รับรางวัล สำหรับพิธีกร' }), ' · ประกาศจากชมเชยขึ้นไป (บนลงล่าง)',
        Store.locked() ? null : el('span', { cls: 'mc1-draft', text: '  ร่าง — ยังไม่ล็อกผลรางวัล ห้ามใช้ประกาศจริง' })),
      el('div', { cls: 'mc1-cols' }, cols))];
  }
  function fitMc1() {
    const box = $('out').querySelector('.mc1'), cols = box.querySelector('.mc1-cols');
    const fits = () => [...cols.children].every(c => c.scrollHeight <= cols.clientHeight + 1);
    for (let pt = 13; pt >= 7; pt -= 0.25) {
      box.style.fontSize = pt + 'pt';
      if (fits()) break;
    }
    $('status').textContent = fits() ? `พร้อมพิมพ์ · หน้าเดียว แนวนอน · ตัวอักษร ${parseFloat(box.style.fontSize)}pt`
      : '⚠ รายชื่อยาวเกินหน้าเดียว บรรทัดล่างจะถูกตัด — ใช้ "รายชื่อสำหรับพิธีกร" แบบหลายหน้าแทน';
  }

  // A4 sign with the one QR everybody can scan for the participation certificate.
  function certqr() {
    const url = location.origin + location.pathname.replace(/[^/]*$/, '') + 'cert.html?openExternalBrowser=1';
    const step = (n, t) => el('div', { cls: 'qr-step' }, el('b', { text: n }), el('span', { text: t }));
    return [el('div', { cls: 'qr-sign' },
      el('h1', { text: 'รับเกียรติบัตรออนไลน์' }),
      el('div', { cls: 'qr-sub', text: 'นักเรียนและคุณครูผู้เข้าร่วมทุกคน · ' + (window.APP_CONFIG.TITLE || '') }),
      el('div', { cls: 'qr-big' }, qrSvg(url)),
      step('1', 'สแกน QR ด้วยกล้องมือถือ (ถ้าเปิดใน LINE ให้เลือก "เปิดในเบราว์เซอร์")'),
      step('2', 'กรอกรหัสทีม 3 ตัว (บนใบทีม/สติกเกอร์) และเลข 4 ตัวท้ายเบอร์โทรคุณครูผู้ประสานงาน'),
      step('3', 'กด "บันทึกรูป" ใต้เกียรติบัตรของตัวเอง'),
      el('div', { cls: 'qr-note', text: 'คุณครู: สแกน QR บนหางบัตรใบทีมได้เลย ไม่ต้องกรอกอะไร' }))];
  }

  // One small tag per school, to cut out and staple onto that school's bundle of stickers and code cards.
  // Sorted by school name (ignoring the word โรงเรียน), numbered, 8 to an A4 sheet.
  function bundles() {
    const key = s => (s || '').replace(/\s+/g, ' ').trim();
    const sortKey = s => s.replace(/^โรงเรียน/, '').trim();
    const m = new Map();
    activeTeams().forEach(t => { const k = key(t.school) || '(ไม่ระบุโรงเรียน)'; if (!m.has(k)) m.set(k, []); m.get(k).push(t); });
    const schools = [...m.entries()].sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0]), 'th'));
    const tags = schools.map(([school, teams], i) => el('div', { cls: 'bundle' },
      el('div', { cls: 'b-top' }, el('span', { cls: 'b-no', text: `${i + 1}/${schools.length}` }), el('span', { cls: 'b-count', text: `${teams.length} ทีม · สติกเกอร์ ${teams.length} · ป้ายรหัส ${teams.length}` })),
      el('div', { cls: 'b-school' + (school.length > 34 ? ' long' : ''), text: school }),
      // up to 4 teams: each team's own certificate QR (opens that team directly, nothing to type);
      // more than that: the team codes, plus the one common QR (team code + last 4 digits of the teacher's phone)
      teams.length <= 4 && teams.every(t => tokens[t.code])
        ? el('div', { cls: 'b-qrs' + (teams.length === 4 ? ' q4' : '') }, teams.map(t => el('div', { cls: 'b-qr' }, qrSvg(certUrl(tokens[t.code])),
            el('div', {}, el('span', { cls: 'code', text: t.short }), ' ', el('span', { cls: 'b-lv', text: LEVEL_SHORT[t.levelKey] || t.levelKey })))))
        : el('div', { cls: 'b-mix' },
            el('div', { cls: 'b-teams' + (teams.length > 6 ? ' many' : '') }, teams.map(t => el('div', { cls: 'b-team' },
              el('span', { cls: 'code', text: t.short }), el('span', { cls: 'b-lv', text: LEVEL_SHORT[t.levelKey] || t.levelKey })))),
            el('div', { cls: 'b-qr common' }, qrSvg(location.origin + location.pathname.replace(/[^/]*$/, '') + 'cert.html?openExternalBrowser=1'),
              el('div', { cls: 'b-how', text: 'รหัสทีม + เลข 4 ตัวท้ายเบอร์ครู' }))),
      el('div', { cls: 'b-scan', text: 'สแกนรับเกียรติบัตรออนไลน์ นักเรียน + ครู (เปิดเมื่อผู้จัดประกาศ)' }),
      el('div', { cls: 'b-foot', text: [...new Set(teams.flatMap(t => t.teacherNames || []))].slice(0, 3).join(' · ') })));
    const pages = [];
    for (let i = 0; i < tags.length; i += 8) pages.push(el("div", { cls: "bundles" }, tags.slice(i, i + 8)));
    return pages;
  }

  const SECTIONS = { slips, stickers, cards, judges, master, station, mc, mc1, certqr, bundles };

  function render() {
    const name = (location.hash || '#slips').slice(1);
    const fn = SECTIONS[name] || slips;
    $('section').value = SECTIONS[name] ? name : 'slips';
    $('out').replaceChildren(...(ONLY_NEW && !activeTeams().length ? [el('p', { text: 'ยังไม่มีทีมหน้างาน (เพิ่มได้ที่หน้าแอดมิน แท็บรายชื่อ)' })] : fn()));
    if (fn === slips) packSlips();
    // a school with very many teams: squeeze its tag in steps until everything shows
    if (fn === bundles) $('out').querySelectorAll('.bundle').forEach(b => {
      for (const c of ['tight', 'tighter', 'noqr']) { if (b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1) break; b.classList.add(c); }
    });
    const r = Store.roster;
    const foot = `${DEMO ? 'ข้อมูลตัวอย่าง (ไม่ใช่ข้อมูลจริง) · ' : ''}ข้อมูลตาราง ณ ${App.dateTimeOf(r.readAt)} · ${r.counts.teams} ทีม · ${r.counts.students} คน · ระบบเกียรติบัตร 2569`;
    $('footer').textContent = foot;
    // On paper the footer goes in the page margin, so it never covers the last lines of a long list.
    if (fn === mc1) fitMc1();
    $('pageFooterStyle').textContent = `${fn === mc1 ? '@page { size: A4 landscape; } ' : ''}@page { @bottom-right { content: "${foot.replace(/["\\]/g, '')}"; font-size: 8pt; color: #555; } }`;
    document.title = $('section').selectedOptions[0].textContent + ' — พิมพ์';
    countCheck(name);
  }

  // Counts what is actually on the sheets against the live registration, so a print run is known to be complete.
  function countCheck(name) {
    const teams = activeTeams(), n = teams.length, out = $('out');
    const students = teams.reduce((a, t) => a + t.members.length, 0);
    const per = LEVEL_ORDER.map(k => `${LEVEL_SHORT[k]} ${teams.filter(t => t.levelKey === k).length}`).join(' · ');
    const uniq = sel => new Set([...out.querySelectorAll(sel)].map(e => e.textContent)).size;
    const made = {
      slips: ['ใบทีม', uniq('.slip .slip-head .code')],
      stickers: ['สติกเกอร์', uniq('.label .code')],
      cards: ['ป้ายรหัส', uniq('.card .code')],
      judges: ['รหัสในแบบฟอร์มกรรมการ', uniq('.codes .code')],
      master: ['แถวในใบรายชื่อรวม', uniq('table.master td.code')],
      bundles: ['ทีมบนป้ายแยกโรงเรียน', uniq('.bundle .code')]
    }[name];
    const r = Store.roster, box = $('countCheck'), parts = [];
    const banner = (kind, text) => parts.push(el('div', { attrs: { style: `padding:6px 10px;border-radius:6px;margin-top:6px;font-weight:600;color:#fff;background:${kind === 'ok' ? '#1e7a3c' : '#b3261e'}` }, text }));
    if (made) {
      const names = name === 'slips' ? out.querySelectorAll('.slip tbody tr').length : name === 'master' ? out.querySelectorAll('table.master td:nth-child(3) div').length : null;
      const ok = made[1] === n && (names === null || names === students);
      banner(ok ? 'ok' : 'bad', `${ok ? '✓ ครบ' : '✗ ไม่ครบ'}: ${made[0]} ${made[1]} จาก ${n} ${ONLY_NEW ? 'ทีมหน้างาน (เฉพาะทีมที่เพิ่มในวันงาน)' : 'ทีมในตารางรับสมัคร'}${names !== null ? ` · รายชื่อนักเรียน ${names} จาก ${students} คน` : ''} (${per})`);
    } else if (name !== 'station' && name !== 'certqr' && name !== 'mc1') {
      parts.push(el('div', { attrs: { style: 'margin-top:6px' }, text: `ตารางรับสมัคร: ${n} ทีม · ${students} คน (${per})` }));
    }
    if (r.fromSnapshot) banner('bad', 'อ่านตารางรับสมัครสดไม่สำเร็จ — กำลังใช้ข้อมูลสำรองครั้งก่อน อาจไม่ใช่ข้อมูลล่าสุด กดโหลดหน้านี้ใหม่ก่อนพิมพ์');
    if ((r.problems || []).length) banner('bad', `ตารางรับสมัครมี ${r.problems.length} แถวที่ต้องตรวจ (ดูแท็บรายชื่อในหน้าแอดมิน) — แก้ก่อนพิมพ์`);
    const cancelled = (r.counts && r.counts.cancelled) || 0;
    if (cancelled) parts.push(el('div', { attrs: { style: 'margin-top:6px' }, text: `ไม่รวมทีมที่ยกเลิก ${cancelled} ทีม` }));
    box.replaceChildren(...parts);
  }

  // ---------------------------------------------------------------- demo data (fictional)
  function loadDemo() {
    const schools = ['โรงเรียนตัวอย่างวิทยาคม', 'โรงเรียนบ้านสวนดอก', 'โรงเรียนดอยคำพิทยา', 'โรงเรียนแม่ปิงศึกษา'];
    const given = ['ปิ่นฟ้า', 'ฐิติวุฒิ', 'พิมพ์ชนก', 'กันต์ธีร์', 'ญาณิศา', 'ภูริณัฐ', 'น้ำผึ้ง', 'ศุภกฤต'];
    const family = ['ใจดี', 'ป้อมน้ำผึ้ง', 'กู้เกียรติญาณ', 'ศรีสุวรรณ', 'แสงจันทร์'];
    const teams = [];
    let n = 0;
    LEVEL_ORDER.forEach((lv, li) => {
      for (let i = 0; i < 5; i++) {
        const short = 'D' + li + String.fromCharCode(65 + i);
        const size = lv === 'primary' ? 3 : 2;
        teams.push({
          code: 'DEMO-' + short, short, levelKey: lv, school: schools[(i + li) % schools.length], statusClass: 'active', flags: [],
          members: Array.from({ length: size }, (_, k) => {
            n++;
            const title = lv === 'm4' ? (k % 2 ? 'นาย' : 'นางสาว') : (k % 2 ? 'เด็กชาย' : 'เด็กหญิง');
            const untitled = n % 7 === 0;
            return { sid: 'demo' + n, printName: (untitled ? '' : title) + given[n % given.length] + ' ' + family[n % family.length], titleState: untitled ? 'none' : 'auto' };
          })
        });
      }
    });
    Store.roster = { teams, readAt: new Date().toISOString().replace('Z', '+00:00'), counts: { teams: teams.length, students: teams.reduce((n, t) => n + t.members.length, 0) } };
    Store.state = {
      'attend:DEMO-D0A': { value: { state: 'present', absent: [] } },
      'attend:DEMO-D0B': { value: { state: 'partial', absent: ['demo4'] } },
      'attend:DEMO-D0E': { value: { state: 'absent', absent: [] } },
      'award:primary-1-1': { value: { level: 'primary', award: 1, order: 1, team: 'DEMO-D0A' } },
      'award:primary-4-1': { value: { level: 'primary', award: 4, order: 1, team: 'DEMO-D0B' } }
    };
    teams.forEach((t, i) => { tokens[t.code] = 'demotoken' + i; });
  }

  async function start() {
    $('section').addEventListener('change', () => { location.hash = $('section').value; });
    $('printBtn').addEventListener('click', () => window.print());
    window.addEventListener('hashchange', render);
    try {
      if (DEMO) {
        loadDemo();
      } else {
        await Store.loadAll();
        tokens = (await Api.call('tokens')).tokens;
      }
      $('status').textContent = DEMO ? 'โหมดตัวอย่าง' : 'พร้อมพิมพ์';
      render();
    } catch (err) {
      $('status').textContent = Api.message(err) + (err.code === 'bad_key' || err.code === 'no_api_url' ? ' — เปิดหน้าแอดมินและเชื่อมต่อก่อน' : '');
    }
  }
  start();
})();
