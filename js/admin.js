// Admin page: connect, self-test, live roster, check-in keying, award entry, lock.
(function () {
  const { el, tag, LEVEL_ORDER, LEVEL_SHORT, AWARD_LABEL, DEFAULT_HM, Store, timeOf } = App;
  const $ = id => document.getElementById(id);
  const REASONS = {
    no_code: 'แถวไม่มีรหัส', students_json: 'อ่านรายชื่อนักเรียนไม่ได้ (JSON เสีย)', duplicate_code: 'รหัสซ้ำ',
    short_clash: 'รหัส 3 ตัวท้ายซ้ำกับทีมอื่น', lookalike_code: 'รหัสคล้ายกันในระดับเดียวกัน (O/0, I/1 ฯลฯ)',
    student_in_two_teams: 'นักเรียนคนเดียวกันอยู่ 2 ทีม', unknown_level: 'ระดับชั้นไม่รู้จัก'
  };
  // [label, kind]: 'muted' = information only (valid as is), 'warn' = someone should look
  const WARN = {
    no_surname: ['ไม่มีนามสกุล', 'muted'], latin: ['ชื่อภาษาอังกฤษ', 'muted'],
    mixed_script: ['ชื่อปนไทย-อังกฤษ', 'warn'], title_vs_level: ['คำนำหน้าไม่เข้ากับระดับชั้น', 'warn']
  };
  const ATTEND = {
    present: ['มาครบ', 'ok'], partial: ['มาไม่ครบ', 'warn'], absent: ['ไม่มา', 'bad'], unknown: ['ยังไม่บันทึก', 'muted']
  };
  let currentTab = 'roster', ciLevel = 'all', awLevel = 'primary', editing = null;

  // ------------------------------------------------------------ helpers
  function flash(text, kind = 'bad') {
    const b = el('div', { cls: 'banner ' + kind, text });
    $('globalBanner').replaceChildren(b);
    if (kind !== 'bad') setTimeout(() => b.remove(), 4000);
  }

  async function guarded(fn) {
    try {
      await fn();
    } catch (err) {
      if (err.code === 'conflict') { await Store.loadState(); }
      let msg = Api.message(err);
      if (Array.isArray(err.detail) && err.code === 'cannot_lock') msg += ': ' + err.detail.slice(0, 8).join(' · ') + (err.detail.length > 8 ? ` และอีก ${err.detail.length - 8} รายการ` : '');
      flash(msg);
      if (err.code === 'bad_key') showConnected(false);
    }
  }

  function segButtons(container, items, current, onPick) {
    container.replaceChildren(...items.map(([k, label]) =>
      el('button', { cls: k === current ? 'active' : '', text: label, on: { click: () => onPick(k) } })));
  }

  // ------------------------------------------------------------ connection + tabs
  function showConnected(yes) {
    $('connect').classList.toggle('hidden', yes);
    $('tabs').classList.toggle('hidden', !yes);
    $('refresh').classList.toggle('hidden', !yes);
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('hidden', !yes || s.id !== 'tab-' + currentTab));
  }

  function showTab(name) {
    currentTab = name;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + name));
    try { sessionStorage.setItem('artcontest.tab', name); } catch (e) { /* ignore */ }
    renderAll();
  }

  async function saveConnection() {
    const url = $('apiUrl').value.trim();
    const key = $('adminKey').value.trim();
    const name = $('actorName').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) {
      $('connMsg').textContent = 'ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec';
      return;
    }
    if (!name) { $('connMsg').textContent = 'ใส่ชื่อผู้ใช้งาน'; return; }
    if (key.length < 20) { $('connMsg').textContent = 'ใส่คีย์แอดมินให้ครบ'; return; }
    Api.setUrl(url); Api.setKey(key); App.setActor(name);
    $('connMsg').textContent = 'กำลังทดสอบ…';
    try {
      await Store.loadAll();
      $('connMsg').textContent = '';
      $('adminKey').value = '';
      showConnected(true);
      showTab('roster');
      runTest();
    } catch (err) {
      $('connMsg').textContent = Api.message(err);
    }
  }

  async function refresh() {
    $('refresh').disabled = true;
    $('fresh').textContent = 'กำลังอ่านตาราง…';
    await guarded(() => Store.loadAll());
    $('refresh').disabled = false;
  }

  async function runTest() {
    const list = $('checks');
    list.replaceChildren(el('li', { cls: 'muted', text: 'กำลังทดสอบ…' }));
    try {
      const ping = await Api.call('ping', {}, { retries: 0 });
      const need = window.APP_CONFIG.REQUIRED_API_VERSION;
      const verOk = String(ping.version || '') === need;
      const r = await Api.call('selftest', {}, { retries: 0 });
      list.replaceChildren(
        el('li', {}, tag(verOk ? 'ผ่าน' : 'ไม่ผ่าน', verOk ? 'ok' : 'bad'), ` รุ่นโค้ด Apps Script — ${ping.version || 'ไม่ทราบ (รุ่นเก่า)'}${verOk ? '' : ' ต้องเป็นรุ่น ' + need + ' · ' + Api.message({ code: 'old_api' })}`),
        ...r.checks.map(c => el('li', {}, tag(c.ok ? 'ผ่าน' : 'ไม่ผ่าน', c.ok ? 'ok' : 'bad'), ' ' + c.name + ' — ' + c.detail)));
      list.appendChild(el('li', { cls: 'muted', text: 'เวลาตอบกลับ ' + r.ms + ' ms' }));
    } catch (err) {
      list.replaceChildren(el('li', {}, tag('ไม่ผ่าน', 'bad'), ' ' + Api.message(err)));
    }
  }

  // ------------------------------------------------------------ render all
  function renderAll() {
    const r = Store.roster;
    if (!r) return;
    $('fresh').textContent = `ข้อมูลตาราง ณ ${timeOf(r.readAt)} · ${r.counts.teams} ทีม · ${r.counts.students} คน · แถวมีปัญหา ${r.problems.length}`;
    // Only the visible tab is rebuilt: with hundreds of teams, rebuilding hidden tabs on every check-in tap
    // made the desk laptop stall. showTab() renders a tab when it is opened.
    if (currentTab === 'roster') renderRoster(r);
    if (currentTab === 'checkin') renderCheckin();
    if (currentTab === 'awards') renderAwards();
  }

  // ------------------------------------------------------------ roster tab
  function renderRoster(r) {
    const c = r.counts;
    $('rosterBanner').replaceChildren(r.fromSnapshot
      ? el('div', { cls: 'banner warn', text: `อ่านตารางสดไม่สำเร็จ (${Api.message({ code: r.liveError })}) — กำลังแสดงข้อมูลสำรอง ณ ${timeOf(r.readAt)}` })
      : el('div', { cls: 'banner ok', text: 'อ่านจากตารางรับสมัครตัวจริงเมื่อสักครู่ (ไม่ได้คัดลอกข้อมูล)' }));
    const stat = (label, value) => el('div', { cls: 'stat' }, el('b', { text: String(value) }), label);
    const sc = schoolRows();
    const teachers = new Set(Store.activeTeams().flatMap(t => (t.teacherNames || []).map(normName)));
    const stats = [stat('ทีม', c.teams), stat('นักเรียน', c.students), stat('โรงเรียน', sc.length), stat('ครูผู้ประสานงาน', teachers.size)];
    renderSchools(sc);
    LEVEL_ORDER.forEach(k => { const v = c.byLevel[k]; if (v) stats.push(stat(LEVEL_SHORT[k], `${v.teams} ทีม / ${v.students} คน`)); });
    stats.push(stat('ไม่มีคำนำหน้า', c.untitled), stat('ชื่อต้องตรวจ', c.check));
    if (c.unknownStatus) stats.push(stat('สถานะไม่รู้จัก', c.unknownStatus));
    if (c.cancelled) stats.push(stat('ยกเลิก', c.cancelled));
    $('stats').replaceChildren(...stats);
    $('problems').replaceChildren(...(r.problems.length
      ? [el('div', { cls: 'banner warn' }, el('b', { text: 'ต้องตรวจ: ' }),
          ...r.problems.map(p => el('div', { text: `${p.code} — ${REASONS[p.reason] || p.reason}${p.other ? ' (' + p.other + ')' : ''}` })))]
      : []));
    $('teams').replaceChildren(...App.sortTeams(r.teams).map(t => {
      const names = el('div');
      t.members.forEach(m => names.appendChild(memberLine(m)));
      const status = el('td', { cls: 'hide-sm' }, t.status);
      if (t.walkin) status.appendChild(tag('หน้างาน', 'ok'));
      if (t.statusClass === 'unknown') status.appendChild(tag('ไม่รู้จัก', 'warn'));
      if (t.statusClass === 'cancelled') status.appendChild(tag('ยกเลิก', 'bad'));
      t.flags.forEach(f => status.appendChild(tag(REASONS[f] || f, 'bad')));
      return el('tr', {},
        el('td', {}, el('div', { cls: 'code', text: t.short }), el('div', { cls: 'muted', text: t.code })),
        el('td', { text: LEVEL_SHORT[t.levelKey] || t.levelKey }),
        el('td', { text: t.school }),
        el('td', {}, names),
        status);
    }));
  }

  // Expected final turnout: people already here, plus the not-yet-recorded people
  // scaled by the share of recorded people who came. Before any record, assume everyone comes.
  function forecastStat(total, came, pending) {
    const recorded = total - pending;
    const rate = recorded ? came / recorded : 1;
    const expect = Math.round(came + pending * rate);
    const box = el('div', { cls: 'stat' }, el('b', { text: `≈ ${expect} คน` }), 'คาดว่าจะมาทั้งหมด');
    box.appendChild(el('div', { cls: 'muted', text: pending
      ? (recorded ? `อัตรามา ${Math.round(rate * 100)}% จาก ${recorded} คนที่บันทึกแล้ว · ช่วง ${came}–${came + pending} คน`
                  : 'ยังไม่มีการบันทึก จึงคิดว่ามาครบทุกคน')
      : 'บันทึกครบทุกทีมแล้ว (ตัวเลขจริง)' }));
    return box;
  }

  // ---- schools: one row per school name (as typed in the registration), with teams, students, levels, teachers
  const normName = s => String(s || '').replace(/\s+/g, ' ').trim();
  function schoolRows() {
    const m = new Map();
    Store.activeTeams().forEach(t => {
      const k = normName(t.school) || '(ไม่ระบุโรงเรียน)';
      const s = m.get(k) || { school: k, teams: 0, students: 0, levels: new Set(), teachers: new Set() };
      s.teams++; s.students += t.members.length; s.levels.add(LEVEL_SHORT[t.levelKey] || t.levelKey);
      (t.teacherNames || []).forEach(n => s.teachers.add(normName(n)));
      m.set(k, s);
    });
    return [...m.values()].sort((a, b) => b.teams - a.teams || a.school.localeCompare(b.school, 'th'));
  }
  function renderSchools(rows) {
    $('schools').replaceChildren(...rows.map((s, i) => el('tr', {},
      el('td', { text: String(i + 1) }), el('td', { text: s.school }), el('td', { text: String(s.teams) }), el('td', { text: String(s.students) }),
      el('td', { text: [...s.levels].join(', ') }), el('td', { cls: 'hide-sm', text: [...s.teachers].join(', ') }))));
  }
  function downloadSchoolsCsv() {
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    const lines = [['ลำดับ', 'โรงเรียน', 'ทีม', 'นักเรียน', 'ระดับ', 'ครูผู้ประสานงาน'].map(q).join(',')]
      .concat(schoolRows().map((s, i) => [i + 1, s.school, s.teams, s.students, [...s.levels].join(', '), [...s.teachers].join(', ')].map(q).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = el('a', { attrs: { href: URL.createObjectURL(blob), download: 'รายชื่อโรงเรียน.csv' } });
    document.body.appendChild(a); a.click(); a.remove();
  }

  function memberLine(m) {
    const line = el('div', {}, m.printName);
    if (m.titleState === 'none') line.appendChild(tag('ไม่มีคำนำหน้า', 'warn'));
    if (m.titleState === 'check') line.appendChild(tag('ต้องตรวจ', 'bad'));
    m.warnings.filter(w => WARN[w]).forEach(w => line.appendChild(tag(WARN[w][0], WARN[w][1])));
    if (!m.idOk) line.appendChild(tag(m.script === 'latin' ? 'ไม่มีเลขบัตร 13 หลัก' : 'เลขบัตรไม่ครบ', m.script === 'latin' ? 'muted' : 'warn'));
    return line;
  }

  // ------------------------------------------------------------ check-in tab
  function renderCheckin() {
    segButtons($('ciLevels'), [['all', 'ทุกระดับ'], ...LEVEL_ORDER.map(k => [k, LEVEL_SHORT[k]])], ciLevel, k => { ciLevel = k; renderCheckin(); });
    const q = $('ciSearch').value.trim();
    const all = Store.activeTeams();
    const inLevel = all.filter(t => ciLevel === 'all' || t.levelKey === ciLevel);
    const shown = inLevel.filter(t => !q || App.fold(t.short).includes(App.fold(q)) || t.school.includes(q));

    // Teams and people per attendance state; for 'partial' the people are the ones who came.
    const teams = { present: 0, partial: 0, absent: 0, unknown: 0 };
    const people = { present: 0, partial: 0, absent: 0, unknown: 0 };
    let total = 0, came = 0;
    inLevel.forEach(t => {
      const st = Store.attend(t.code).state, here = App.presentMembers(t).length;
      teams[st]++; total += t.members.length; came += here;
      people[st] += st === 'partial' ? here : t.members.length;
    });
    const stat = (label, value) => el('div', { cls: 'stat' }, el('b', { text: String(value) }), label);
    const tp = (st) => `${teams[st]} ทีม / ${people[st]} คน`;
    $('ciStats').replaceChildren(
      stat('ผู้เข้าร่วมที่มาแล้ว', `${came} / ${total} คน`),
      stat('ทั้งหมด', `${inLevel.length} ทีม / ${total} คน`),
      stat('มาครบ', tp('present')), stat('มาไม่ครบ (นับคนที่มา)', tp('partial')),
      stat('ไม่มา', tp('absent')), stat('ยังไม่บันทึก', tp('unknown')),
      stat('คนที่ไม่มา', `${total - came - people.unknown} คน`),
      forecastStat(total, came, people.unknown));

    $('ciList').replaceChildren(...shown.map(teamCheckinCard));
  }

  function teamCheckinCard(t) {
    const a = Store.attend(t.code);
    const [label, kind] = ATTEND[a.state];
    const head = el('div', { cls: 'ci-head' },
      el('span', { cls: 'code big', text: t.short }),
      el('div', { cls: 'ci-school' }, el('div', { text: t.school }), el('div', { cls: 'muted', text: LEVEL_SHORT[t.levelKey] + ' · ' + t.members.length + ' คน' })),
      tag(label, kind));
    const card = el('div', { cls: 'ci-card ' + a.state }, head);

    if (editing === t.code) {
      const boxes = t.members.map(m => {
        const cb = el('input', { attrs: { type: 'checkbox' } });
        cb.checked = a.absent.includes(m.sid);
        return { m, cb };
      });
      card.appendChild(el('div', { cls: 'muted', text: 'ติ๊กคนที่ไม่มา' }));
      boxes.forEach(({ m, cb }) => card.appendChild(el('label', { cls: 'ci-member' }, cb, ' ' + m.printName)));
      card.appendChild(el('div', { cls: 'row' },
        el('button', { text: 'บันทึก', on: { click: () => guarded(async () => {
          const absent = boxes.filter(b => b.cb.checked).map(b => b.m.sid);
          if (!absent.length) return flash('ยังไม่ได้ติ๊กคนที่ไม่มา (ถ้ามาครบให้กด "มาครบ")');
          if (absent.length === t.members.length) return flash('ติ๊กครบทุกคน ถ้าไม่มาเลยให้กด "ไม่มา"');
          await Store.set('attend:' + t.code, { state: 'partial', absent });
          editing = null; renderCheckin();
        }) } }),
        el('button', { cls: 'secondary', text: 'ยกเลิก', on: { click: () => { editing = null; renderCheckin(); } } })));
      return card;
    }

    const names = el('div', { cls: 'ci-names' });
    t.members.forEach(m => names.appendChild(memberEditLine(t, m, a)));
    card.appendChild(names);
    const btn = (text, cls, fn) => el('button', { cls, text, on: { click: () => guarded(fn) } });
    card.appendChild(el('div', { cls: 'row' },
      btn('มาครบ', a.state === 'present' ? '' : 'secondary', () => Store.set('attend:' + t.code, { state: 'present' })),
      btn('มาไม่ครบ…', a.state === 'partial' ? '' : 'secondary', async () => { editing = t.code; renderCheckin(); }),
      btn('ไม่มา', a.state === 'absent' ? '' : 'secondary', () => Store.set('attend:' + t.code, { state: 'absent' })),
      a.state !== 'unknown' ? btn('ล้าง', 'link', () => Store.set('attend:' + t.code, { state: 'unknown' })) : null));
    return card;
  }

  /** One member line in the check-in card: name as it will be printed + quick fixes written on the team slip. */
  function memberEditLine(t, m, a) {
    const absent = a.state === 'absent' || (a.state === 'partial' && a.absent.includes(m.sid));
    const key = 'name:' + m.sid;
    const cur = Store.state[key];
    const setName = (printName, kind) => guarded(() => Store.set(key, printName === null ? null : { printName, kind }, cur ? cur.v : 0));
    const line = el('div', { cls: 'ci-line' }, el('span', { cls: absent ? 'struck' : '', text: m.printName }));
    if (m.override === 'correction') line.appendChild(tag('แก้ชื่อแล้ว', 'ok'));
    if (m.override === 'substitute') line.appendChild(tag('เปลี่ยนตัว (แทน ' + m.basePrint + ')', 'warn'));
    if (m.titleState === 'none') {
      line.appendChild(tag('ไม่มีคำนำหน้า', 'warn'));
      // Thai titles join the given name; English titles take a space ("Miss Emma")
      const titles = m.script === 'latin' ? ['Mr.', 'Ms.', 'Miss', 'Master'] : ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว'];
      titles.forEach(ti => line.appendChild(el('button', { cls: 'link', text: '+' + ti, on: {
        click: () => setName(m.script === 'latin' ? ti + ' ' + m.basePrint : ti + m.basePrint, 'correction')
      } })));
    }
    if (m.warnings.includes('latin')) line.appendChild(tag('ชื่อภาษาอังกฤษ', 'muted'));
    if (m.warnings.includes('no_surname')) line.appendChild(tag('ไม่มีนามสกุล', 'muted'));
    const actions = el('span', { cls: 'ci-actions' },
      el('button', { cls: 'link', text: 'แก้ชื่อ', on: { click: async () => {
        const v = await App.promptBox('ชื่อที่จะพิมพ์บนเกียรติบัตร (คำนำหน้าติดชื่อ เว้นวรรค 1 ครั้งก่อนนามสกุล)', m.printName);
        if (v && v.trim() && v.trim() !== m.printName) setName(v.trim(), 'correction');
      } } }),
      el('button', { cls: 'link', text: 'เปลี่ยนตัว', on: { click: async () => {
        const v = await App.promptBox(`นักเรียนที่มาแข่งแทน ${m.basePrint}\nพิมพ์ชื่อเต็มพร้อมคำนำหน้า เช่น เด็กหญิงสมใจ ใจดี`, '');
        if (v && v.trim()) setName(v.trim(), 'substitute');
      } } }),
      m.override ? el('button', { cls: 'link', text: 'ยกเลิกการแก้', on: { click: () => setName(null) } }) : null);
    line.appendChild(actions);
    return line;
  }

  // ------------------------------------------------------------ awards tab
  function rowsForLevel(level) {
    const stored = Store.awardRows(level);
    const knownKeys = new Set(Object.keys(Store.state));
    const rows = stored.slice();
    [1, 2, 3, 4].forEach(award => {
      const defaults = award === 4 ? DEFAULT_HM : 1;
      for (let n = 1; n <= defaults; n++) {
        const key = `award:${level}-${award}-${n}`;
        if (!knownKeys.has(key)) rows.push({ key, v: 0, level, award, order: n, team: '', virtual: true });
      }
    });
    return rows.sort((a, b) => a.award - b.award || a.order - b.order);
  }

  function nextOrder(level, award) {
    let max = 0;
    Object.keys(Store.state).forEach(k => {
      const m = k.match(new RegExp(`^award:${level}-${award}-(\\d+)$`));
      if (m) max = Math.max(max, Number(m[1]));
    });
    return Math.max(max, award === 4 ? DEFAULT_HM : 1) + 1;
  }

  function renderAwards() {
    segButtons($('awLevels'), LEVEL_ORDER.map(k => [k, LEVEL_SHORT[k]]), awLevel, k => { awLevel = k; renderAwards(); });
    const locked = Store.locked();
    const teams = Store.activeTeams().filter(t => t.levelKey === awLevel);
    const rows = rowsForLevel(awLevel);
    const groups = [1, 2, 3, 4].map(award => {
      const list = rows.filter(r => r.award === award);
      const box = el('div', { cls: 'aw-group' }, el('h3', { text: AWARD_LABEL[award] }));
      list.forEach((r, i) => box.appendChild(awardRow(r, teams, locked, list.length > 1 ? i + 1 : null)));
      if (!locked) box.appendChild(el('button', { cls: 'link', text: '+ เพิ่มช่อง' + AWARD_LABEL[award], on: { click: () => guarded(async () => {
        const n = nextOrder(awLevel, award);
        await Store.set(`award:${awLevel}-${award}-${n}`, { level: awLevel, award, order: n, team: '' }, 0);
      }) } }));
      return box;
    });
    const filled = rows.filter(r => r.team).length;
    $('awList').replaceChildren(el('p', { cls: 'muted', text: `${LEVEL_SHORT[awLevel]}: ${teams.length} ทีม · ใส่ผลแล้ว ${filled}/${rows.length} ช่อง` }), ...groups);
    renderLock();
  }

  function awardRow(r, teams, locked, number) {
    const sel = el('select', { attrs: { disabled: locked ? '' : null } });
    sel.appendChild(el('option', { text: '— เลือกทีม —', attrs: { value: '' } }));
    teams.slice().sort((a, b) => a.short.localeCompare(b.short)).forEach(t => {
      const other = Store.awardOf(t.code);
      const takenElsewhere = other && !(other.award === r.award && other.order === r.order && other.level === r.level);
      const o = el('option', { text: `${t.short} · ${t.school}${takenElsewhere ? ' (ได้' + AWARD_LABEL[other.award] + 'แล้ว)' : ''}`, attrs: { value: t.code } });
      if (takenElsewhere) o.disabled = true;
      sel.appendChild(o);
    });
    sel.value = r.team || '';
    sel.addEventListener('change', () => guarded(async () => {
      const team = sel.value;
      if (r.team && team !== r.team && !(await App.confirmBox(`เปลี่ยนจาก ${Store.team(r.team)?.short || r.team} เป็น ${team ? Store.team(team).short : '(ว่าง)'} ?`))) { sel.value = r.team; return; }
      await Store.set(r.key, { level: r.level, award: r.award, order: r.order, team }, r.v);
    }));

    const info = el('div', { cls: 'aw-info' });
    const t = r.team && Store.team(r.team);
    if (r.team && !t) info.appendChild(tag('ไม่พบทีมนี้ในตารางรับสมัครแล้ว', 'bad'));
    if (t) {
      const a = Store.attend(t.code);
      info.appendChild(el('div', { text: t.members.map(m => m.printName).join(' · ') }));
      if (a.state === 'unknown') info.appendChild(tag('ยังไม่ได้เช็กอิน — ไปบันทึกที่แท็บเช็กอิน', 'warn'));
      if (a.state === 'absent') info.appendChild(tag('บันทึกว่าไม่มา', 'bad'));
      if (a.state === 'partial') info.appendChild(tag('มาไม่ครบ', 'warn'));
      if (t.statusClass === 'cancelled') info.appendChild(tag('ถูกยกเลิกในระบบรับสมัคร', 'bad'));
    }
    const del = !locked ? el('button', { cls: 'link', text: 'ลบช่อง', on: { click: () => guarded(async () => {
      if (!(await App.confirmBox('ลบช่องรางวัลนี้? (ใช้เมื่อรางวัลนี้ไม่มีผู้ได้รับ)'))) return;
      await Store.set(r.key, null, r.v);
    }) } }) : null;
    return el('div', { cls: 'aw-row' }, el('span', { cls: 'aw-num', text: number ? String(number) : '' }), sel, del, info);
  }

  function renderLock() {
    const card = $('lockCard');
    const lock = Store.state.lock;
    if (Store.locked()) {
      card.replaceChildren(
        el('h2', { text: 'ล็อกผลแล้ว' }),
        el('div', { cls: 'banner ok', text: `ล็อกโดย ${lock.value.by} เมื่อ ${App.dateTimeOf(lock.at)} — แก้ผลรางวัลไม่ได้จนกว่าจะปลดล็อก (การเช็กอินยังแก้ได้)` }),
        el('div', { cls: 'row' },
          el('a', { cls: 'btn', text: 'พิมพ์รายชื่อสำหรับพิธีกร', attrs: { href: 'print.html#mc', target: '_blank', rel: 'noopener' } }),
          el('a', { cls: 'btn', text: 'รายชื่อพิธีกร (หน้าเดียว)', attrs: { href: 'print.html#mc1', target: '_blank', rel: 'noopener' } }),
          el('button', { cls: 'secondary', text: 'ดาวน์โหลดรายชื่อสำหรับทำเกียรติบัตรรางวัล', on: { click: downloadWinners } }),
          el('button', { cls: 'secondary', text: 'ปลดล็อก', on: { click: () => guarded(async () => {
            if (!(await App.confirmBox('ปลดล็อกผล? ใช้เมื่อต้องแก้ผลรางวัลเท่านั้น'))) return;
            await Store.set('lock', { locked: false }, lock.v);
          }) } })));
      return;
    }
    card.replaceChildren(
      el('h2', { text: 'ล็อกผล' }),
      el('p', { cls: 'muted', text: 'ก่อนล็อก ให้อีกคนอ่านทวนกับแบบฟอร์มที่ประธานกรรมการเซ็นทีละระดับ ระบบจะไม่ยอมล็อกถ้ายังมีช่องรางวัลว่าง (การเช็กชื่อไม่บังคับแล้ว)' }),
      el('button', { text: 'ล็อกผลรางวัล', on: { click: () => guarded(async () => {
        if (!(await App.confirmBox('ยืนยันล็อกผลรางวัลทุกระดับ?', 'ล็อกผล'))) return;
        await Store.set('lock', { locked: true }, lock ? lock.v : 0);
        flash('ล็อกผลแล้ว', 'ok');
      }) } }));
  }

  /**
   * winners.json for tools/award_pdfs.py: one entry per award, with every member's print name and whether they
   * were checked in. Saved only to this computer (it contains children's names); never upload it anywhere public.
   */
  function downloadWinners() {
    const awards = [];
    LEVEL_ORDER.forEach(level => Store.awardRows(level).filter(r => r.team).forEach(r => {
      const t = Store.team(r.team);
      if (!t) return;
      const present = { has: sid => !App.isAbsent(t, { sid }) };   // absent only when check-in says so
      awards.push({
        level, award: r.award, order: r.order, awardLabel: AWARD_LABEL[r.award], team: t.code, short: t.short, school: t.school,
        members: t.members.map(m => ({ sid: m.sid, printName: m.printName, present: present.has(m.sid), script: m.script || 'thai' }))
      });
    }));
    const data = { kind: 'award-certificates', generatedAt: new Date().toISOString(), rosterReadAt: Store.roster.readAt,
      locked: Store.locked(), awards };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const a = el('a', { attrs: { href: URL.createObjectURL(blob), download: 'winners.json' } });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ------------------------------------------------------------ start
  Api.takeKeyFromHash();
  $('apiUrl').value = Api.apiUrl();
  $('actorName').value = App.actor() === 'admin' ? '' : App.actor();
  $('saveConn').addEventListener('click', saveConnection);
  $('runTest').addEventListener('click', runTest);

  // ---- teams that register at the event: added here, kept in the system's own log (the sheet stays untouched)
  const lines = id => $(id).value.split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  function renderWalkins() {
    if (!Store.roster) return;
    $('wkSchools').replaceChildren(...[...new Set(Store.activeTeams().map(t => t.school))].sort((x, y) => x.localeCompare(y, 'th')).map(n => el('option', { attrs: { value: n } })));
    const list = Store.roster.teams.filter(t => t.walkin);
    $('wkList').replaceChildren(...(list.length ? [el('div', { cls: 'muted', text: `ทีมหน้างานที่เพิ่มแล้ว ${list.length} ทีม` })] : []), ...list.map(t => el('div', { cls: 'row', attrs: { style: 'margin:4px 0' } },
      el('b', { cls: 'code', text: t.short }), el('span', { text: `${LEVEL_SHORT[t.levelKey]} · ${t.school} · ${t.members.map(m => m.printName).join(', ')}${t.teacherNames.length ? ' · ครู ' + t.teacherNames.join(', ') : ''}` }),
      el('button', { cls: 'link', text: 'ย้ายเข้าทีมที่มีอยู่…', on: { click: () => moveWalkin(t) } }),
      el('button', { cls: 'link', text: 'ลบทีมนี้', on: { click: () => guarded(async () => {
        if (!(await App.confirmBox(`ลบทีมหน้างาน ${t.short} (${t.school})? ใช้เมื่อเพิ่มผิดเท่านั้น`, 'ลบ'))) return;
        await Api.call('removeWalkin', { code: t.code, actor: App.actor() }, { retries: 0 });
        await Store.loadAll();
      }) } }))));
  }
  /** A walk-in team that turns out to belong to an existing team: join it, or stand in for one of its members. */
  function moveWalkin(w) {
    const one = w.members.length === 1;
    const school = el('input', { attrs: { type: 'text', list: 'wkSchools', placeholder: 'พิมพ์ชื่อโรงเรียนของทีมปลายทาง', autocomplete: 'off' } }); school.value = w.school;
    const team = el('select'), how = el('select'), msg = el('div', { cls: 'muted' });
    const fill = () => {
      const q = school.value.replace(/\s+/g, ' ').trim();
      const list = Store.activeTeams().filter(t => t.code !== w.code && !t.walkin && q && t.school.includes(q)).slice(0, 40);
      team.replaceChildren(...(list.length ? list.map(t => el('option', { attrs: { value: t.code }, text: `${t.short} · ${LEVEL_SHORT[t.levelKey]} · ${t.school} · ${t.members.map(m => m.printName).join(', ')}` }))
        : [el('option', { text: q ? '— ไม่พบทีมของโรงเรียนนี้ —' : '— พิมพ์ชื่อโรงเรียนก่อน —', attrs: { value: '' } })]));
      fillHow();
    };
    const fillHow = () => {
      const t = Store.team(team.value);
      how.replaceChildren(el('option', { text: `เพิ่มเป็นสมาชิกของทีม (${w.members.map(m => m.printName).join(', ')})`, attrs: { value: '' } }),
        ...(one && t ? t.members.map(m => el('option', { text: `มาแทน ${m.printName}`, attrs: { value: m.sid } })) : []));
    };
    school.addEventListener('input', fill); team.addEventListener('change', fillHow);
    const close = () => { dlg.close(); dlg.remove(); };
    const go = () => guarded(async () => {
      const t = Store.team(team.value);
      if (!t) { msg.textContent = 'เลือกทีมปลายทางก่อน'; return; }
      dlg.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        if (how.value) {   // stands in for a registered member: same record as "เปลี่ยนตัว", then the walk-in team goes
          const cur = Store.state['name:' + how.value];
          await Store.set('name:' + how.value, { printName: w.members[0].printName, kind: 'substitute' }, cur ? cur.v : 0);
          await Api.call('removeWalkin', { code: w.code, actor: App.actor() }, { retries: 0 });
        } else {
          await Api.call('mergeWalkin', { code: w.code, into: t.code, actor: App.actor() }, { retries: 0, timeoutMs: 60000 });
        }
        await Store.loadAll();
        close();
        $('wkMsg').replaceChildren(el('div', { cls: 'banner ok', text: `ย้ายทีมหน้างาน ${w.short} เข้าทีม ${t.short} (${t.school}) แล้ว — ใช้รหัส ${t.short} แทน และกด "อัปโหลดและเผยแพร่" ที่แท็บเกียรติบัตร` }));
      } finally { dlg.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
    });
    const dlg = el('dialog', { cls: 'ask move-walkin' },
      el('p', { text: `ย้ายทีมหน้างาน ${w.short} (${w.members.map(m => m.printName).join(', ')}) เข้าทีมที่ลงทะเบียนไว้` }),
      el('label', { text: 'โรงเรียนของทีมปลายทาง' }), school, el('label', { text: 'ทีมปลายทาง' }), team, el('label', { text: 'เข้าทีมแบบไหน' }), how, msg,
      el('div', { cls: 'row' }, el('button', { text: 'ย้าย', on: { click: go } }), el('button', { cls: 'secondary', text: 'ยกเลิก', on: { click: close } })));
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    document.body.appendChild(dlg); fill(); dlg.showModal();
  }
  Store.on(renderWalkins);
  $('wkAdd').addEventListener('click', () => guarded(async () => {
    const students = lines('wkStudents'), school = $('wkSchool').value.replace(/\s+/g, ' ').trim(), level = $('wkLevel').value;
    const say = (text, kind) => $('wkMsg').replaceChildren(el('div', { cls: 'banner ' + kind, text }));
    if (school.length < 2) return say('ใส่ชื่อโรงเรียนก่อน', 'bad');
    if (!students.length) return say('ใส่ชื่อนักเรียนอย่างน้อย 1 คน', 'bad');
    $('wkAdd').disabled = true;
    try {
      const r = await Api.call('addWalkin', { levelKey: level, school, students, teachers: lines('wkTeachers'), phone: $('wkPhone').value, actor: App.actor() }, { retries: 1, timeoutMs: 60000 });
      await Store.loadAll();
      $('wkMsg').replaceChildren(el('div', { cls: 'banner ok' },
        el('div', { text: `เพิ่มแล้ว: ${school} · ${LEVEL_SHORT[level]} · นักเรียน ${students.length} คน — รหัสทีม` }),
        el('div', { cls: 'wk-code', text: r.short }),
        el('div', { text: 'เขียนรหัสนี้บนสติกเกอร์หลังภาพและป้ายรหัสใบสำรอง · เกียรติบัตร: แท็บเกียรติบัตร → อัปโหลดและเผยแพร่ → แสดงลิงก์ทุกทีม' })));
      ['wkSchool', 'wkStudents', 'wkTeachers', 'wkPhone'].forEach(id => { $(id).value = ''; });
    } finally { $('wkAdd').disabled = false; }
  }));

  // ---- teachers added at the event (not in the registration), attached to one team of their school
  function renderTeacherForm() {
    if (!Store.roster) return;
    const q = $('xtSchool').value.replace(/\s+/g, ' ').trim();
    const teams = Store.activeTeams().filter(t => !q || t.school.includes(q));
    const keep = $('xtTeam').value;
    $('xtTeam').replaceChildren(...(q && teams.length <= 40 ? teams : []).map(t => el('option', { attrs: { value: t.code },
      text: `${t.short} · ${LEVEL_SHORT[t.levelKey]} · ${t.school} · ${t.members.map(m => m.printName).join(', ')}${t.teacherNames.length ? '' : ' (ยังไม่มีครู)'}` })));
    if ([...$('xtTeam').options].some(o => o.value === keep)) $('xtTeam').value = keep;
    if (!q) $('xtTeam').appendChild(el('option', { text: '— พิมพ์ชื่อโรงเรียนก่อน —', attrs: { value: '' } }));
    else if (!teams.length) $('xtTeam').appendChild(el('option', { text: '— ไม่พบทีมของโรงเรียนนี้ (ถ้าเป็นทีมใหม่ ให้เพิ่มทีมหน้างานก่อน) —', attrs: { value: '' } }));
    else if (teams.length > 40) $('xtTeam').appendChild(el('option', { text: '— พิมพ์ชื่อโรงเรียนให้เจาะจงขึ้น —', attrs: { value: '' } }));
    const added = Store.activeTeams().flatMap(t => [
      ...(t.teachers || []).filter(x => x.extra).map(x => ({ t, name: x.name, shown: x.name, role: 'ครู', action: 'removeTeacher' })),
      ...t.members.filter(x => x.extra).map(x => ({ t, name: x.sourceName, shown: x.printName, role: 'นักเรียน', action: 'removeStudent' }))]);
    $('xtList').replaceChildren(...(added.length ? [el('div', { cls: 'muted', text: `คนที่เพิ่มเข้าทีมหน้างานแล้ว ${added.length} คน` })] : []), ...added.map(x => el('div', { cls: 'row', attrs: { style: 'margin:4px 0' } },
      el('span', { text: `${x.role}: ${x.shown} — ${x.t.school} (ทีม ${x.t.short})` }),
      el('button', { cls: 'link', text: 'ลบ', on: { click: () => guarded(async () => {
        if (!(await App.confirmBox(`ลบ${x.role} ${x.shown} ออกจากทีม ${x.t.short}?`, 'ลบ'))) return;
        await Api.call(x.action, { code: x.t.code, name: x.name, actor: App.actor() }, { retries: 0 });
        await Store.loadAll();
      }) } }))));
  }
  Store.on(renderTeacherForm);
  $('xtSchool').addEventListener('input', renderTeacherForm);
  $('xtAdd').addEventListener('click', () => guarded(async () => {
    const code = $('xtTeam').value, name = $('xtName').value.replace(/\s+/g, ' ').trim();
    const say = (text, kind) => $('xtMsg').replaceChildren(el('div', { cls: 'banner ' + kind, text }));
    if (!code) return say('เลือกทีมก่อน (พิมพ์ชื่อโรงเรียน แล้วเลือกทีม)', 'bad');
    if (name.length < 2) return say('ใส่ชื่อก่อน', 'bad');
    const student = $('xtRole').value === 'student';
    $('xtAdd').disabled = true;
    try {
      const r = await Api.call(student ? 'addStudent' : 'addTeacher', { code, name, actor: App.actor() }, { retries: 1, timeoutMs: 60000 });
      const t = Store.team(code);
      await Store.loadAll();
      say(r.unchanged ? `ทีม ${t.short} มีชื่อนี้อยู่แล้ว` : `เพิ่มแล้ว: ${student ? 'นักเรียน' : 'ครู'} ${name} — ${t.school} (ทีม ${t.short}) · ไปที่แท็บเกียรติบัตร กด "อัปโหลดและเผยแพร่"`, 'ok');
      $('xtName').value = '';
    } finally { $('xtAdd').disabled = false; }
  }));

  // ---- check-in by student helpers: QR to checkin.html with the staff key; this tab refreshes itself meanwhile
  async function showStaffQr(renew) {
    if (renew && !(await App.confirmBox('เปลี่ยนคีย์เช็กชื่อ? ลิงก์/QR ที่แจกไปแล้วจะใช้ไม่ได้ ต้องให้นักศึกษาสแกนใหม่'))) return;
    const r = await Api.call(renew ? 'staffNewKey' : 'staffLink', {}, { retries: 0 });
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    const url = `${base}checkin.html?openExternalBrowser=1#s=${r.staffKey}`;
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const holder = el('div', { cls: 'qrbox' });
    holder.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 4 });   // SVG from the QR library, no sheet data
    $('staffQr').replaceChildren(
      el('div', { cls: 'muted', text: 'ให้นักศึกษาสแกนด้วยกล้องมือถือ (ไม่ใช่ใน LINE) · ใช้ได้เฉพาะเช็กชื่อ' }), holder,
      el('div', { cls: 'row' },
        el('button', { cls: 'link', text: 'คัดลอกลิงก์', on: { click: async () => { await navigator.clipboard.writeText(url); flash('คัดลอกลิงก์เช็กชื่อแล้ว', 'ok'); } } }),
        el('button', { cls: 'link', text: 'ซ่อน QR', on: { click: () => $('staffQr').replaceChildren() } })));
    if (renew) flash('เปลี่ยนคีย์แล้ว ลิงก์เดิมใช้ไม่ได้', 'ok');
  }
  $('staffQrBtn').addEventListener('click', () => guarded(() => showStaffQr(false)));
  $('staffNewKey').addEventListener('click', () => guarded(() => showStaffQr(true)));
  setInterval(() => {
    if (currentTab === 'checkin' && !editing && !document.hidden && Api.hasKey()) Store.loadState().catch(() => {});
  }, 30000);
  $('schoolsCsv').addEventListener('click', downloadSchoolsCsv);
  $('refresh').addEventListener('click', refresh);
  let searchTimer = 0;
  $('ciSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderCheckin, 150); });
  $('forget').addEventListener('click', () => { Api.forget(); showConnected(false); });
  // ---------------------------------------------------------------- quick end-to-end test data (before the event only)
  const bangkokToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  const beforeEvent = () => bangkokToday() < (window.APP_CONFIG.EVENT_DATE || '9999-12-31');
  if (!beforeEvent()) $('seedCard').classList.add('hidden');

  /** A plain test picture for a team (unique per team, so each upload is its own photo). */
  async function testPhoto(t) {
    const c = el('canvas', { attrs: { width: '1600', height: '1200' } });
    const g = c.getContext('2d');
    const hue = [...t.code].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 360;
    g.fillStyle = `hsl(${hue} 45% 82%)`; g.fillRect(0, 0, 1600, 1200);
    g.fillStyle = `hsl(${hue} 50% 35%)`; g.fillRect(120, 120, 1360, 960);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 120px sans-serif';
    g.fillText('ภาพทดสอบ', 800, 560); g.font = '700 90px sans-serif'; g.fillText('ทีม ' + t.short, 800, 700);
    const blob = await Photo.toBlob(c, 0.9), thumb = await Photo.toBlob(Photo.drawScaled(c, 480), 0.8);
    return { blob, thumb, width: 1600, height: 1200 };
  }

  async function seedTestData() {
    const msg = $('seedMsg');
    if (!beforeEvent()) { msg.textContent = 'ใช้ได้ก่อนวันงานเท่านั้น'; return; }
    if ($('seedWord').value.trim() !== 'ข้อมูลทดสอบ') { msg.textContent = 'พิมพ์คำว่า ข้อมูลทดสอบ ให้ตรงก่อน'; return; }
    $('seedConfirm').classList.add('hidden'); $('seedWord').value = '';
    msg.textContent = 'กำลังอ่านข้อมูลล่าสุด…';
    await Store.loadAll();
    if (Store.locked()) { msg.textContent = 'ล็อกผลอยู่แล้ว — ไปลองภาพประกาศ/เกียรติบัตรได้เลย หรือกด "ล้างข้อมูลทดสอบ" ก่อนแล้วค่อยกดใหม่'; return; }
    const teams = Store.activeTeams();

    // 1. check-in
    const todo = teams.filter(t => Store.attend(t.code).state === 'unknown');
    for (let i = 0; i < todo.length; i++) {
      msg.textContent = `1/4 เช็กอิน ${i + 1}/${todo.length} ทีม…`;
      await Store.set('attend:' + todo[i].code, { state: 'present' });
    }

    // 2. awards: 1st-3rd per level, empty slots removed
    const winners = [];
    for (const level of LEVEL_ORDER) {
      msg.textContent = `2/4 ใส่ผลรางวัล ${LEVEL_SHORT[level]}…`;
      const pool = teams.filter(t => t.levelKey === level && !Store.awardOf(t.code));
      for (const award of [1, 2, 3]) {
        const key = `award:${level}-${award}-1`, cur = Store.state[key];
        if (cur && cur.value && cur.value.team) { winners.push(Store.team(cur.value.team)); continue; }
        const t = pool.shift();
        if (!t) break;
        await Store.set(key, { level, award, order: 1, team: t.code }, cur ? cur.v : 0);
        winners.push(t);
      }
      for (const r of rowsForLevel(level).filter(r => !r.team)) await Store.set(r.key, null, r.v);
    }

    // 3. a test picture for every winner without one
    const need = winners.filter(t => t && !Store.val('photo:' + t.code));
    for (let i = 0; i < need.length; i++) {
      msg.textContent = `3/4 ใส่รูปทดสอบ ${i + 1}/${need.length}…`;
      const up = await Photo.upload(await testPhoto(need[i]), { team: need[i].code, name: 'ภาพทดสอบ-' + need[i].short + '.jpg' });
      await Store.loadState();
      const cur = Store.state['photo:' + need[i].code];
      await Store.set('photo:' + need[i].code, { sha: up.sha, corners: [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]], rot: 0, fit: 'auto', paper: 'auto' }, cur ? cur.v : 0);
    }

    // 4. lock
    msg.textContent = '4/4 ล็อกผล…';
    const lock = Store.state.lock;
    await Store.set('lock', { locked: true }, lock ? lock.v : 0);
    msg.textContent = 'พร้อมแล้ว ✓ ต่อไป: แท็บภาพประกาศ → ยืนยัน → เผยแพร่ภาพ · แท็บเกียรติบัตร → เลือกเทมเพลต → เผยแพร่ → เปิดให้ดาวน์โหลด · ลองด้วยมือถือ · เสร็จแล้วกด "ล้างข้อมูลทดสอบ"';
  }
  // Confirmation is typed into the page (browser prompt boxes can be blocked).
  const confirmRow = (openBtn, row, word, go, cancel, msg, fn) => {
    $(openBtn).addEventListener('click', () => { $(row).classList.remove('hidden'); $(msg).textContent = ''; $(word).focus(); });
    $(cancel).addEventListener('click', () => { $(row).classList.add('hidden'); $(word).value = ''; });
    $(go).addEventListener('click', () => guarded(fn));
    $(word).addEventListener('keydown', e => { if (e.key === 'Enter') guarded(fn); });
  };
  confirmRow('seedTest', 'seedConfirm', 'seedWord', 'seedGo', 'seedCancel', 'seedMsg', async () => {
    $('seedGo').disabled = true;
    try { await seedTestData(); } finally { $('seedGo').disabled = false; }
  });

  confirmRow('resetTest', 'resetConfirm', 'resetWord', 'resetGo', 'resetCancel', 'resetMsg', async () => {
    if ($('resetWord').value.trim() !== 'ล้างข้อมูลทดสอบ') { $('resetMsg').textContent = 'พิมพ์คำว่า ล้างข้อมูลทดสอบ ให้ตรงก่อน'; return; }
    $('resetConfirm').classList.add('hidden'); $('resetWord').value = '';
    $('resetMsg').textContent = 'กำลังล้าง…';
    const r = await Api.call('resetTestData', { confirm: 'ล้างข้อมูลทดสอบ', actor: App.actor() }, { retries: 0, timeoutMs: 120000 });
    const c = r.cleared || {};
    $('resetMsg').textContent = `ล้างแล้ว: เช็กอิน ${c['attend:'] || 0} ทีม · ช่องรางวัล ${c['award:'] || 0} · รูป ${c['photofile:'] || 0} · จัดภาพ ${c['photo:'] || 0}${c.lock ? ' · ปลดล็อกผล' : ''}`;
    await Store.loadState();
  });
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  Store.on(renderAll);
  let saved = 'roster';
  try { saved = sessionStorage.getItem('artcontest.tab') || 'roster'; } catch (e) { /* ignore */ }
  if (Api.apiUrl() && Api.hasKey()) {
    showConnected(true);
    showTab(saved);
    refresh();
  }
})();
