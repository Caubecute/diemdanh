/**
 * ĐIỂM DANH – Cloudflare Worker (API cho public/index.html và app Android)
 * Dữ liệu lưu trong D1 (binding DB).
 * Quy trình: Trợ giảng điểm danh + đánh giá theo ngày (nháp) -> cuối ngày "Gửi giáo viên"
 *            -> Giáo viên duyệt / xác nhận -> tổng hợp theo học sinh, theo tháng, gửi phụ huynh.
 * Học sinh: lấy từ Web Trả Bài (TRABAI_URL?api=classroom3d) + học sinh giáo viên thêm tay.
 * Bài học & điểm trả bài: lấy qua Apps Script điểm danh cũ (EDUCHECK_URL?api=attendance).
 */
const STATUSES = ['present', 'late', 'excused', 'absent'];
const HW_STATUSES = ['', 'done', 'inclass', 'partial', 'none'];
const CACHE_MS = 10 * 60 * 1000;
const DEFAULT_SLOTS = ['08:00 - 09:30', '09:30 - 11:00', '14:00 - 15:30', '16:00 - 17:30', '17:30 - 19:00', '19:00 - 20:30'];
const APK_URL = 'https://github.com/Caubecute/diemdanh/releases/latest/download/DiemDanh.apk';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (message, status = 400, extra = {}) => json({ ok: false, message, ...extra }, status);
const now = () => Date.now();
const str = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
const score = v => { const n = Math.round(Number(v)); return v === '' || v == null || !Number.isFinite(n) ? null : Math.min(10, Math.max(0, n)); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = s => /^\d{4}-\d{2}$/.test(s);
const key = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

// ---------- Tự nâng cấp cấu trúc bảng (chạy 1 lần mỗi lần khởi động worker) ----------
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) schemaReady = (async () => {
    await env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, date TEXT NOT NULL, student TEXT NOT NULL, grade TEXT DEFAULT '', ta TEXT DEFAULT '', slot TEXT DEFAULT '',
        status TEXT DEFAULT 'present', att INTEGER, hw INTEGER, lesson TEXT DEFAULT '', note TEXT DEFAULT '', todo TEXT DEFAULT '', teacher_note TEXT DEFAULT '', state TEXT DEFAULT 'draft', updated_at INTEGER)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_rec_date ON records(date)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS month_evals (month TEXT NOT NULL, student TEXT NOT NULL, text TEXT DEFAULT \'\', updated_at INTEGER, PRIMARY KEY (month, student))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT, updated_at INTEGER)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS students_extra (k TEXT PRIMARY KEY, name TEXT NOT NULL, grade TEXT DEFAULT \'\', reminder TEXT DEFAULT \'\', manual INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0, updated_at INTEGER)')
    ]);
    const { results } = await env.DB.prepare('PRAGMA table_info(records)').all();
    const have = new Set(results.map(c => c.name));
    const add = [];
    if (!have.has('hw_status')) add.push(env.DB.prepare("ALTER TABLE records ADD COLUMN hw_status TEXT DEFAULT ''"));
    if (!have.has('trabai')) add.push(env.DB.prepare("ALTER TABLE records ADD COLUMN trabai TEXT DEFAULT ''"));
    if (add.length) await env.DB.batch(add);
  })().catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

// ---------- meta (cài đặt, bộ nhớ đệm) ----------
async function metaGet(env, k) { return env.DB.prepare('SELECT v, updated_at FROM meta WHERE k = ?').bind(k).first(); }
function metaSet(env, k, v) {
  return env.DB.prepare('INSERT INTO meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at').bind(k, v, now()).run();
}
async function getSettings(env) {
  const row = await metaGet(env, 'settings');
  let s = {}; try { s = row ? JSON.parse(row.v) : {}; } catch (e) {}
  return { slots: Array.isArray(s.slots) && s.slots.length ? s.slots : DEFAULT_SLOTS, teacherName: s.teacherName || 'Ms. Nghi', school: s.school || 'MS. NGHI ENGLISH' };
}

// ---------- mật khẩu ----------
function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
async function teacherPass(env) {
  const row = await metaGet(env, 'teacher_pass');
  return row && row.v ? row.v : String(env.TEACHER_PASS || '130213');
}
function taAllowed(req, env, teacher) { return teacher || !env.TA_PIN || safeEqual(req.headers.get('x-ta-pin'), env.TA_PIN); }

function cleanRecord(r) {
  return {
    id: str(r.id, 80), date: str(r.date, 10), student: str(r.student, 120).replace(/\s+/g, ' '), grade: str(r.grade, 60),
    ta: str(r.ta, 80), slot: str(r.slot, 80), status: STATUSES.includes(r.status) ? r.status : 'present',
    att: score(r.att), hw: score(r.hw), hw_status: HW_STATUSES.includes(r.hw_status) ? r.hw_status : '',
    lesson: str(r.lesson, 300), note: str(r.note), todo: str(r.todo), trabai: str(r.trabai, 600), teacher_note: str(r.teacher_note)
  };
}

// ---------- gọi Apps Script ----------
async function fetchJson(url, ms = 25000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctl.signal, cf: { cacheTtl: 0 } });
    if (!res.ok) throw new Error('mã ' + res.status);
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { throw new Error('trả về không phải dữ liệu (cần triển khai Apps Script cho "Bất kỳ ai")'); }
  } finally { clearTimeout(t); }
}
const withApi = (url, api) => url + (url.includes('?') ? '&' : '?') + 'api=' + api;

// ---------- Học sinh: Web Trả Bài + học sinh thêm tay ----------
async function getStudents(env, refresh) {
  let base = [], warning = '', updatedAt = 0;
  const cached = await metaGet(env, 'students');
  if (cached && !refresh && now() - cached.updated_at < CACHE_MS) { base = JSON.parse(cached.v); updatedAt = cached.updated_at; }
  else {
    try {
      if (!env.TRABAI_URL) throw new Error('chưa đặt TRABAI_URL');
      const data = await fetchJson(withApi(env.TRABAI_URL, 'classroom3d'));
      const seen = new Set();
      for (const s of data.students || []) {
        const name = str(s && s.name, 120).replace(/\s+/g, ' ');
        if (!name || seen.has(key(name))) continue;
        seen.add(key(name)); base.push({ name, grade: str(s.grade, 60) || 'Khác' });
      }
      if (!base.length) throw new Error('Web Trả Bài chưa có học sinh nào');
      await metaSet(env, 'students', JSON.stringify(base)); updatedAt = now();
    } catch (e) {
      if (cached) { base = JSON.parse(cached.v); updatedAt = cached.updated_at; warning = 'Dùng danh sách đã lưu (Web Trả Bài: ' + e.message + ')'; }
      else warning = 'Chưa lấy được học sinh từ Web Trả Bài: ' + e.message;
    }
  }
  const { results: extra } = await env.DB.prepare('SELECT * FROM students_extra').all();
  const ex = new Map(extra.map(x => [x.k, x]));
  const out = [];
  for (const s of base) {
    const x = ex.get(key(s.name));
    if (x && x.hidden) continue;
    out.push({ name: s.name, grade: (x && x.grade) || s.grade, reminder: (x && x.reminder) || '', source: 'trabai' });
    ex.delete(key(s.name));
  }
  for (const x of ex.values()) if (x.manual && !x.hidden) out.push({ name: x.name, grade: x.grade || 'Khác', reminder: x.reminder || '', source: 'manual' });
  const hidden = extra.filter(x => x.hidden).map(x => ({ name: x.name, grade: x.grade }));
  return { students: out, hidden, updatedAt, warning };
}

// ---------- Bài học & điểm trả bài (qua Apps Script điểm danh) ----------
async function getTraBai(env, refresh) {
  const cached = await metaGet(env, 'trabai');
  if (cached && !refresh && now() - cached.updated_at < CACHE_MS) return { ...JSON.parse(cached.v), updatedAt: cached.updated_at };
  try {
    if (!env.EDUCHECK_URL) throw new Error('chưa đặt EDUCHECK_URL');
    const data = await fetchJson(withApi(env.EDUCHECK_URL, 'attendance'), 28000);
    const b = data.trabaiBundle || {};
    const lessons = (b.allLessons || []).slice(-400).map(l => ({ grade: str(l.grade, 60), label: str(l.label, 160), date: str(l.date, 10), kind: l.kind === 'exam' ? 'exam' : 'vocab', n: Number(l.wordCount) || 0 }));
    const progress = {};
    for (const p of Object.values(b.studentProgressMap || {})) {
      if (!p || !p.name) continue;
      progress[key(p.name)] = (p.submissions || []).slice(-25).map(s => ({
        date: str(s.date, 20), lesson: str(s.lesson, 160), part: str(s.part, 40), score: Number(s.score) || 0, total: Number(s.total) || 0,
        s10: Number(s.score10) || 0, wrong: str(s.wrongWords, 300)
      }));
    }
    const reminders = {};
    for (const s of (data.publicConfig && data.publicConfig.students) || []) {
      const r = str(s.teacherReminder, 400);
      if (s.name && r && !/^Đồng bộ từ Web Trả Bài/.test(r) && !/^Từ làm sai gần nhất/.test(r)) reminders[key(s.name)] = r;
    }
    const out = { lessons, progress, reminders };
    await metaSet(env, 'trabai', JSON.stringify(out));
    return { ...out, updatedAt: now() };
  } catch (e) {
    if (cached) return { ...JSON.parse(cached.v), updatedAt: cached.updated_at, warning: 'Dùng điểm Trả Bài đã lưu (' + e.message + ')' };
    return { lessons: [], progress: {}, reminders: {}, updatedAt: 0, warning: 'Chưa lấy được điểm Trả Bài: ' + e.message };
  }
}

// ---------- Lưu bản ghi (cả loạt) ----------
async function saveRecords(env, list, teacher) {
  const results = [], stmts = [];
  for (const raw of (Array.isArray(list) ? list : []).slice(0, 200)) {
    const r = cleanRecord(raw || {});
    if (!r.id || !isDate(r.date) || !r.student) { results.push({ id: r.id, ok: false, message: 'Thiếu ngày hoặc tên học sinh' }); continue; }
    const old = await env.DB.prepare('SELECT state, teacher_note FROM records WHERE id = ?').bind(r.id).first();
    if (old && old.state === 'final' && !teacher) { results.push({ id: r.id, ok: false, locked: true, message: r.student + ': giáo viên đã xác nhận, trợ giảng không sửa được nữa.' }); continue; }
    // Một học sinh chỉ có 1 bản điểm danh mỗi ngày
    const { results: same } = await env.DB.prepare('SELECT id, student FROM records WHERE date = ? AND id != ?').bind(r.date, r.id).all();
    const dup = same.find(x => key(x.student) === key(r.student));
    if (dup) { results.push({ id: r.id, ok: false, duplicate: true, existingId: dup.id, message: r.student + ' đã có điểm danh ngày này rồi.' }); continue; }
    const state = teacher && raw.state && ['draft', 'sent', 'final'].includes(raw.state) ? raw.state : (old ? old.state : 'draft');
    const tNote = teacher ? r.teacher_note : (old ? old.teacher_note : '');
    stmts.push(env.DB.prepare(`INSERT INTO records (id, date, student, grade, ta, slot, status, att, hw, hw_status, lesson, note, todo, trabai, teacher_note, state, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET date=excluded.date, student=excluded.student, grade=excluded.grade, ta=excluded.ta, slot=excluded.slot,
        status=excluded.status, att=excluded.att, hw=excluded.hw, hw_status=excluded.hw_status, lesson=excluded.lesson, note=excluded.note, todo=excluded.todo,
        trabai=excluded.trabai, teacher_note=excluded.teacher_note, state=excluded.state, updated_at=excluded.updated_at`)
      .bind(r.id, r.date, r.student, r.grade, r.ta, r.slot, r.status, r.att, r.hw, r.hw_status, r.lesson, r.note, r.todo, r.trabai, tNote, state, now()));
    results.push({ id: r.id, ok: true, state });
  }
  if (stmts.length) await env.DB.batch(stmts);
  return results;
}

// ---------- Nhập dữ liệu cũ từ Apps Script (sổ NhatKy) ----------
const LEGACY_STATUS = { 'có mặt đúng giờ': 'present', 'đi trễ': 'late', 'vắng có phép': 'excused', 'vắng không phép': 'absent' };
const LEGACY_HW = { 'đã nộp đủ & đúng hạn': 'done', 'làm & nộp trực tiếp tại lớp': 'inclass', 'nộp thiếu / chưa hoàn chỉnh': 'partial', 'chưa làm bài': 'none' };
async function importLegacy(env) {
  if (!env.EDUCHECK_URL) throw new Error('Chưa đặt EDUCHECK_URL');
  const data = await fetchJson(withApi(env.EDUCHECK_URL, 'attendance'), 28000);
  const logs = data.publicLogs || [];
  const { results: have } = await env.DB.prepare('SELECT id, date, student FROM records').all();
  const ids = new Set(have.map(x => x.id)), dayKey = new Set(have.map(x => x.date + '|' + key(x.student)));
  const stmts = []; let skipped = 0;
  for (const l of logs) {
    const id = 'gs_' + str(l.id, 70), date = str(l.date, 10), student = str(l.student, 120).replace(/\s+/g, ' ');
    if (!isDate(date) || !student || ids.has(id) || dayKey.has(date + '|' + key(student))) { skipped++; continue; }
    ids.add(id); dayKey.add(date + '|' + key(student));
    const status = LEGACY_STATUS[key(l.attendanceStatus)] || 'present';
    const state = l.submitted === '0' ? 'draft' : l.submitted === '1' ? 'sent' : 'final';
    const absent = status === 'excused' || status === 'absent';
    stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO records (id, date, student, grade, ta, slot, status, att, hw, hw_status, lesson, note, todo, trabai, teacher_note, state, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, date, student, str(l.studentGroup, 60), str(l.assistant, 80), str(l.timeSlot, 80), status,
      absent || l.evaluated === '0' ? null : score(l.attendanceScore), absent || l.evaluated === '0' ? null : score(l.homeworkScore), LEGACY_HW[key(l.homeworkStatus)] || '',
      str(l.lesson, 300), str(l.taNote), str(l.dando), str(l.trabaiResult, 600), str(l.teacherEval), state, now()));
  }
  for (let i = 0; i < stmts.length; i += 80) await env.DB.batch(stmts.slice(i, i + 80));
  return { imported: stmts.length, skipped, total: logs.length };
}

// ---------- Router ----------
async function api(req, env, url) {
  await ensureSchema(env);
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method;
  const body = method === 'POST' ? await req.json().catch(() => ({})) : {};
  const pass = await teacherPass(env);
  const teacher = safeEqual(req.headers.get('x-teacher-pass'), pass);

  if (path === '/api/ping') return json({ ok: true, t: now() });
  if (path === '/api/students' && method === 'GET') {
    const [st, settings] = await Promise.all([getStudents(env, url.searchParams.get('refresh') === '1'), getSettings(env)]);
    return json({ ok: true, ...st, settings });
  }
  if (path === '/api/trabai' && method === 'GET') return json({ ok: true, ...(await getTraBai(env, url.searchParams.get('refresh') === '1')) });
  if (path === '/api/teacher/login' && method === 'POST')
    return safeEqual(body.pass, pass) ? json({ ok: true }) : fail('Sai mật khẩu giáo viên', 401);

  if (path.startsWith('/api/teacher/') && !teacher) return fail('Cần đăng nhập giáo viên', 401);
  if (!taAllowed(req, env, teacher)) return fail('Sai mã trợ giảng', 401);

  // Trợ giảng: các bản ghi của 1 ngày
  if (path === '/api/day' && method === 'GET') {
    const date = url.searchParams.get('date');
    if (!isDate(date)) return fail('Ngày không hợp lệ');
    const { results } = await env.DB.prepare('SELECT * FROM records WHERE date = ? ORDER BY updated_at').bind(date).all();
    return json({ ok: true, records: results });
  }
  if (path === '/api/records' && method === 'POST') return json({ ok: true, results: await saveRecords(env, body.records, teacher) });
  if (path.startsWith('/api/records/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/records/'.length));
    const row = await env.DB.prepare('SELECT state FROM records WHERE id = ?').bind(id).first();
    if (!row) return json({ ok: true });
    if (!teacher && row.state !== 'draft') return fail('Bản này đã gửi giáo viên, chỉ giáo viên mới xóa được.', 403);
    await env.DB.prepare('DELETE FROM records WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  // Cuối ngày: gửi tất cả bản nháp của ngày cho giáo viên
  if (path === '/api/day/send' && method === 'POST') {
    if (!isDate(body.date)) return fail('Ngày không hợp lệ');
    const r = await env.DB.prepare("UPDATE records SET state = 'sent', updated_at = ? WHERE date = ? AND state = 'draft'").bind(now(), body.date).run();
    return json({ ok: true, count: r.meta.changes });
  }

  // ----- Giáo viên -----
  if (path === '/api/teacher/month' && method === 'GET') {
    const month = url.searchParams.get('month');
    if (!isMonth(month)) return fail('Tháng không hợp lệ');
    const [recs, evals] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM records WHERE date LIKE ? ORDER BY date, student').bind(month + '-%'),
      env.DB.prepare('SELECT student, text FROM month_evals WHERE month = ?').bind(month)
    ]);
    return json({ ok: true, records: recs.results, evals: evals.results });
  }
  if (path === '/api/teacher/confirm' && method === 'POST') {
    const ids = (body.ids || []).map(x => str(x, 80)).filter(Boolean).slice(0, 500);
    if (!ids.length) return json({ ok: true, count: 0 });
    const res = await env.DB.batch(ids.map(id => env.DB.prepare("UPDATE records SET state = 'final', updated_at = ? WHERE id = ? AND state != 'final'").bind(now(), id)));
    return json({ ok: true, count: res.reduce((s, r) => s + r.meta.changes, 0) });
  }
  if (path === '/api/teacher/eval' && method === 'POST') {
    const month = str(body.month, 7), student = str(body.student, 120);
    if (!isMonth(month) || !student) return fail('Thiếu tháng hoặc học sinh');
    await env.DB.prepare('INSERT INTO month_evals (month, student, text, updated_at) VALUES (?,?,?,?) ON CONFLICT(month, student) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at')
      .bind(month, student, str(body.text, 4000), now()).run();
    return json({ ok: true });
  }
  if (path === '/api/teacher/evals' && method === 'POST') {
    const month = str(body.month, 7);
    const items = (body.items || []).map(x => ({ student: str(x && x.student, 120), text: str(x && x.text, 4000) })).filter(x => x.student).slice(0, 300);
    if (!isMonth(month)) return fail('Tháng không hợp lệ');
    if (items.length) await env.DB.batch(items.map(x => env.DB.prepare('INSERT INTO month_evals (month, student, text, updated_at) VALUES (?,?,?,?) ON CONFLICT(month, student) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at').bind(month, x.student, x.text, now())));
    return json({ ok: true, count: items.length });
  }
  // Học sinh: thêm tay / sửa lớp, lưu ý / ẩn
  if (path === '/api/teacher/student' && method === 'POST') {
    const name = str(body.name, 120).replace(/\s+/g, ' ');
    if (!name) return fail('Thiếu tên học sinh');
    const k = key(name), old = await env.DB.prepare('SELECT * FROM students_extra WHERE k = ?').bind(k).first();
    const v = {
      grade: body.grade != null ? str(body.grade, 60) : (old ? old.grade : ''),
      reminder: body.reminder != null ? str(body.reminder, 400) : (old ? old.reminder : ''),
      manual: body.manual != null ? (body.manual ? 1 : 0) : (old ? old.manual : 0),
      hidden: body.hidden != null ? (body.hidden ? 1 : 0) : (old ? old.hidden : 0)
    };
    await env.DB.prepare(`INSERT INTO students_extra (k, name, grade, reminder, manual, hidden, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(k) DO UPDATE SET name=excluded.name, grade=excluded.grade, reminder=excluded.reminder, manual=excluded.manual, hidden=excluded.hidden, updated_at=excluded.updated_at`)
      .bind(k, name, v.grade, v.reminder, v.manual, v.hidden, now()).run();
    return json({ ok: true });
  }
  if (path === '/api/teacher/settings' && method === 'POST') {
    const cur = await getSettings(env);
    const slots = Array.isArray(body.slots) ? body.slots.map(s => str(s, 60)).filter(Boolean).slice(0, 30) : cur.slots;
    const next = { slots, teacherName: body.teacherName != null ? str(body.teacherName, 80) : cur.teacherName, school: body.school != null ? str(body.school, 80) : cur.school };
    await metaSet(env, 'settings', JSON.stringify(next));
    if (body.newPass != null && str(body.newPass, 60)) {
      if (str(body.newPass, 60).length < 4) return fail('Mật khẩu mới cần ít nhất 4 ký tự');
      await metaSet(env, 'teacher_pass', str(body.newPass, 60));
    }
    return json({ ok: true, settings: next, passChanged: !!str(body.newPass, 60) });
  }
  if (path === '/api/teacher/import-legacy' && method === 'POST') return json({ ok: true, ...(await importLegacy(env)) });
  return fail('Không có chức năng này', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); }
      catch (e) { return fail('Lỗi máy chủ: ' + (e && e.message || e), 500); }
    }
    if (url.pathname === '/app' || url.pathname === '/app.apk') return Response.redirect(APK_URL, 302);
    return env.ASSETS.fetch(req);
  }
};
