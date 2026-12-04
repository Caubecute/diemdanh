/* ĐIỂM DANH – Ms. Nghi English
 * Quy trình: Trợ giảng điểm danh + đánh giá theo ngày (tự lưu, nháp) -> cuối ngày "Gửi giáo viên"
 * -> Giáo viên duyệt / xác nhận -> tổng hợp theo học sinh, theo tháng -> gửi phụ huynh (Zalo / in / Excel).
 * Chạy được trên trình duyệt và trong app Android (window.AndroidApp: in, chia sẻ, lưu file, giọng nói).
 */
'use strict';
const APP = window.AndroidApp || null;
const STATUS = { present: 'Có mặt', late: 'Đi trễ', excused: 'Vắng phép', absent: 'Vắng' };
const STATUS_ICON = { present: '✅ Có mặt', late: '⏰ Đi trễ', excused: '📩 Vắng có phép', absent: '❌ Vắng' };
const HWS = { done: '✅ Nộp đủ', inclass: '✍️ Làm tại lớp', partial: '⚠️ Nộp thiếu', none: '🚫 Chưa làm' };
const STATE = { draft: ['📝 Nháp', 'p-draft'], sent: ['📨 Đã gửi GV', 'p-sent'], final: ['🔒 GV đã xác nhận', 'p-final'] };
const PRESETS = {
  good: ['🌟 Học tốt', { att: 10, hw: 10, hw_status: 'done' }, 'Con học tốt, tập trung và hoàn thành bài đầy đủ.'],
  ok: ['👍 Khá', { att: 8, hw: 8 }, 'Con học khá, cần cẩn thận hơn khi làm bài.'],
  try: ['💪 Cần cố gắng', { att: 6, hw: 6 }, 'Con cần cố gắng hơn và ôn bài ở nhà nhiều hơn.'],
  focus: ['🙈 Mất tập trung', { att: 5 }, 'Con còn mất tập trung, hay nói chuyện riêng trong giờ.'],
  vocab: ['📚 Chưa thuộc từ', { hw: 5 }, 'Con chưa thuộc từ vựng của bài.', 'Học lại từ vựng bài hôm nay.']
};
const TAGS = ['Ngoan, tập trung nghe giảng.', 'Đã trả bài trên Web Trả Bài.', 'Cần ôn lại các từ làm sai.', 'Cần làm bù bài tập ở nhà.', 'Phát âm tốt.', 'Hăng hái phát biểu.'];

const $ = id => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const fold = s => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const pad = n => String(n).padStart(2, '0');
const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const todayISO = () => isoOf(new Date());
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return isoOf(new Date(y, m - 1, d + n)); };
const vnDate = s => s ? s.split('-').reverse().join('/') : '';
const shortDate = s => { const [y, m, d] = String(s).split('-'); const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(+y, m - 1, +d).getDay()]; return `${wd}, ${d}/${m}`; };
const gradeNum = g => { const m = String(g || '').match(/\d+/); return m ? +m[0] : 999; };
const byGrade = (a, b) => gradeNum(a.grade) - gradeNum(b.grade) || String(a.grade).localeCompare(String(b.grade), 'vi') || (a.name || a.student).localeCompare(b.name || b.student, 'vi');
const isAbsent = r => r.status === 'excused' || r.status === 'absent';
const needsScore = r => !isAbsent(r) && (r.att == null || r.hw == null);
const newId = () => 'R_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_' + Math.random().toString(36).slice(2));
const uniq = arr => { const s = new Set(); return arr.map(x => String(x || '').trim()).filter(x => x && !s.has(norm(x)) && s.add(norm(x))); };
const sc = n => n == null ? '–' : (Math.round(n * 10) / 10).toLocaleString('vi-VN');
const cap = s => { s = String(s || '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : ''; };
const dot = s => { s = cap(s); return s && !/[.!?…]$/.test(s) ? s + '.' : s; };
const word = n => n == null ? '' : n >= 9 ? 'rất tốt' : n >= 8 ? 'tốt' : n >= 6.5 ? 'khá' : n >= 5 ? 'trung bình' : 'cần cố gắng nhiều hơn';
const wordCap = n => cap(word(n)) || 'Chưa chấm';
const initials = n => { const w = String(n || '?').trim().split(/\s+/); return (w[w.length - 1][0] || '?').toUpperCase(); };
const COLORS = ['#0f766e', '#0369a1', '#7c3aed', '#be185d', '#b45309', '#15803d', '#4338ca', '#c2410c'];
const colorOf = n => { let h = 0; for (const c of norm(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };

let toastT;
function toast(m, ms) { const t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms || 2800); }
function setSync(t, level) { const s = $('sync'); s.textContent = t; s.className = level || ''; }
function ask(title, msg, yes, danger) {
  const d = $('dlg');
  if (!d.showModal) return Promise.resolve(confirm(title + '\n' + (msg || '')));
  $('dlgT').textContent = title; $('dlgM').textContent = msg || ''; $('dlgYes').textContent = yes || 'Đồng ý';
  $('dlgYes').className = danger ? 'btn-del' : 'btn-pri';
  return new Promise(res => {
    const done = v => { d.close(); $('dlgYes').onclick = $('dlgNo').onclick = null; res(v); };
    $('dlgYes').onclick = () => done(true); $('dlgNo').onclick = () => done(false);
    d.oncancel = e => { e.preventDefault(); done(false); };
    d.showModal();
  });
}
function copyText(t) {
  if (APP && APP.copy) { APP.copy(t); return Promise.resolve(); }
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  return new Promise((ok, no) => {
    const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select(); const r = document.execCommand('copy'); a.remove(); r ? ok() : no();
  });
}

// ---------------- gọi máy chủ ----------------
let teacherPass = sessionStorage.getItem('dd_tpass') || '';
async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (teacherPass) headers['x-teacher-pass'] = teacherPass;
  const pin = LS.get('dd_tapin', ''); if (pin) headers['x-ta-pin'] = pin;
  let res;
  try { res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' }); }
  catch (e) { throw new Error('Mất kết nối mạng'); }
  const data = await res.json().catch(() => ({ ok: false, message: 'Máy chủ trả lời lạ (' + res.status + ')' }));
  if (res.status === 401 && /trợ giảng/.test(data.message || '')) {
    const p = prompt('Nhập mã trợ giảng:'); if (p) { LS.set('dd_tapin', p.trim()); return api(path, opts); }
  }
  if (res.status === 401 && /giáo viên/.test(data.message || '') && teacherPass) { teacherLogout(); toast('Mật khẩu giáo viên đã đổi – hãy đăng nhập lại.'); }
  if (!res.ok || data.ok === false) throw new Error(data.message || ('Lỗi ' + res.status));
  return data;
}

// ---------------- học sinh, cài đặt, Web Trả Bài ----------------
let students = LS.get('dd_students', []), hiddenStudents = [];
let settings = LS.get('dd_settings', { slots: [], teacherName: 'Ms. Nghi', school: 'MS. NGHI ENGLISH' });
let trabai = LS.get('dd_trabai', { lessons: [], progress: {}, reminders: {} });
async function loadStudents(refresh) {
  try {
    const d = await api('/api/students' + (refresh ? '?refresh=1' : ''));
    if (d.students && d.students.length) { students = d.students; LS.set('dd_students', students); }
    hiddenStudents = d.hidden || [];
    if (d.settings) { settings = d.settings; LS.set('dd_settings', settings); }
    if (d.warning) toast(d.warning, 4000); else if (refresh) toast('Đã cập nhật ' + students.length + ' học sinh.');
  } catch (e) { toast('Chưa tải được danh sách học sinh: ' + e.message); }
  buildLists(); renderTiles(); renderShift();
  if (curTab === 'teacher' && tSub.cur === 'students') renderStudentAdmin();
}
async function loadTraBai(refresh) {
  try {
    const d = await api('/api/trabai' + (refresh ? '?refresh=1' : ''));
    trabai = { lessons: d.lessons || [], progress: d.progress || {}, reminders: d.reminders || {} };
    LS.set('dd_trabai', trabai);
    if (d.warning && refresh) toast(d.warning, 4000);
    buildLists();
    if (curTab === 'ta') document.querySelectorAll('#dayList .stu.open').forEach(el => rerenderCard(el.dataset.id));
  } catch (e) { if (refresh) toast('Chưa lấy được điểm Trả Bài: ' + e.message); }
}
const gradeKey = g => 'L' + fold(g).replace(/[^a-z0-9]/g, '');
function buildLists() {
  const grades = [...new Set(students.map(s => s.grade))].sort((a, b) => gradeNum(a) - gradeNum(b) || a.localeCompare(b, 'vi'));
  [['clsSel', LS.get('dd_cls', 'ALL')], ['tCls', 'ALL'], ['jCls', '']].forEach(([id, def]) => {
    const el = $(id), cur = el.value || def;
    el.innerHTML = (id === 'jCls' ? '<option value="">Tất cả các lớp</option>' : '<option value="ALL">Tất cả các lớp</option>') + grades.map(g => `<option>${esc(g)}</option>`).join('');
    el.value = grades.includes(cur) ? cur : (id === 'jCls' ? '' : 'ALL');
  });
  $('gradeList').innerHTML = grades.map(g => `<option value="${esc(g)}">`).join('');
  $('slotList').innerHTML = (settings.slots || []).map(s => `<option value="${esc(s)}">`).join('');
  // danh sách bài học trên Web Trả Bài theo từng lớp (gợi ý khi gõ ô "Bài học")
  const by = {};
  trabai.lessons.forEach(l => { (by[gradeKey(l.grade)] = by[gradeKey(l.grade)] || []).push(l); });
  let box = $('lessonLists'); if (!box) { box = document.createElement('div'); box.id = 'lessonLists'; box.hidden = true; document.body.appendChild(box); }
  box.innerHTML = Object.entries(by).map(([k, ls]) => `<datalist id="${k}">${ls.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 60)
    .map(l => `<option value="${esc(l.label)}">${l.kind === 'exam' ? 'Đề thi' : 'Từ vựng'}${l.date ? ' · ' + esc(vnDate(l.date)) : ''}</option>`).join('')}</datalist>`).join('');
}
const stuOf = name => students.find(s => norm(s.name) === norm(name));
const reminderOf = name => { const s = stuOf(name); return (s && s.reminder) || trabai.reminders[norm(name)] || ''; };

// điểm trên Web Trả Bài
const toISO = d => { d = String(d || '').trim(); let m = d.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : ''; };
function findSub(r) {
  const subs = (trabai.progress[norm(r.student)] || []).filter(s => s.total > 0);
  if (!subs.length) return null;
  const L = fold(r.lesson), sameDay = s => toISO(s.date) === r.date;
  let c = L ? subs.filter(s => { const x = fold(s.lesson); return x && (x.includes(L) || L.includes(x)); }) : [];
  if (!c.length) c = subs.filter(sameDay);
  if (!c.length && !L) c = subs.filter(s => toISO(s.date) <= r.date);
  if (!c.length) return null;
  return c.filter(sameDay).pop() || c[c.length - 1];
}
const subText = s => `${s.lesson}${s.part && !/trả bài/i.test(s.part) ? ' (' + s.part + ')' : ''}: ${s.score}/${s.total} câu đúng${s.wrong ? ' · Từ sai: ' + s.wrong : ''}`;
function applyTraBai(r) {
  const s = findSub(r); if (!s) return false;
  r.hw = s.s10; r.trabai = subText(s);
  if (!r.lesson) r.lesson = s.lesson;
  if (!r.hw_status) r.hw_status = 'done';
  if (s.wrong && !/từ sai/i.test(r.todo || '')) r.todo = ((r.todo || '').trim() ? r.todo.trim() + ' ' : '') + 'Ôn lại các từ sai: ' + s.wrong + '.';
  return true;
}

// ---------------- dữ liệu ngày & hàng đợi lưu ----------------
let recs = {};                                // id -> bản ghi đang hiển thị
let pending = LS.get('dd_pending_v1', {});   // id -> bản ghi chưa lên máy chủ
let loadedDate = '', curTab = 'ta';
const openIds = new Set();
const dayRecs = () => Object.values(recs).filter(r => r.date === $('taDate').value).sort((a, b) => (a.created || 0) - (b.created || 0) || a.student.localeCompare(b.student, 'vi'));

async function loadDay(date, target) {
  setSync('Đang tải ngày ' + vnDate(date) + '…', 'warn');
  try {
    const d = await api('/api/day?date=' + date);
    recs = {};
    d.records.forEach((r, i) => { r.created = i; recs[r.id] = r; });
    Object.values(pending).forEach(p => { if (p.date === date && !(recs[p.id] && recs[p.id].state === 'final' && !teacherPass)) recs[p.id] = Object.assign({}, recs[p.id], p); });
    setSync(Object.keys(pending).length ? 'Còn bản chưa lưu' : 'Đã đồng bộ', Object.keys(pending).length ? 'warn' : '');
  } catch (e) {
    setSync('Không tải được – đang dùng dữ liệu trên máy', 'err');
    recs = {}; Object.values(pending).forEach(p => { if (p.date === date) recs[p.id] = p; });
  }
  if (loadedDate !== date + target) { openIds.clear(); loadedDate = date + target; }
  target === 'teacher' ? renderTeacherDay() : renderDay();
}

function queueSave(r) {
  r.updated_at = Date.now();
  pending[r.id] = Object.assign({}, r);
  LS.set('dd_pending_v1', pending) || toast('Bộ nhớ đầy – đừng đóng trang tới khi lưu xong.');
  updateBar();
  clearTimeout(queueSave.t); queueSave.t = setTimeout(flush, 700);
}
let flushing = false, flushErr = '';
async function flush() {
  const ids = Object.keys(pending);
  if (flushing || !ids.length) { updateBar(); return; }
  flushing = true; setSync('Đang lưu ' + ids.length + ' bản…', 'warn');
  const sent = {}; ids.forEach(id => sent[id] = JSON.stringify(pending[id]));
  let dupReload = false;
  try {
    const d = await api('/api/records', { method: 'POST', body: { records: ids.map(id => pending[id]) } });
    flushErr = '';
    d.results.forEach(x => {
      if (x.ok || x.locked) { if (JSON.stringify(pending[x.id]) === sent[x.id]) delete pending[x.id]; }
      if (x.ok && recs[x.id]) recs[x.id].state = x.state;
      if (x.locked) toast(x.message);
      if (x.duplicate) { delete pending[x.id]; delete recs[x.id]; dupReload = true; toast(x.message + ' Đã mở phiếu có sẵn.'); }
      if (!x.ok && !x.locked && !x.duplicate) flushErr = x.message;
    });
    LS.set('dd_pending_v1', pending);
    setSync(Object.keys(pending).length ? 'Còn bản chưa lưu' : 'Đã lưu lên máy chủ', Object.keys(pending).length ? 'warn' : '');
  } catch (e) { flushErr = e.message; setSync('Chưa lưu được – sẽ tự thử lại', 'err'); }
  flushing = false; updateBar(); refreshStateBadges();
  if (dupReload) loadDay(curTab === 'teacher' ? $('tDate').value : $('taDate').value, curTab === 'teacher' ? 'teacher' : 'ta');
  if (Object.keys(pending).length && !flushErr) setTimeout(flush, 300);
}
setInterval(flush, 15000);
addEventListener('online', () => { flush(); syncAll(true); });
addEventListener('beforeunload', e => { if (Object.keys(pending).length) { e.preventDefault(); e.returnValue = ''; } });

function updateBar() {
  const n = Object.keys(pending).length;
  $('pend').classList.toggle('hidden', !n);
  $('pendTxt').textContent = `⚠️ ${n} bản chưa lên máy chủ – đang giữ trên máy này và tự gửi lại.` + (flushErr ? ' Lý do: ' + flushErr : '');
  const list = dayRecs(), drafts = list.filter(r => r.state === 'draft').length, sentN = list.length - drafts;
  const noEval = list.filter(needsScore).length;
  $('barInfo').innerHTML = list.length ? `${list.length} em · ${drafts} nháp${sentN ? ' · ' + sentN + ' đã gửi' : ''}${noEval ? `<br><span style="color:var(--warn)">${noEval} em chưa chấm điểm</span>` : ''}` : 'Chưa điểm danh em nào';
  $('btnSend').disabled = !drafts;
  $('dayInfo').textContent = list.length ? '· ' + list.length + ' em' : '';
  updateKpis();
}

// ---------------- ca dạy ----------------
function renderShift() {
  const ta = $('taName').value.trim(), d = $('taDate').value, slot = $('taSlot').value.trim();
  $('shiftTxt').textContent = `${ta || 'Chưa nhập tên trợ giảng'} · ${shortDate(d)}${d === todayISO() ? ' (hôm nay)' : ''} · ${slot || 'chưa chọn giờ'}`;
}
function toggleShift(force) { const f = $('shiftForm'); const show = force == null ? f.classList.contains('hidden') : force; f.classList.toggle('hidden', !show); $('shiftSum').classList.toggle('hidden', show); if (!show) renderShift(); }
function shiftDay(n) { $('taDate').value = addDays($('taDate').value || todayISO(), n); onTaDate(); }
function onTaDate() { renderShift(); loadDay($('taDate').value, 'ta'); }
function slotNow() {
  const d = new Date(), mins = d.getHours() * 60 + d.getMinutes();
  const toM = s => { const m = String(s).match(/(\d{1,2})[:h](\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const hit = (settings.slots || []).find(s => { const a = toM(s), b = toM(String(s).split('-')[1] || ''); return a != null && (b != null ? mins >= a - 30 && mins <= b : Math.abs(mins - a) <= 45); });
  const end = mins + 90;
  $('taSlot').value = hit || `${pad(d.getHours())}:${pad(d.getMinutes())} - ${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}`;
  onSlotChange();
}
function onSlotChange() {
  const v = $('taSlot').value.trim(); LS.set('dd_slot', v); renderShift();
  dayRecs().filter(r => r.state !== 'final' && !r.slot).forEach(r => { r.slot = v; queueSave(r); });
}
function onTaName() {
  const v = $('taName').value.trim(); LS.set('dd_ta', v); renderShift();
  dayRecs().filter(r => r.state === 'draft' && !r.ta).forEach(r => { r.ta = v; queueSave(r); });
}

// ---------------- lưới điểm danh ----------------
let rosterFilter = 'all';
function rosterList() {
  const cls = $('clsSel').value, q = fold($('stuSearch').value);
  return students.filter(s => (cls === 'ALL' || s.grade === cls) && (!q || fold(s.name).includes(q))).sort(byGrade);
}
function renderTiles() {
  const cls = $('clsSel').value, inDay = new Map(dayRecs().map(r => [norm(r.student), r]));
  const all = rosterList();
  const list = all.filter(s => rosterFilter === 'all' || (rosterFilter === 'done') === inDay.has(norm(s.name)));
  const missing = all.filter(s => !inDay.has(norm(s.name)));
  $('btnAllPresent').textContent = missing.length ? `✓ ${missing.length} em còn lại có mặt` : '✓ Đã điểm danh hết';
  $('btnAllPresent').disabled = !missing.length;
  const ic = { present: '✅', late: '⏰', excused: '📩', absent: '❌' };
  $('stuTiles').innerHTML = list.length ? list.map(s => {
    const r = inDay.get(norm(s.name));
    return `<button class="tile ${r ? r.status : ''}" data-name="${esc(s.name)}" data-grade="${esc(s.grade)}">${r ? `<span class="st">${ic[r.status]}</span>` : ''}${esc(s.name)}<small>${cls === 'ALL' ? esc(s.grade) : (r ? STATUS[r.status] : 'Chưa điểm danh')}</small></button>`;
  }).join('') : `<div class="empty" style="grid-column:1/-1"><span class="ic">🔍</span>${students.length ? (rosterFilter === 'missing' ? 'Đã điểm danh hết các em trong lớp này.' : 'Không có học sinh khớp.') : 'Chưa có danh sách học sinh. <a href="#" onclick="loadStudents(true);return false">Tải lại</a>'}</div>`;
  updateKpis();
}
function updateKpis() {
  const all = rosterList(), set = new Set(all.map(s => norm(s.name)));
  const list = dayRecs().filter(r => $('clsSel').value === 'ALL' || set.has(norm(r.student)));
  const present = list.filter(r => !isAbsent(r)).length, absent = list.length - present, missing = Math.max(0, all.length - list.filter(r => set.has(norm(r.student))).length);
  $('kPresent').textContent = present; $('kAbsent').textContent = absent; $('kMissing').textContent = missing;
  const tot = all.length || 1, done = all.length - missing;
  $('progDay').style.width = (done / tot * 100) + '%';
  $('progDayTxt').textContent = all.length ? `${done}/${all.length}` : '';
}
function addStudent(name, grade, quiet) {
  const ex = dayRecs().find(r => norm(r.student) === norm(name));
  if (ex) { openIds.add(ex.id); rerenderCard(ex.id); scrollToCard(ex.id); return; }
  const r = { id: newId(), date: $('taDate').value, student: name, grade, ta: $('taName').value.trim(), slot: $('taSlot').value.trim(), status: 'present', att: null, hw: null, hw_status: '', lesson: '', note: '', todo: '', trabai: '', teacher_note: '', state: 'draft', created: Date.now() };
  recs[r.id] = r; queueSave(r);
  if (!quiet) { renderDay(); toast('✅ ' + name + ' có mặt'); }
  return r;
}
async function markAllPresent() {
  const inDay = new Set(dayRecs().map(r => norm(r.student)));
  const missing = rosterList().filter(s => !inDay.has(norm(s.name)));
  if (!missing.length) return;
  if (!await ask(`Ghi có mặt cho ${missing.length} em?`, missing.map(s => s.name).join(', ') + '\n\nEm nào vắng thì đổi lại trong phiếu bên dưới.', 'Ghi có mặt')) return;
  missing.forEach(s => addStudent(s.name, s.grade, true));
  renderDay(); toast(`Đã ghi có mặt ${missing.length} em.`);
}
function scrollToCard(id) { setTimeout(() => { const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30); }

// ---------------- phiếu từng học sinh ----------------
function nums(r, f, lock) {
  return `<div class="nums">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button data-act="${f}" data-v="${n}" class="${r[f] === n ? 'on' : ''} ${n < 5 ? 'vlo' : n < 7 ? 'lo' : ''}" ${lock ? 'disabled' : ''}>${n}</button>`).join('')}</div>`;
}
function headPills(r, teacher) {
  const st = STATE[r.state] || STATE.draft, p = [];
  p.push(`<span class="pill p-${r.status}">${STATUS[r.status]}</span>`);
  if (!isAbsent(r)) {
    if (r.att != null) p.push(`<span class="pill">🙂 ${r.att}</span>`);
    if (r.hw != null) p.push(`<span class="pill">📚 ${r.hw}</span>`);
    if (needsScore(r)) p.push('<span class="pill p-todo">Chưa chấm</span>');
  }
  p.push(`<span class="pill ${st[1]}">${st[0]}</span>`);
  if (pending[r.id]) p.push('<span class="pill p-wait">chưa lưu</span>');
  if (teacher && r.ta) p.push(`<span class="pill">TG: ${esc(r.ta)}</span>`);
  return p.join('');
}
function cardHTML(r, teacher) {
  const lock = r.state === 'final' && !teacher, dis = lock ? 'disabled' : '', absent = isAbsent(r), open = openIds.has(r.id);
  const rem = reminderOf(r.student), sub = !absent && findSub(r);
  const mic = f => lock ? '' : `<button class="mic" data-act="mic" data-for="${f}">🎤 Nói</button>`;
  return `<div class="stu ${r.state} ${open ? 'open' : ''}" data-id="${esc(r.id)}">
    <div class="stu-hd" data-act="toggle">
      <div class="av" style="background:${colorOf(r.student)}">${esc(initials(r.student))}</div>
      <div class="nm"><b>${esc(r.student)} <span class="muted" style="font-weight:600">${esc(r.grade)}</span></b><div class="pills" data-pills>${headPills(r, teacher)}</div></div>
      <span class="chev">⌄</span>
    </div>
    <div class="stu-bd">${open ? `
      ${rem ? `<div class="remind">📌 <b>Lưu ý của giáo viên:</b> ${esc(rem)}</div>` : ''}
      <div class="sec"><span class="lbl">Đi học</span><div class="sbtn">${Object.keys(STATUS).map(k => `<button data-act="status" data-v="${k}" class="${r.status === k ? 'on' : ''} ${k === 'late' ? 'warn' : k !== 'present' ? 'bad' : ''}" ${dis}>${STATUS_ICON[k]}</button>`).join('')}</div></div>
      <div class="sec g2">
        <div><label>Giờ học</label><input data-f="slot" list="slotList" value="${esc(r.slot)}" ${dis}></div>
        <div><label>Bài học</label><input data-f="lesson" list="${gradeKey(r.grade)}" value="${esc(r.lesson)}" placeholder="Chọn hoặc gõ tên bài" ${dis}></div>
      </div>
      <div class="${absent ? 'hidden' : ''}">
        <div class="sec tb-box"><span>${r.trabai ? '🔗 <b>Trả Bài:</b> ' + esc(r.trabai) : sub ? '🔗 Web Trả Bài: <b>' + esc(sub.lesson) + '</b> – ' + sub.score + '/' + sub.total + ' câu đúng' + (toISO(sub.date) ? ' (' + esc(vnDate(toISO(sub.date))) + ')' : '') : '🔗 Chưa thấy bài nộp trên Web Trả Bài' + (r.lesson ? ' cho bài này' : '') + '.'}</span>${!lock && sub ? '<button data-act="tb">⚡ Lấy điểm</button>' : ''}</div>
        ${lock ? '' : `<div class="sec"><span class="lbl">Chọn nhanh</span><div class="chips">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip" data-act="preset" data-v="${k}">${p[0]}</button>`).join('')}</div></div>`}
        <div class="sec"><div class="score-h"><span class="lbl">Thái độ & tập trung</span><span class="big">${r.att == null ? '–' : r.att + '/10'}</span></div>${nums(r, 'att', lock)}</div>
        <div class="sec"><div class="score-h"><span class="lbl">Bài tập / từ vựng</span><span class="big">${r.hw == null ? '–' : r.hw + '/10'}</span></div>${nums(r, 'hw', lock)}
          <div class="sbtn" style="margin-top:6px">${Object.entries(HWS).map(([k, v]) => `<button class="btn-sm ${r.hw_status === k ? 'on' : ''} ${k === 'none' ? 'bad' : k === 'partial' ? 'warn' : ''}" data-act="hws" data-v="${k}" ${dis}>${v}</button>`).join('')}</div></div>
        <div class="sec"><label>Nhận xét hôm nay</label>
          ${lock ? '' : `<div class="chips" style="margin-bottom:6px">${TAGS.map(t => `<button class="chip" data-act="tag" data-v="${esc(t)}">+ ${esc(t.replace(/\.$/, ''))}</button>`).join('')}</div>`}
          <div class="note-box">${mic('note')}<textarea data-f="note" rows="3" ${dis} placeholder="Hôm nay con…">${esc(r.note)}</textarea></div></div>
        <div class="sec"><label>Dặn dò – con cần học gì</label><div class="note-box">${mic('todo')}<textarea data-f="todo" rows="2" ${dis} placeholder="VD: Học lại 10 từ sai, làm bài trang 15…">${esc(r.todo)}</textarea></div></div>
      </div>
      ${teacher ? `<div class="sec"><label>Ghi chú của giáo viên</label><div class="note-box">${mic('teacher_note')}<textarea data-f="teacher_note" rows="2">${esc(r.teacher_note)}</textarea></div></div>`
        : (r.teacher_note ? `<div class="tnote">👩‍🏫 <b>Giáo viên:</b> ${esc(r.teacher_note)}</div>` : '')}
      <div class="stu-ft"><span class="muted">${lock ? '🔒 Giáo viên đã xác nhận – không sửa được.' : 'Tự lưu khi nhập.'}</span>
        ${(teacher || r.state === 'draft') ? '<button class="btn-sm btn-del" data-act="del">🗑 Xóa</button>' : ''}</div>` : ''}
    </div>
  </div>`;
}
function renderDay() {
  const list = dayRecs();
  if (list.length && !openIds.size) { const first = list.find(needsScore); if (first) openIds.add(first.id); }
  $('dayList').innerHTML = list.length ? list.map(r => cardHTML(r, false)).join('')
    : '<div class="card empty"><span class="ic">🗒️</span>Chưa có học sinh nào trong buổi này.<br>Bấm tên học sinh ở phần <b>Điểm danh</b> để bắt đầu.</div>';
  renderTiles(); updateBar(); updateOpenAllBtn();
}
function rerenderCard(id) {
  const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`), r = recs[id];
  if (!el || !r) return;
  el.outerHTML = cardHTML(r, !!el.closest('#teacher'));
}
function refreshHead(id) {
  const el = document.querySelector(`.stu[data-id="${CSS.escape(id)}"]`), r = recs[id];
  if (el && r) { el.querySelector('[data-pills]').innerHTML = headPills(r, !!el.closest('#teacher')); el.className = `stu ${r.state} ${openIds.has(id) ? 'open' : ''}`; }
}
function refreshStateBadges() { document.querySelectorAll('.stu[data-id]').forEach(el => refreshHead(el.dataset.id)); }
function openAll(listId) {
  const box = $(listId || 'dayList'), ids = [...box.querySelectorAll('.stu[data-id]')].map(e => e.dataset.id);
  const anyClosed = ids.some(id => !openIds.has(id));
  ids.forEach(id => anyClosed ? openIds.add(id) : openIds.delete(id));
  ids.forEach(rerenderCard); updateOpenAllBtn();
}
function updateOpenAllBtn() { const ids = [...document.querySelectorAll('#dayList .stu[data-id]')].map(e => e.dataset.id); $('btnOpenAll').textContent = ids.length && ids.every(id => openIds.has(id)) ? 'Thu gọn hết' : 'Mở hết'; }

function onCardInput(ev) {
  const card = ev.target.closest('.stu[data-id]'); if (!card) return;
  const r = recs[card.dataset.id], f = ev.target.dataset.f; if (!r || !f) return;
  r[f] = ev.target.value;
  queueSave(r); refreshHead(r.id);
}
async function onCardClick(ev) {
  const btn = ev.target.closest('[data-act]'); if (!btn) return;
  const card = btn.closest('.stu[data-id]'), r = card && recs[card.dataset.id]; if (!r) return;
  const act = btn.dataset.act, v = btn.dataset.v, teacherView = !!btn.closest('#teacher');
  if (act === 'toggle') {
    if (ev.target.closest('button') && ev.target.closest('button') !== btn) return;
    openIds.has(r.id) ? openIds.delete(r.id) : openIds.add(r.id);
    rerenderCard(r.id); if (!teacherView) updateOpenAllBtn(); return;
  }
  if (act === 'mic') return toggleMic(btn, card.querySelector(`[data-f="${btn.dataset.for}"]`));
  if (act === 'del') {
    if (!await ask('Xóa ' + r.student + '?', 'Bỏ em này khỏi buổi ' + vnDate(r.date) + '.', 'Xóa', true)) return;
    try {
      await api('/api/records/' + encodeURIComponent(r.id), { method: 'DELETE' });
      delete pending[r.id]; LS.set('dd_pending_v1', pending); delete recs[r.id];
      teacherView ? renderTeacherDay() : renderDay(); toast('Đã xóa ' + r.student);
    } catch (e) { toast(e.message); }
    return;
  }
  if (r.state === 'final' && !teacherView) return;
  if (act === 'status') r.status = v;
  else if (act === 'att' || act === 'hw') r[act] = r[act] === +v ? null : +v;
  else if (act === 'hws') r.hw_status = r.hw_status === v ? '' : v;
  else if (act === 'preset') {
    const p = PRESETS[v]; Object.assign(r, p[1]);
    if (!norm(r.note).includes(norm(p[2]))) r.note = ((r.note || '').trim() ? r.note.trim() + ' ' : '') + p[2];
    if (p[3] && !norm(r.todo).includes(norm(p[3]))) r.todo = ((r.todo || '').trim() ? r.todo.trim() + ' ' : '') + p[3];
  } else if (act === 'tag') { if (!norm(r.note).includes(norm(v))) r.note = ((r.note || '').trim() ? r.note.trim() + ' ' : '') + v; }
  else if (act === 'tb') { if (applyTraBai(r)) toast('Đã lấy điểm Trả Bài: ' + r.hw + '/10'); }
  else return;
  queueSave(r); rerenderCard(r.id);
  if (!teacherView) { renderTiles(); updateBar(); } else renderTeacherKpi();
}
document.addEventListener('input', ev => { if (ev.target.closest('.stu')) onCardInput(ev); });
document.addEventListener('click', ev => { if (ev.target.closest('.stu')) onCardClick(ev); });
$('stuTiles').addEventListener('click', ev => { const c = ev.target.closest('.tile'); if (c) addStudent(c.dataset.name, c.dataset.grade); });
$('rosterFilter').addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; rosterFilter = b.dataset.v; [...$('rosterFilter').children].forEach(x => x.classList.toggle('on', x === b)); renderTiles(); });

async function trabaiFillAll() {
  await loadTraBai(true);
  const list = dayRecs().filter(r => r.state !== 'final' && !isAbsent(r));
  let n = 0; list.forEach(r => { if (applyTraBai(r)) { n++; queueSave(r); } });
  renderDay();
  toast(n ? `Đã lấy điểm Trả Bài cho ${n}/${list.length} em.` : 'Chưa thấy bài nộp trên Web Trả Bài cho các em hôm nay.', 3500);
}

async function sendDay() {
  const date = $('taDate').value, list = dayRecs(), drafts = list.filter(r => r.state === 'draft');
  if (!drafts.length) return;
  if (!$('taName').value.trim()) { toggleShift(true); $('taName').focus(); return toast('Nhập tên trợ giảng trước khi gửi nhé.'); }
  const noEval = drafts.filter(needsScore);
  if (!await ask(`Gửi ${drafts.length} em cho giáo viên?`, (noEval.length ? `⚠️ Còn ${noEval.length} em chưa chấm điểm: ${noEval.map(r => r.student).join(', ')}.\n\n` : '') + `Ngày ${vnDate(date)}. Vẫn sửa được cho tới khi giáo viên xác nhận.`, '📨 Gửi')) return;
  await flush();
  if (Object.keys(pending).some(id => pending[id].date === date)) return toast('Còn bản chưa lưu lên máy chủ. Kiểm tra mạng rồi bấm Gửi lại.');
  $('btnSend').disabled = true;
  try {
    const d = await api('/api/day/send', { method: 'POST', body: { date } });
    toast(`📨 Đã gửi ${d.count} em cho giáo viên.`); loadDay(date, 'ta');
  } catch (e) { toast('Chưa gửi được: ' + e.message); updateBar(); }
}

// ---------------- nhập bằng giọng nói (trình duyệt hoặc app Android) ----------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const nativeSpeech = !!(APP && APP.startSpeech);
let rec = null, recBtn = null, voiceLang = LS.get('dd_voice', 'en-US');
function stopMic() {
  if (rec) { try { rec === 'native' ? APP.stopSpeech() : rec.stop(); } catch (e) {} }
  rec = null; if (recBtn) { recBtn.classList.remove('rec'); recBtn.textContent = '🎤 Nói'; } recBtn = null;
}
function toggleMic(btn, ta) {
  if (!ta) return;
  if (rec) { const same = recBtn === btn; stopMic(); if (same) return; }
  let base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : '';
  const put = t => { ta.value = base + t.trim(); ta.dispatchEvent(new Event('input', { bubbles: true })); };
  if (nativeSpeech) {
    window.__appSpeech = (type, text) => {
      if (rec !== 'native') return;
      if (type === 'partial') put(text);
      else if (type === 'final') { put(text); base = ta.value ? ta.value.replace(/\s+$/, '') + ' ' : ''; }
      else if (type === 'error') { toast(text || 'Không nghe rõ, thử lại nhé.'); stopMic(); }
      else if (type === 'end') stopMic();
    };
    rec = 'native'; recBtn = btn; btn.classList.add('rec'); btn.textContent = '⏹ ' + (voiceLang === 'en-US' ? 'EN' : 'VI');
    APP.startSpeech(voiceLang); return;
  }
  if (!SR) return toast('Thiết bị chưa hỗ trợ nói – dùng nút micro trên bàn phím điện thoại nhé.');
  const r = new SR(); r.lang = voiceLang; r.continuous = true; r.interimResults = true;
  r.onresult = e => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; put(t); };
  r.onerror = e => { if (e.error === 'not-allowed') toast('Micro đang bị chặn – hãy cho phép micro.'); };
  r.onend = () => { if (rec === r) stopMic(); };
  rec = r; recBtn = btn; btn.classList.add('rec'); btn.textContent = '⏹ ' + (voiceLang === 'en-US' ? 'EN' : 'VI');
  try { r.start(); } catch (e) { stopMic(); }
}
function voiceLabel() { $('voiceBtn').textContent = voiceLang === 'en-US' ? '🇬🇧 Tiếng Anh (bấm để đổi)' : '🇻🇳 Tiếng Việt (bấm để đổi)'; }
function toggleVoiceLang() { stopMic(); voiceLang = voiceLang === 'en-US' ? 'vi-VN' : 'en-US'; LS.set('dd_voice', voiceLang); voiceLabel(); }

// ---------------- chuyển tab ----------------
function showTab(t) {
  curTab = t; stopMic();
  $('ta').classList.toggle('hidden', t !== 'ta'); $('teacher').classList.toggle('hidden', t !== 'teacher');
  $('tabTA').classList.toggle('on', t === 'ta'); $('tabT').classList.toggle('on', t === 'teacher');
  $('bar').classList.toggle('hidden', t !== 'ta');
  document.body.style.paddingBottom = t === 'ta' ? '' : '24px';
  if (t === 'ta') loadDay($('taDate').value, 'ta');
  else if (teacherPass) { $('tLogin').classList.add('hidden'); $('tArea').classList.remove('hidden'); tSub(tSub.cur || 'day'); }
  else setTimeout(() => $('tPass').focus(), 50);
  scrollTo(0, 0);
}
function syncAll(quiet) {
  loadStudents(!quiet); loadTraBai(!quiet); flush();
  if (curTab === 'ta') loadDay($('taDate').value, 'ta'); else if (teacherPass) tSub(tSub.cur || 'day');
}

// ---------------- GIÁO VIÊN ----------------
async function teacherLogin() {
  const p = $('tPass').value.trim(); if (!p) return;
  try {
    await api('/api/teacher/login', { method: 'POST', body: { pass: p } });
    teacherPass = p; sessionStorage.setItem('dd_tpass', p); $('tPass').value = ''; $('tLoginErr').textContent = '';
    $('tabT').textContent = '🔓 Giáo viên'; showTab('teacher');
  } catch (e) { $('tLoginErr').textContent = e.message; }
}
function teacherLogout() { teacherPass = ''; sessionStorage.removeItem('dd_tpass'); $('tabT').textContent = '🔒 Giáo viên'; $('tLogin').classList.remove('hidden'); $('tArea').classList.add('hidden'); }
const SUBS = { day: 'tDay', journal: 'tJournal', month: 'tMonth', students: 'tStudents', settings: 'tSettings' };
function tSub(s) {
  tSub.cur = s;
  Object.entries(SUBS).forEach(([k, id]) => $(id).classList.toggle('hidden', k !== s));
  [...$('tSubs').children].forEach(b => b.classList.toggle('on', b.dataset.s === s));
  if (s === 'day') loadDay($('tDate').value, 'teacher');
  else if (s === 'journal') loadJournal();
  else if (s === 'month') loadMonth();
  else if (s === 'students') { renderStudentAdmin(); loadStudents(false); }
  else if (s === 'settings') renderSettings();
}
$('tSubs').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) tSub(b.dataset.s); });
function tShiftDay(n) { $('tDate').value = addDays($('tDate').value || todayISO(), n); loadDay($('tDate').value, 'teacher'); }
function renderTeacherKpi() {
  const list = Object.values(recs), c = s => list.filter(r => r.state === s).length;
  $('tDayKpi').innerHTML = `<span class="kpi">Tổng <b>${list.length}</b></span><span class="kpi ok">Có mặt <b>${list.filter(r => !isAbsent(r)).length}</b></span><span class="kpi bad">Vắng <b>${list.filter(isAbsent).length}</b></span>`
    + `<span class="kpi">Nháp <b>${c('draft')}</b></span><span class="kpi warn">Chờ xác nhận <b>${c('sent')}</b></span><span class="kpi ok">Đã xác nhận <b>${c('final')}</b></span>`;
  const byTa = {};
  list.forEach(r => { const k = r.ta || '(chưa ghi tên)'; (byTa[k] = byTa[k] || { n: 0, slots: new Set() }).n++; if (r.slot) byTa[k].slots.add(r.slot); });
  $('taSummary').innerHTML = Object.entries(byTa).map(([k, v]) => `<span class="pill" style="font-size:12.5px;padding:5px 10px">👩‍🏫 ${esc(k)}: <b>${v.n} em</b>${v.slots.size ? ' · ' + esc([...v.slots].join(', ')) : ''}</span>`).join('');
  const sent = c('sent');
  $('btnConfirmDay').textContent = sent ? `✅ Xác nhận ${sent} buổi đã gửi` : '✅ Không có buổi chờ xác nhận';
  $('btnConfirmDay').disabled = !sent;
}
function renderTeacherDay() {
  const list = Object.values(recs).sort(byGrade);
  renderTeacherKpi();
  $('tDayList').innerHTML = list.length ? list.map(r => cardHTML(r, true)).join('') : '<div class="card empty"><span class="ic">📭</span>Ngày này chưa có điểm danh.</div>';
}
async function confirmIds(ids, label) {
  if (!ids.length || !await ask(`Xác nhận ${ids.length} buổi${label || ''}?`, 'Sau khi xác nhận, trợ giảng không sửa được nữa.', '✅ Xác nhận')) return false;
  await flush();
  try { const d = await api('/api/teacher/confirm', { method: 'POST', body: { ids } }); toast(`Đã xác nhận ${d.count} buổi.`); return true; }
  catch (e) { toast(e.message); return false; }
}
async function confirmDay() { if (await confirmIds(Object.values(recs).filter(r => r.state === 'sent').map(r => r.id))) loadDay($('tDate').value, 'teacher'); }

// ----- dữ liệu tháng (nhật ký + báo cáo) -----
let month = { m: '', records: [], evals: {} };
async function fetchMonth(m) {
  setSync('Đang tải tháng ' + m.slice(5) + '/' + m.slice(0, 4) + '…', 'warn');
  try {
    const d = await api('/api/teacher/month?month=' + m);
    month = { m, records: d.records, evals: Object.fromEntries(d.evals.map(e => [norm(e.student), e.text])) };
    setSync('Đã đồng bộ');
  } catch (e) { setSync(e.message, 'err'); }
}

// ----- nhật ký -----
let jLimit = 60;
async function loadJournal() { jLimit = 60; await fetchMonth($('jMonth').value); renderJournal(); }
function journalRows() {
  const q = fold($('jSearch').value), cls = $('jCls').value, st = $('jState').value;
  return month.records.filter(r => (!cls || r.grade === cls) && (!st || r.state === st) && (!q || fold([r.student, r.ta, r.lesson, r.note].join(' ')).includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || a.student.localeCompare(b.student, 'vi'));
}
function renderJournal() {
  const rows = journalRows(), sent = rows.filter(r => r.state === 'sent');
  $('jInfo').textContent = `${rows.length} buổi · ${rows.filter(r => !isAbsent(r)).length} có mặt · ${sent.length} chờ xác nhận`;
  $('jConfirm').textContent = sent.length ? `✅ Xác nhận ${sent.length} buổi đang lọc` : '✅ Không có buổi chờ';
  $('jConfirm').disabled = !sent.length;
  $('jBody').innerHTML = rows.slice(0, jLimit).map(r => `<tr class="click" data-date="${r.date}" data-id="${esc(r.id)}">
      <td><b>${shortDate(r.date)}</b><div class="muted">${esc(r.slot)}</div></td>
      <td><b>${esc(r.student)}</b><div class="muted">${esc(r.grade)}${r.ta ? ' · TG ' + esc(r.ta) : ''}</div></td>
      <td class="num">${isAbsent(r) ? `<span class="pill p-${r.status}">${STATUS[r.status]}</span>` : `🙂 ${r.att ?? '–'} · 📚 ${r.hw ?? '–'}${r.status === 'late' ? '<div class="pill p-late">Trễ</div>' : ''}`}</td>
      <td>${r.lesson ? '<b>' + esc(r.lesson) + '</b> ' : ''}${esc(r.note)}${r.teacher_note ? '<div class="muted">👩‍🏫 ' + esc(r.teacher_note) + '</div>' : ''}</td>
      <td><span class="pill ${STATE[r.state][1]}">${STATE[r.state][0]}</span></td></tr>`).join('')
    || '<tr><td colspan="5" class="empty">Không có buổi nào.</td></tr>';
  $('jMore').classList.toggle('hidden', rows.length <= jLimit);
}
function journalMore() { jLimit += 100; renderJournal(); }
async function journalConfirm() { if (await confirmIds(journalRows().filter(r => r.state === 'sent').map(r => r.id), ' đang lọc')) loadJournal(); }
$('jBody').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-date]'); if (!tr) return; $('tDate').value = tr.dataset.date; openIds.clear(); openIds.add(tr.dataset.id); loadedDate = tr.dataset.date + 'teacher'; tSub('day'); scrollToCard(tr.dataset.id); });

// ----- báo cáo phụ huynh theo tháng -----
async function loadMonth() { await fetchMonth($('tMonthSel').value); renderMonth(); }
const avgOf = (rows, f) => { const v = rows.filter(r => !isAbsent(r) && r[f] != null); return v.length ? v.reduce((s, r) => s + r[f], 0) / v.length : null; };
function groupMonth() {
  const cls = $('tCls').value, by = {};
  month.records.filter(r => r.state !== 'draft').forEach(r => {
    if (cls !== 'ALL' && r.grade !== cls) return;
    const k = norm(r.student); (by[k] = by[k] || { k, name: r.student, grade: r.grade, rows: [] }).rows.push(r);
  });
  return Object.values(by).map(g => {
    g.rows.sort((a, b) => a.date.localeCompare(b.date));
    const half = Math.ceil(g.rows.length / 2), a1 = avgOf(g.rows.slice(0, half), 'hw'), a2 = avgOf(g.rows.slice(half), 'hw');
    return Object.assign(g, {
      present: g.rows.filter(r => !isAbsent(r)).length, late: g.rows.filter(r => r.status === 'late').length, absent: g.rows.filter(isAbsent).length,
      attN: avgOf(g.rows, 'att'), hwN: avgOf(g.rows, 'hw'), trend: g.rows.length >= 4 && a1 != null && a2 != null ? a2 - a1 : 0,
      waiting: g.rows.filter(r => r.state === 'sent').length
    });
  }).sort(byGrade);
}
const monthLabel = () => { const m = month.m || $('tMonthSel').value; return m.slice(5) + '/' + m.slice(0, 4); };
function autoComment(g) {
  const parts = [];
  let s = `Trong tháng ${monthLabel()}, con đi học ${g.present}/${g.rows.length} buổi`;
  if (g.late) s += `, đi trễ ${g.late} buổi`;
  if (g.absent) s += `, vắng ${g.absent} buổi`;
  parts.push(s + '.');
  if (g.attN != null) parts.push(`Thái độ và sự tập trung trong giờ học ${word(g.attN)} (${sc(g.attN)}/10).`);
  if (g.hwN != null) parts.push(`Bài tập và từ vựng ${word(g.hwN)} (${sc(g.hwN)}/10)` + (g.trend >= 0.8 ? ', có tiến bộ rõ so với đầu tháng.' : g.trend <= -0.8 ? ', cuối tháng có phần giảm sút, con cần cố gắng hơn.' : '.'));
  const lessons = uniq(g.rows.map(r => r.lesson));
  if (lessons.length) parts.push('Nội dung đã học: ' + lessons.join(', ') + '.');
  const notes = uniq(g.rows.filter(r => !isAbsent(r)).map(r => r.note)).slice(-3);
  if (notes.length) parts.push('Nhận xét trên lớp: ' + notes.map(n => n.replace(/[.\s]+$/, '')).join('; ') + '.');
  const todos = uniq(g.rows.map(r => r.todo)).slice(-3);
  if (todos.length) parts.push('Con cần ôn thêm: ' + todos.map(n => n.replace(/[.\s]+$/, '')).join('; ') + '.');
  const avg = [g.attN, g.hwN].filter(x => x != null), m = avg.length ? avg.reduce((a, b) => a + b, 0) / avg.length : null;
  parts.push(m == null ? 'Mong phụ huynh nhắc con đi học đều hơn.' : m >= 8 ? 'Con đang học rất tốt, mong phụ huynh tiếp tục động viên con.' : m >= 6.5 ? 'Mong phụ huynh nhắc con ôn bài ở nhà để tiến bộ hơn.' : 'Mong phụ huynh phối hợp kèm con ôn bài ở nhà thường xuyên hơn.');
  return parts.join(' ');
}
function renderMonth() {
  const gs = groupMonth(), f = $('tFilter').value, q = fold($('tStuSearch').value);
  const done = gs.filter(g => (month.evals[g.k] || '').trim()).length;
  $('progBar').style.width = gs.length ? (done / gs.length * 100) + '%' : '0';
  $('progTxt').textContent = gs.length ? `${done}/${gs.length} em đã có nhận xét` : '';
  const list = gs.filter(g => (f === 'all' || (f === 'done') === !!(month.evals[g.k] || '').trim()) && (!q || fold(g.name).includes(q)));
  $('sumList').innerHTML = list.length ? list.map(sumCard).join('')
    : `<div class="card empty"><span class="ic">📭</span>${gs.length ? 'Không có học sinh nào trong bộ lọc này.' : 'Tháng này chưa có buổi nào trợ giảng đã gửi.'}</div>`;
  $('btnCopyAll').textContent = APP ? '📤 Gửi tất cả (Zalo)' : '📋 Copy tất cả (Zalo)';
}
function sumCard(g) {
  const ev = month.evals[g.k] || '';
  return `<div class="sum ${ev.trim() ? 'done' : ''}" data-k="${esc(g.k)}">
    <div class="sum-head"><div style="display:flex;gap:10px;align-items:center"><div class="av" style="background:${colorOf(g.name)}">${esc(initials(g.name))}</div><div><b style="font-size:16px">${esc(g.name)}</b> <span class="muted">${esc(g.grade)}</span></div></div>
      <span class="pill ${ev.trim() ? 'p-present' : 'p-todo'}" data-evbadge>${ev.trim() ? '✅ Đã có nhận xét' : '✏️ Chưa có nhận xét'}</span></div>
    <div class="stats">
      <span class="stat">📅 <b>${g.present}/${g.rows.length}</b> buổi</span>
      ${g.late ? `<span class="stat">⏰ trễ <b>${g.late}</b></span>` : ''}${g.absent ? `<span class="stat">❌ vắng <b>${g.absent}</b></span>` : ''}
      <span class="stat">🙂 Thái độ <b>${sc(g.attN)}</b></span><span class="stat">📚 Bài tập <b>${sc(g.hwN)}</b></span>
      ${g.trend >= 0.8 ? '<span class="stat" style="background:var(--ok-l)">📈 tiến bộ</span>' : g.trend <= -0.8 ? '<span class="stat" style="background:var(--bad-l)">📉 giảm</span>' : ''}
      ${g.waiting ? `<span class="stat" style="background:var(--sky-l)">${g.waiting} buổi chờ xác nhận</span>` : ''}
    </div>
    <details class="tl"><summary>Xem từng buổi (${g.rows.length})</summary>
      ${g.rows.map(r => `<div class="tl-row"><b>${shortDate(r.date)}</b> · ${STATUS[r.status]}${!isAbsent(r) && r.att != null ? ' · Thái độ ' + r.att : ''}${!isAbsent(r) && r.hw != null ? ' · Bài tập ' + r.hw : ''}${r.lesson ? ' · <i>' + esc(r.lesson) + '</i>' : ''}
        ${r.note ? '<div>💬 ' + esc(r.note) + '</div>' : ''}${r.trabai ? '<div>🔗 ' + esc(r.trabai) + '</div>' : ''}${r.todo ? '<div>📌 ' + esc(r.todo) + '</div>' : ''}${r.teacher_note ? '<div>👩‍🏫 ' + esc(r.teacher_note) + '</div>' : ''}</div>`).join('')}
    </details>
    <label>Nhận xét tổng hợp gửi phụ huynh <span class="saved" data-saved></span></label>
    <div class="note-box"><button class="mic" data-act="mic2">🎤 Nói</button><textarea rows="6" data-ev placeholder="Bấm ✨ để tạo bản nháp từ các buổi học, rồi sửa lại cho phù hợp…">${esc(ev)}</textarea></div>
    <div class="tools" style="margin-top:8px">
      <button class="btn-pri btn-sm" data-sact="auto">✨ Tạo nhận xét</button>
      <button class="btn-sky btn-sm" data-sact="zalo">${APP ? '📤 Gửi Zalo' : '📋 Copy gửi Zalo'}</button>
      <button class="btn-sm" data-sact="print">🖨 In / PDF</button>
    </div>
  </div>`;
}
const evTimers = {};
function saveEval(k, text, el) {
  month.evals[k] = text;
  const card = el && el.closest('.sum');
  if (card) {
    card.classList.toggle('done', !!text.trim());
    const b = card.querySelector('[data-evbadge]'); b.className = 'pill ' + (text.trim() ? 'p-present' : 'p-todo'); b.textContent = text.trim() ? '✅ Đã có nhận xét' : '✏️ Chưa có nhận xét';
    const sv = card.querySelector('[data-saved]'); sv.textContent = 'đang lưu…'; sv.style.color = '';
  }
  clearTimeout(evTimers[k]);
  evTimers[k] = setTimeout(async () => {
    const g = groupMonth().find(x => x.k === k), sv = card && card.querySelector('[data-saved]');
    try { await api('/api/teacher/eval', { method: 'POST', body: { month: month.m, student: g ? g.name : k, text } }); if (sv) sv.textContent = '✓ đã lưu'; }
    catch (e) { if (sv) { sv.textContent = '⚠️ chưa lưu'; sv.style.color = 'var(--bad)'; } toast('Chưa lưu được nhận xét: ' + e.message); }
    const gs = groupMonth(), done = gs.filter(x => (month.evals[x.k] || '').trim()).length;
    $('progBar').style.width = gs.length ? (done / gs.length * 100) + '%' : '0';
    $('progTxt').textContent = `${done}/${gs.length} em đã có nhận xét`;
  }, 700);
}
$('sumList').addEventListener('input', ev => { if (ev.target.matches('textarea[data-ev]')) saveEval(ev.target.closest('.sum').dataset.k, ev.target.value, ev.target); });
$('sumList').addEventListener('click', async ev => {
  const btn = ev.target.closest('button'); if (!btn) return;
  const card = btn.closest('.sum'), k = card.dataset.k, g = groupMonth().find(x => x.k === k), ta = card.querySelector('textarea[data-ev]');
  if (btn.dataset.act === 'mic2') return toggleMic(btn, ta);
  if (btn.dataset.sact === 'auto') {
    if (ta.value.trim() && !await ask('Thay nhận xét hiện tại?', 'Nhận xét đang có sẽ được thay bằng bản tạo tự động.', 'Thay')) return;
    ta.value = autoComment(g); saveEval(k, ta.value, ta); ta.focus();
  } else if (btn.dataset.sact === 'zalo') shareText(zaloText(g), 'Báo cáo ' + g.name);
  else if (btn.dataset.sact === 'print') printReports([g]);
});
function shareText(text, title) {
  if (APP && APP.share) return APP.share(text, title || 'Báo cáo học tập');
  copyText(text).then(() => toast('Đã copy – mở Zalo và dán gửi phụ huynh.'), () => toast('Không copy được, thử lại nhé.'));
}
async function draftAll() {
  const gs = groupMonth().filter(g => !(month.evals[g.k] || '').trim());
  if (!gs.length) return toast('Em nào cũng đã có nhận xét rồi.');
  if (!await ask(`Tạo nhận xét cho ${gs.length} em chưa có?`, 'Em đã có nhận xét sẽ giữ nguyên. Hãy đọc lại và sửa trước khi gửi.', '✨ Tạo')) return;
  const items = gs.map(g => ({ student: g.name, text: autoComment(g) }));
  try {
    await api('/api/teacher/evals', { method: 'POST', body: { month: month.m, items } });
    gs.forEach((g, i) => month.evals[g.k] = items[i].text);
    renderMonth(); toast(`Đã tạo nhận xét cho ${gs.length} em.`);
  } catch (e) { toast('Chưa tạo được: ' + e.message); }
}
const tName = () => settings.teacherName || '';
function zaloText(g) {
  const ev = (month.evals[g.k] || '').trim(), tn = tName(), ln = [];
  ln.push(`📋 BÁO CÁO HỌC TẬP THÁNG ${monthLabel()}`);
  ln.push(`Học sinh: ${g.name} – ${g.grade}`, '');
  ln.push('📊 KẾT QUẢ THÁNG NÀY');
  ln.push(`• Đi học: ${g.present}/${g.rows.length} buổi` + (g.late ? `, đi trễ ${g.late} buổi` : '') + (g.absent ? `, vắng ${g.absent} buổi` : ''));
  if (g.attN != null) ln.push(`• Thái độ học tập: ${sc(g.attN)}/10 – ${word(g.attN)}`);
  if (g.hwN != null) ln.push(`• Bài tập & từ vựng: ${sc(g.hwN)}/10 – ${word(g.hwN)}` + (g.trend >= 0.8 ? ' (có tiến bộ)' : ''));
  if (ev) ln.push('', '⭐ NHẬN XÉT CỦA GIÁO VIÊN', ev);
  ln.push('', '🗓 CHI TIẾT TỪNG BUỔI');
  g.rows.forEach(r => {
    let s = `▫️ ${shortDate(r.date)}: ${STATUS_ICON[r.status].slice(2)}`;
    if (!isAbsent(r)) s += (r.att != null ? ` · Thái độ ${r.att}/10` : '') + (r.hw != null ? ` · Bài tập ${r.hw}/10` : '');
    ln.push(s);
    if (r.lesson) ln.push(`   Bài học: ${cap(r.lesson)}`);
    if (r.note) ln.push(`   Nhận xét: ${dot(r.note)}`);
  });
  const todos = uniq(g.rows.map(r => r.todo)).slice(-3);
  if (todos.length) ln.push('', '📌 CON CẦN ÔN Ở NHÀ', ...todos.map(x => '• ' + dot(x)));
  ln.push('', 'Cảm ơn phụ huynh đã đồng hành cùng con! 🌷' + (tn ? `\n${tn}` : ''));
  return ln.join('\n');
}
async function copyAll() {
  const gs = groupMonth(); if (!gs.length) return toast('Chưa có dữ liệu.');
  const missing = gs.filter(g => !(month.evals[g.k] || '').trim()).length;
  if (missing && !await ask(`${missing} em chưa có nhận xét tổng hợp`, 'Vẫn gửi / copy báo cáo cả lớp?', 'Vẫn tiếp tục')) return;
  shareText(gs.map(zaloText).join('\n\n━━━━━━━━━━━━━━━━\n\n'), 'Báo cáo tháng ' + monthLabel());
}
function reportHTML(g) {
  const ev = (month.evals[g.k] || '').trim(), todos = uniq(g.rows.map(r => r.todo)).slice(-5), tn = tName();
  const tile = (label, big, small) => `<div class="rp-tile"><div class="rp-tl">${label}</div><div class="rp-big">${big}</div><div class="rp-sm">${small}</div></div>`;
  return `<div class="rp">
    <div class="rp-top"><div class="rp-school">${esc(settings.school || 'MS. NGHI ENGLISH')}</div>
      <h2>PHIẾU BÁO CÁO HỌC TẬP</h2><div class="rp-month">Tháng ${monthLabel()}</div></div>
    <div class="rp-info"><div>Học sinh: <b>${esc(g.name)}</b></div><div>Lớp: <b>${esc(g.grade)}</b></div>${tn ? `<div>Giáo viên: <b>${esc(tn)}</b></div>` : ''}</div>
    <h3>1. Kết quả tháng này</h3>
    <div class="rp-tiles">
      ${tile('Đi học', `${g.present}/${g.rows.length} buổi`, [g.late ? `Đi trễ ${g.late} buổi` : '', g.absent ? `Vắng ${g.absent} buổi` : ''].filter(Boolean).join(' · ') || 'Đi học đầy đủ')}
      ${tile('Thái độ học tập', g.attN == null ? '–' : sc(g.attN) + '/10', wordCap(g.attN))}
      ${tile('Bài tập & từ vựng', g.hwN == null ? '–' : sc(g.hwN) + '/10', wordCap(g.hwN) + (g.trend >= 0.8 ? ' · có tiến bộ' : ''))}
    </div>
    <h3>2. Nhận xét của giáo viên</h3>
    ${ev ? `<div class="rp-box">${esc(ev)}</div>` : '<div class="rp-lines"><div></div><div></div><div></div></div>'}
    <h3>3. Chi tiết từng buổi học</h3>
    <table class="rp-tb"><thead><tr><th>Ngày</th><th>Đi học</th><th>Thái độ</th><th>Bài tập</th><th>Bài học và nhận xét</th></tr></thead><tbody>
    ${g.rows.map(r => `<tr><td class="nw">${shortDate(r.date)}</td><td class="nw">${STATUS_ICON[r.status]}</td>
      <td class="c">${isAbsent(r) || r.att == null ? '–' : r.att + '/10'}</td><td class="c">${isAbsent(r) || r.hw == null ? '–' : r.hw + '/10'}</td>
      <td>${r.lesson ? `<b>${esc(cap(r.lesson))}</b><br>` : ''}${esc(dot(r.note)) || (isAbsent(r) ? 'Con nghỉ buổi này.' : '')}${r.trabai ? `<div class="tb">Trả bài: ${esc(r.trabai)}</div>` : ''}</td></tr>`).join('')}
    </tbody></table>
    ${todos.length ? `<h3>4. Con cần ôn ở nhà</h3><ul class="rp-ul">${todos.map(x => `<li>${esc(dot(x))}</li>`).join('')}</ul>` : ''}
    <div class="rp-sign"><div>Phụ huynh<br><small>(ký, ghi rõ họ tên)</small></div><div>Giáo viên<br><small>${esc(tn)}</small></div></div>
  </div>`;
}
function printReports(list) {
  list = list || groupMonth(); if (!list.length) return toast('Chưa có dữ liệu để in.');
  $('printArea').innerHTML = list.map(reportHTML).join('');
  const title = list.length === 1 ? 'BaoCao_' + list[0].name + '_' + month.m : 'BaoCao_' + month.m;
  setTimeout(() => { if (APP && APP.print) APP.print(title); else window.print(); }, 120);
}
addEventListener('afterprint', () => { if (!APP) $('printArea').innerHTML = ''; });
function exportCSV(rows) {
  if (!rows || !rows.length) return toast('Chưa có dữ liệu.');
  const head = ['Ngày', 'Học sinh', 'Lớp', 'Giờ', 'Điểm danh', 'Thái độ', 'Bài tập', 'Nộp bài', 'Bài học', 'Trả Bài', 'Nhận xét', 'Dặn dò', 'Ghi chú GV', 'Trợ giảng', 'Trạng thái', 'Nhận xét tháng'];
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = rows.map(r => [vnDate(r.date), r.student, r.grade, r.slot, STATUS[r.status], r.att, r.hw, (HWS[r.hw_status] || '').slice(2), r.lesson, r.trabai, r.note, r.todo, r.teacher_note, r.ta,
    r.state === 'final' ? 'Đã xác nhận' : r.state === 'sent' ? 'Chờ xác nhận' : 'Nháp', month.evals[norm(r.student)] || ''].map(q).join(','));
  const csv = '﻿' + [head.map(q).join(',')].concat(lines).join('\r\n'), name = 'DiemDanh_' + (month.m || todayISO()) + '.csv';
  if (APP && APP.saveFile) return APP.saveFile(name, 'text/csv', csv);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
}

// ----- học sinh -----
function renderStudentAdmin() {
  const q = fold($('sSearch').value), list = students.filter(s => !q || fold(s.name).includes(q)).sort(byGrade);
  $('sCount').textContent = '· ' + students.length + ' em';
  $('sList').innerHTML = list.map(s => `<div class="stu-row" data-name="${esc(s.name)}" data-manual="${s.source === 'manual' ? 1 : 0}">
      <div class="nm"><b>${esc(s.name)}</b><span class="muted">${s.source === 'manual' ? '✍️ Thêm tay' : '🔗 Web Trả Bài'}</span>
        <input data-sf="reminder" value="${esc(s.reminder || trabai.reminders[norm(s.name)] || '')}" placeholder="Lưu ý cho trợ giảng…" style="margin-top:6px"></div>
      <div><input data-sf="grade" list="gradeList" value="${esc(s.grade)}"><button class="btn-sm btn-ghost" data-sact="hide" style="width:100%;margin-top:6px" title="Ẩn khỏi danh sách điểm danh">🙈 Ẩn</button></div>
    </div>`).join('') || '<div class="empty">Không có học sinh.</div>';
  $('sHidden').innerHTML = hiddenStudents.length ? `<details class="tl" style="margin-top:12px"><summary>Học sinh đã ẩn (${hiddenStudents.length})</summary>${hiddenStudents.map(s => `<div class="tl-row inline" style="justify-content:space-between"><span>${esc(s.name)} <span class="muted">${esc(s.grade)}</span></span><button class="btn-sm" data-unhide="${esc(s.name)}">Hiện lại</button></div>`).join('')}</details>` : '';
}
const sTimers = {};
$('sList').addEventListener('input', ev => {
  const row = ev.target.closest('.stu-row'), f = ev.target.dataset.sf; if (!row || !f) return;
  const name = row.dataset.name, s = stuOf(name); if (s) s[f] = ev.target.value;
  clearTimeout(sTimers[name]);
  sTimers[name] = setTimeout(async () => {
    try { await api('/api/teacher/student', { method: 'POST', body: { name, [f]: ev.target.value, manual: row.dataset.manual === '1' } }); LS.set('dd_students', students); toast('Đã lưu ' + name); }
    catch (e) { toast('Chưa lưu được: ' + e.message); }
  }, 800);
});
$('sList').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-sact=hide]'); if (!b) return;
  const name = b.closest('.stu-row').dataset.name;
  if (!await ask('Ẩn ' + name + '?', 'Em này sẽ không hiện trong danh sách điểm danh nữa (dữ liệu cũ vẫn giữ). Có thể hiện lại bất cứ lúc nào.', 'Ẩn')) return;
  try { await api('/api/teacher/student', { method: 'POST', body: { name, hidden: true } }); await loadStudents(false); renderStudentAdmin(); } catch (e) { toast(e.message); }
});
$('sHidden').addEventListener('click', async ev => {
  const b = ev.target.closest('[data-unhide]'); if (!b) return;
  try { await api('/api/teacher/student', { method: 'POST', body: { name: b.dataset.unhide, hidden: false } }); await loadStudents(false); renderStudentAdmin(); } catch (e) { toast(e.message); }
});
$('sSearch').addEventListener('input', renderStudentAdmin);
async function addManualStudent() {
  const name = $('nsName').value.trim().replace(/\s+/g, ' '), grade = $('nsGrade').value.trim();
  if (!name || !grade) return toast('Nhập họ tên và lớp nhé.');
  if (stuOf(name)) return toast(name + ' đã có trong danh sách.');
  try {
    await api('/api/teacher/student', { method: 'POST', body: { name, grade, reminder: $('nsRemind').value.trim(), manual: true, hidden: false } });
    $('nsName').value = ''; $('nsRemind').value = ''; toast('Đã thêm ' + name);
    await loadStudents(false); renderStudentAdmin();
  } catch (e) { toast(e.message); }
}

// ----- cài đặt -----
let slotDraft = [];
function renderSettings() {
  $('cfgTeacher').value = settings.teacherName || ''; $('cfgSchool').value = settings.school || ''; $('cfgPass').value = '';
  slotDraft = (settings.slots || []).slice(); renderSlots();
  $('appPromo').classList.toggle('hidden', !!APP);
}
function renderSlots() { $('slotChips').innerHTML = slotDraft.map((s, i) => `<span class="slot-chip">${esc(s)}<button data-i="${i}" aria-label="Xóa">×</button></span>`).join('') || '<span class="muted">Chưa có khung giờ.</span>'; }
$('slotChips').addEventListener('click', ev => { const b = ev.target.closest('button[data-i]'); if (b) { slotDraft.splice(+b.dataset.i, 1); renderSlots(); } });
function addSlot() { const v = $('newSlot').value.trim(); if (!v) return; if (!slotDraft.includes(v)) slotDraft.push(v); $('newSlot').value = ''; renderSlots(); }
async function saveSettings() {
  const newPass = $('cfgPass').value.trim();
  try {
    const d = await api('/api/teacher/settings', { method: 'POST', body: { teacherName: $('cfgTeacher').value.trim(), school: $('cfgSchool').value.trim(), slots: slotDraft, newPass } });
    settings = d.settings; LS.set('dd_settings', settings); buildLists();
    if (d.passChanged) { teacherPass = newPass; sessionStorage.setItem('dd_tpass', newPass); }
    toast(d.passChanged ? 'Đã lưu cài đặt và đổi mật khẩu.' : 'Đã lưu cài đặt.'); $('cfgPass').value = '';
  } catch (e) { toast(e.message); }
}
async function importLegacy() {
  if (!await ask('Nhập dữ liệu từ bản Apps Script cũ?', 'Các buổi đã có sẽ được bỏ qua, không bị trùng. Có thể mất khoảng 30 giây.', '📥 Nhập')) return;
  $('btnImport').disabled = true; $('importRes').textContent = 'Đang nhập…';
  try { const d = await api('/api/teacher/import-legacy', { method: 'POST', body: {} }); $('importRes').textContent = `✅ Đã nhập ${d.imported} buổi (bỏ qua ${d.skipped} buổi đã có).`; }
  catch (e) { $('importRes').textContent = '⚠️ ' + e.message; }
  $('btnImport').disabled = false;
}

// ---------------- nút Quay lại của app Android ----------------
window.appBack = () => {
  if ($('dlg').open) { $('dlgNo').click(); return true; }
  if (rec) { stopMic(); return true; }
  if (curTab === 'teacher') { showTab('ta'); return true; }
  return false;
};
window.appOnline = () => { flush(); syncAll(true); };

// ---------------- khởi động ----------------
(function init() {
  if (APP) document.body.classList.add('in-app');
  $('taDate').value = todayISO(); $('tDate').value = todayISO(); $('tMonthSel').value = todayISO().slice(0, 7); $('jMonth').value = todayISO().slice(0, 7);
  $('taName').value = LS.get('dd_ta', ''); $('taSlot').value = LS.get('dd_slot', '');
  $('taName').addEventListener('change', onTaName);
  $('taSlot').addEventListener('change', onSlotChange);
  $('taDate').addEventListener('change', onTaDate);
  $('tDate').addEventListener('change', () => loadDay($('tDate').value, 'teacher'));
  $('tMonthSel').addEventListener('change', loadMonth);
  ['tFilter', 'tCls'].forEach(id => $(id).addEventListener('change', renderMonth));
  $('tStuSearch').addEventListener('input', renderMonth);
  $('jMonth').addEventListener('change', loadJournal);
  ['jCls', 'jState'].forEach(id => $(id).addEventListener('change', () => { jLimit = 60; renderJournal(); }));
  let jt; $('jSearch').addEventListener('input', () => { clearTimeout(jt); jt = setTimeout(() => { jLimit = 60; renderJournal(); }, 150); });
  $('clsSel').addEventListener('change', () => { LS.set('dd_cls', $('clsSel').value); renderTiles(); });
  let st; $('stuSearch').addEventListener('input', () => { clearTimeout(st); st = setTimeout(renderTiles, 120); });
  voiceLabel();
  if (teacherPass) $('tabT').textContent = '🔓 Giáo viên';
  if (!$('taName').value.trim()) toggleShift(true);
  buildLists(); renderShift(); renderTiles();
  loadStudents(false); loadTraBai(false); loadDay($('taDate').value, 'ta'); flush();
})();
