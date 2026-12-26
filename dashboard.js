// ============================================
// لوحة التحكم المالي - مدرسة النور الخاصة
// الرسوم لكل مادة على حدة وبحسب الحصص من تاريخ الدخول (مطابقة لتطبيق المدرسة)
// ============================================

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => new Date().toISOString().slice(0, 10);
const MONTHS = ['سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر', 'جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان', 'جويلية', 'أوت'];
// رقم شهر السنة الدراسية (سبتمبر = 1) من تاريخ
const monthIdx = (dateStr) => ((Number(String(dateStr).slice(5, 7)) - 9 + 12) % 12) + 1;
const debounce = (fn, wait = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), wait); }; };
// لكل مكتبة أكثر من مصدر: إن تعذّر الأول يُجرَّب التالي
const LIBS = {
  chart: ['https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'],
  qrgen: ['https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js', 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'],
  jsqr: ['https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js']
};
const _libs = {};
const loadScript = (src) => new Promise((resolve, reject) => {
  const el = document.createElement('script');
  el.src = src; el.onload = resolve; el.onerror = () => reject(new Error(src));
  document.head.appendChild(el);
});
// تحميل المكتبات الثقيلة عند الحاجة فقط (أداء)
const loadLib = (key) => _libs[key] || (_libs[key] = (async () => {
  for (const src of LIBS[key]) { try { await loadScript(src); return; } catch (e) { /* المصدر التالي */ } }
  delete _libs[key];
  throw new Error('تعذّر تحميل مكتبة ' + key + '. تحقق من الإنترنت.');
})());
const EXPENSE_CATEGORIES = ['كهرباء وماء', 'إنترنت وهاتف', 'صيانة', 'مستلزمات مكتبية', 'مواصلات', 'تأمين', 'تسويق وإعلان', 'نظافة', 'أخرى'];
const SECTIONS = { prep: 'التحضيري', subjects: 'المواد', shared: 'مشترك' };
const ROLE_AR = { admin: 'مدير', accountant: 'محاسب', staff: 'موظف' };
// بطاقات QR (القديمة والجديدة) تفتح التطبيق على #att-CODE: نحفظ الرمز لمعالجته بعد تسجيل الدخول
try { if (location.hash.startsWith('#att-')) sessionStorage.setItem('pendingAtt', location.hash.slice(5)); } catch (e) { /* ignore */ }
// تغيير قيمة بتاريخ سريان: من الشهر 1 تُستبدل القيمة الأساسية، وإلا تُضاف إلى السجل
const histPatch = (base, hist, val, fromMonth) => (Number(fromMonth) <= 1
  ? { base: val, hist: hist || [] } : { base, hist: [...(hist || []), { m: Number(fromMonth), a: val }] });
const fillTpl = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

class DashboardService {
  constructor() {
    this.userRole = null;
    this.students = []; this.payments = []; this.expenses = [];
    this.levels = []; this.subjects = []; this.stuSubjects = [];
    this.payees = []; this.wagePays = [];
    this.settings = { sessions_per_month: 4, due_month: 1, school_year_start: 2026, rent: 0, rent_history: [], calc_basis: 'due',
      school_name: 'مدرسة النور الخاصة', msg_absence: '', msg_dues: '' };
    this.section = 'home';
    this._pay = new Map(); this._subs = new Map(); this._spay = new Map();
    this._cacheAt = 0;
    this.expMonth = 'all';
    this.expSection = 'all';
    this.absences = [];
    this.stuView = 'subject';        // عرض الطلاب: حسب المادة (قوائم منسدلة) أو قائمة واحدة
    this.openGroups = new Set();
    this.limits = { payments: 100, expenses: 100 };
    this._charts = [];
    this.scan = { on: false, stream: null, last: '', lastT: 0 };
    this.filterRowsD = debounce((q) => this.filterRows(q), 200);
  }

  can(action) {
    const r = this.userRole;
    if (action === 'write') return r === 'admin' || r === 'accountant';
    if (action === 'admin') return r === 'admin';
    return !!r;
  }

  invalidate() { this._cacheAt = 0; }

  async init() {
    try {
      const session = await authService.checkSession();
      if (!session) return;
      if (await authService.needsMFA()) { window.location.href = 'verify-2fa.html'; return; }
      this.userRole = authService.getCurrentRole();
      this.userId = session.user.id;
      this.renderUserInfo(session.user);
      if (!this.userRole) {
        document.getElementById('dashboardContent').innerHTML =
          '<div class="alert alert-info">لم يُعيَّن لحسابك دور بعد. تواصل مع المدير.</div>';
        return;
      }
      this.renderSidebar();
      await this.switchSection('home');
      let code = null;
      try { code = sessionStorage.getItem('pendingAtt'); sessionStorage.removeItem('pendingAtt'); } catch (e) { /* ignore */ }
      if (code) this.handleScanHash(code);
    } catch (error) {
      console.error('Dashboard init error:', error);
      this.showError('حدث خطأ في تحميل لوحة التحكم: ' + error.message);
    }
  }

  showError(msg) {
    const c = document.getElementById('dashboardContent');
    if (c) c.innerHTML = `<div class="alert alert-danger">${esc(msg)}</div>`;
  }

  renderUserInfo(user) {
    const n = document.getElementById('userName'), r = document.getElementById('userRole');
    if (n) n.textContent = user.email.split('@')[0];
    if (r) r.textContent = ({ admin: 'المدير', accountant: 'المحاسب', staff: 'موظف' })[this.userRole] || 'مستخدم';
  }

  getMenuItemsByRole() {
    return [
      { section: 'home', label: 'الرئيسية', icon: '🏠' },
      { section: 'students', label: 'الطلاب', icon: '👨‍🎓' },
      { section: 'payments', label: 'الدفعات', icon: '💰' },
      { section: 'debts', label: 'المتأخرات', icon: '📋' },
      { section: 'attendance', label: 'الحضور', icon: '📊' },
      { section: 'qr', label: 'بطاقات QR', icon: '🔳' },
      { section: 'expenses', label: 'المصاريف', icon: '💸' },
      ...(this.can('write') ? [{ section: 'wages', label: 'الأجور', icon: '👩‍🏫' }] : []),
      { section: 'notifications', label: 'واتساب', icon: '📱' },
      { section: 'reports', label: 'التقارير', icon: '📈' },
      { section: 'settings', label: 'الإعدادات', icon: '⚙️' }
    ];
  }

  renderSidebar() {
    const nav = document.getElementById('sidebarNav');
    if (!nav) return;
    nav.innerHTML = this.getMenuItemsByRole().map((i) =>
      `<a href="#${i.section}" class="sidebar-link" data-section="${i.section}"><span class="icon">${i.icon}</span><span>${i.label}</span></a>`).join('');
    nav.querySelectorAll('.sidebar-link').forEach((link) => {
      link.addEventListener('click', (e) => { e.preventDefault(); this.switchSection(link.dataset.section); });
    });
  }

  // ---------- جلب البيانات (مع تخزين مؤقت 60 ثانية وتجاوز حد 1000 صف) ----------
  async fetchAll(table, orderCol, asc = false) {
    let out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from(table).select('*').order(orderCol, { ascending: asc }).range(from, from + 999);
      if (error) throw error;
      out = out.concat(data || []);
      if (!data || data.length < 1000) break;
    }
    return out;
  }

  async loadData(force = false) {
    if (!force && this.students.length && Date.now() - this._cacheAt < 60000) return;
    const [students, payments, levels, subjects, stuSubjects, settings, exp] = await Promise.all([
      this.fetchAll('students', 'created_at'),
      this.fetchAll('payments', 'created_at'),
      supabase.from('fee_levels').select('*').order('sort_order'),
      supabase.from('fee_subjects').select('*').order('sort_order'),
      this.fetchAll('student_subjects', 'created_at', true),
      supabase.from('finance_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('expenses').select('*').order('expense_date', { ascending: false })
    ]);
    if (levels.error) throw levels.error;
    if (subjects.error) throw subjects.error;
    this.students = students; this.payments = payments;
    this.levels = levels.data || []; this.subjects = subjects.data || []; this.stuSubjects = stuSubjects;
    if (settings.data) this.settings = { ...this.settings, ...settings.data };
    this.expenses = exp.error ? [] : (exp.data || []); // المصاريف للمدير والمحاسب فقط

    this.payees = []; this.wagePays = []; this.absences = [];
    if (this.can('write')) {
      const [pe, wp] = await Promise.all([this.fetchAll('payees', 'created_at', true), this.fetchAll('wage_payments', 'created_at', true)]);
      this.payees = pe; this.wagePays = wp;
      this.absences = await this.fetchAll('staff_absences', 'day', true);
    }
    this._spay = new Map();
    this.payments.forEach((p) => { if (p.period_month) { const k = p.student_id + ':' + p.period_month; this._spay.set(k, (this._spay.get(k) || 0) + Number(p.amount)); } });
    this._pay = new Map();
    this.payments.forEach((p) => this._pay.set(p.student_id, (this._pay.get(p.student_id) || 0) + Number(p.amount)));
    this._subs = new Map();
    this.stuSubjects.forEach((r) => {
      if (!this._subs.has(r.student_id)) this._subs.set(r.student_id, []);
      this._subs.get(r.student_id).push(r);
    });
    this._cacheAt = Date.now();
  }

  // ---------- حساب الرسوم (نفس منطق التطبيق القديم) ----------
  fcv(jm, js, m, sn) { const j = jm || 1; return m < j ? 0 : (m === j ? Math.min(js ?? sn, sn) / sn : 1); }
  fzv(xm, xs, m, sn) { return !xm ? 1 : (m > xm ? 0 : (m === xm ? Math.min(xs ?? sn, sn) / sn : 1)); }
  levelOf(st) { return this.levels.find((l) => l.name === st.class_level); }

  fmv(st, m) {
    const lv = this.levelOf(st);
    if (!lv) return 0;
    const sn = this.settings.sessions_per_month;
    const k = Number(lv.price) * (1 - Number(st.discount_percent || 0) / 100);
    const z = this.fzv(st.exit_month, st.exit_sessions, m, sn);
    if (lv.is_fixed) return k * Math.min(this.fcv(st.join_month, st.join_sessions, m, sn), z);
    let total = 0;
    for (const r of (this._subs.get(st.id) || [])) {
      const c = r.has_own_start ? this.fcv(r.join_month, r.join_sessions, m, sn) : this.fcv(st.join_month, st.join_sessions, m, sn);
      total += k * Math.min(c, z);
    }
    return total;
  }
  dueTo(st, upto) {
    const up = upto ?? this.settings.due_month;
    let total = 0;
    for (let m = 1; m <= up; m++) total += this.fmv(st, m);
    return total;
  }
  sfv(st, m, subject) {
    const lv = this.levelOf(st);
    if (!lv || lv.is_fixed) return 0;
    const sn = this.settings.sessions_per_month;
    const k = Number(lv.price) * (1 - Number(st.discount_percent || 0) / 100);
    const r = (this._subs.get(st.id) || []).find((x) => x.subject === subject);
    const c = r && r.has_own_start ? this.fcv(r.join_month, r.join_sessions, m, sn) : this.fcv(st.join_month, st.join_sessions, m, sn);
    return k * Math.min(c, this.fzv(st.exit_month, st.exit_sessions, m, sn));
  }

  // ---------- الأجور ----------
  valAt(base, hist, m) {
    let v = +base || 0, k = 0;
    for (const e of hist || []) if (e.m <= m && e.m >= k) { v = +e.a || 0; k = e.m; }
    return v;
  }
  rentAt(m) { return this.valAt(this.settings.rent, this.settings.rent_history, m); }
  salRate(p, m) { return this.valAt(p.base_amount, p.amount_history, m); }
  // فترة راتب الشهر m: تبدأ يوم البدء من ذلك الشهر وتنتهي قبل اليوم نفسه من الشهر الموالي
  periodDate(m, day) {
    const sy = this.settings.school_year_start;
    const cm = ((m + 7) % 12) + 1, y = cm >= 9 ? sy : sy + 1;   // m = 13 يعني سبتمبر من السنة الموالية
    const base = m > 12 ? { y: sy + 1, cm: 9 } : { y, cm };
    const last = new Date(base.y, base.cm, 0).getDate();
    return `${base.y}-${String(base.cm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
  }
  payDay(p) { return p.start_date ? Number(p.start_date.slice(8, 10)) : 1; }
  period(p, m) {
    const day = this.payDay(p);
    const from = this.periodDate(m, day), pay = this.periodDate(m + 1, day);
    const t = new Date(pay + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1);
    return { from, to: t.toISOString().slice(0, 10), pay, active: !p.start_date || from >= p.start_date };
  }
  absencesIn(p, m) {
    const { from, to } = this.period(p, m);
    return this.absences.filter((a) => a.payee_id === p.id && a.day >= from && a.day <= to);
  }
  deduction(p, m) {
    if (!this.period(p, m).active) return 0;
    const rate = this.salRate(p, m);
    return Math.min(rate, rate / (this.settings.salary_day_divisor || 30) * this.absencesIn(p, m).length);
  }
  // صافي راتب فترة الشهر m
  salAt(p, m) { return this.period(p, m).active ? this.salRate(p, m) - this.deduction(p, m) : 0; }
  startFields(p) {
    return this.field('start_date', 'تاريخ البدء في العمل', 'date', `value="${esc(p?.start_date || '')}"`) +
      '<p class="text-muted">يُدفع الراتب كاملاً بعد كل شهر من تاريخ البدء (من بدأ يوم 16 يقبض يوم 16)، مع خصم أيام الغياب. اتركه فارغاً لمن يعمل منذ بداية السنة (يُدفع أول كل شهر).</p>';
  }
  pcAt(t, m, subj) {
    const base = t.pct != null && t.pct !== '' ? t.pct : (subj ? Number(subj.teacher_pct) || 0 : 0);
    return this.valAt(base, t.pct_history, m);
  }
  teachers() { return this.payees.filter((p) => p.kind === 'teacher'); }
  staffList() { return this.payees.filter((p) => p.kind === 'staff'); }
  tp(t, m) {
    const subj = this.subjects.find((x) => x.name === t.subject);
    if (!subj) return 0;
    const due = this.settings.due_month;
    let a = 0;
    for (const s of this.students) {
      if (t.level && s.class_level !== t.level) continue;
      const subs = this._subs.get(s.id) || [];
      if (!subs.some((r) => r.subject === t.subject)) continue;
      const w = this.sfv(s, m, t.subject);
      if (this.settings.calc_basis === 'due') a += m <= due ? w : 0;
      else {
        const T = this.fmv(s, m), pay = this._spay.get(s.id + ':' + m) || 0;
        a += T ? pay * w / T : pay / subs.length;
      }
    }
    return a * this.pcAt(t, m, subj) / 100;
  }
  today() { return todayStr(); }
  today() { return todayStr(); }
  isPayable(p, m) { return this.today() >= this.period(p, m).pay; }
  pdue(p, m) {
    if (p.kind === 'teacher') return this.tp(p, m);
    return m <= this.settings.due_month && this.isPayable(p, m) ? this.salAt(p, m) : 0;
  }
  ppaid(p, m) { return this.wagePays.filter((w) => w.payee_id === p.id && (!m || w.period_month === m)).reduce((a, w) => a + Number(w.amount), 0); }
  prest(p) { let r = 0; for (let m = 1; m <= 12; m++) r += Math.max(0, this.pdue(p, m) - this.ppaid(p, m)); return r; }
  fixedCost(m) { return m <= this.settings.due_month ? this.rentAt(m) + this.staffList().reduce((a, b) => a + this.salAt(b, m), 0) : 0; }
  teacherCost(m) { return this.teachers().reduce((a, t) => a + this.tp(t, m), 0); }
  otherCost(m) { return this.expenses.filter((e) => (e.period_month ?? monthIdx(e.expense_date)) === m).reduce((a, e) => a + Number(e.amount), 0); }

  paidBy(id) { return this._pay.get(id) || 0; }
  balanceOf(st) { return this.dueTo(st) - this.paidBy(st.id); }
  fullName(s) { return s.first_name + (s.last_name ? ' ' + s.last_name : ''); }
  studentName(id) { const s = this.students.find((x) => x.id === id); return s ? this.fullName(s) : '—'; }
  isExited(s) { return !!s.exit_month && s.exit_month <= this.settings.due_month; }
  debtors() { return this.students.map((s) => ({ s, b: this.balanceOf(s) })).filter((x) => x.b > 0.005).sort((a, b) => b.b - a.b); }

  // ---------- فصل التحضيري عن المواد ----------
  isPrep(st) { const l = this.levelOf(st); return !!(l && l.is_fixed); }
  secOf(x) { return SECTIONS[x.section] ? x.section : 'shared'; }
  sectionStats() {
    const mk = () => ({ students: 0, due: 0, paid: 0, arrears: 0, wages: 0, expenses: 0 });
    const out = { prep: mk(), subjects: mk(), shared: mk() };
    for (const s of this.students) {
      const o = out[this.isPrep(s) ? 'prep' : 'subjects'];
      const due = this.dueTo(s), paid = this.paidBy(s.id);
      if (s.is_active && !this.isExited(s)) o.students++;
      o.due += due; o.paid += paid; o.arrears += Math.max(0, due - paid);
    }
    if (this.can('write')) {
      const last = Math.max(this.settings.due_month, ...this.payments.map((p) => p.period_month || 0), ...this.expenses.map((e) => e.period_month || 0));
      for (let m = 1; m <= this.settings.due_month; m++) {
        out.shared.wages += this.rentAt(m);
        for (const p of this.staffList()) out[this.secOf(p)].wages += this.salAt(p, m);
      }
      for (const t of this.teachers()) for (let m = 1; m <= last; m++) out[this.secOf(t)].wages += this.tp(t, m);
    }
    for (const e of this.expenses) out[this.secOf(e)].expenses += Number(e.amount);
    return out;
  }
  splitTable() {
    const x = this.sectionStats(), wr = this.can('write'), keys = ['prep', 'subjects', 'shared'];
    const sum = (k) => keys.reduce((a, s) => a + x[s][k], 0);
    const net = (o) => o.paid - o.wages - o.expenses;
    const row = (label, f, total) => `<tr><th>${label}</th>${keys.map((k) => `<td>${f(x[k], k)}</td>`).join('')}<td><b>${total}</b></td></tr>`;
    const dash = (k, v) => (k === 'shared' ? '—' : fmt(v));
    return `<div class="card"><h3>⚖️ التحضيري مقابل المواد (دج)</h3><div class="table-wrap"><table>
      <thead><tr><th></th><th>التحضيري</th><th>المواد</th><th>مشترك</th><th>المجموع</th></tr></thead><tbody>
      ${row('التلاميذ', (o, k) => (k === 'shared' ? '—' : o.students), sum('students'))}
      ${row('المستحق', (o, k) => dash(k, o.due), fmt(sum('due')))}
      ${row('المحصّل', (o, k) => dash(k, o.paid), fmt(sum('paid')))}
      ${row('المتأخرات', (o, k) => dash(k, o.arrears), fmt(sum('arrears')))}
      ${wr ? row('أجور وإيجار', (o) => fmt(o.wages), fmt(sum('wages'))) : ''}
      ${wr ? row('مصاريف أخرى', (o) => fmt(o.expenses), fmt(sum('expenses'))) : ''}
      ${wr ? row('الصافي', (o) => `<span class="${net(o) < 0 ? 'neg' : ''}">${fmt(net(o))}</span>`, fmt(sum('paid') - sum('wages') - sum('expenses'))) : ''}
      </tbody></table></div>
      <p class="text-muted">«مشترك»: الإيجار وما لم يُنسب لأحد القسمين. حدّد قسم كل موظف من «الأجور»، وقسم كل مصروف من «المصاريف».</p></div>`;
  }
  sectionSelect(sel) {
    return `<div class="form-group"><label>القسم</label><select class="form-control" name="section">${Object.entries(SECTIONS).map(([k, t]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  }

  // ---------- رسائل الأولياء ----------
  waLink(phone, text) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '213' + d.slice(1);
    return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
  }
  duesMsg(s, b) {
    return fillTpl(this.settings.msg_dues, { parent: s.guardian_name || 'ولي الأمر', name: this.fullName(s), amount: fmt(b),
      month: MONTHS[this.settings.due_month - 1], school: this.settings.school_name });
  }
  absenceMsg(s, date, subject) {
    return fillTpl(this.settings.msg_absence, { parent: s.guardian_name || 'ولي الأمر', name: this.fullName(s),
      subject: subject || 'الحصة', date, school: this.settings.school_name });
  }
  waBtn(s, text) {
    return s.guardian_phone
      ? `<a class="btn-sm" target="_blank" rel="noopener" href="${esc(this.waLink(s.guardian_phone, text))}">📤 واتساب</a>`
      : `<button class="btn-sm" onclick="dashboardService.editStudent('${s.id}')">➕ أضف رقم الولي</button>`;
  }

  // ---------- التنقل ----------
  async switchSection(section) {
    this.stopScan();
    this._charts.forEach((c) => { try { c.destroy(); } catch (e) { /* ignore */ } });
    this._charts = [];
    this.section = section;
    document.querySelectorAll('.sidebar-link').forEach((l) => l.classList.toggle('active', l.dataset.section === section));
    const titles = { home: 'الرئيسية', students: 'إدارة الطلاب', payments: 'إدارة الدفعات', debts: 'الديون والمتأخرات',
      attendance: 'الحضور والغياب', qr: 'بطاقات QR', expenses: 'إدارة المصاريف', wages: 'أجور الأساتذة والموظفين',
      notifications: 'رسائل الأولياء', reports: 'التقارير المالية', settings: 'الإعدادات' };
    document.getElementById('pageTitle').textContent = titles[section] || 'لوحة التحكم';
    const area = document.getElementById('dashboardContent');
    area.innerHTML = '<div class="alert alert-info">جارٍ التحميل…</div>';
    try {
      await this.loadData();
      area.innerHTML = this['render_' + section]();
      await this.after(section);
    } catch (error) {
      this.showError('تعذّر تحميل البيانات: ' + error.message);
    }
  }

  async after(section) {
    if (section === 'attendance') await this.loadAttendance();
    if (section === 'qr') await this.drawQrCards();
    if (section === 'reports') await this.drawReports();
  }

  // ---------- الأقسام ----------
  render_home() {
    const due = this.settings.due_month;
    const collected = this.payments.filter((p) => (p.period_month ?? monthIdx(p.payment_date)) === due).reduce((a, p) => a + Number(p.amount), 0);
    const totalDue = this.students.reduce((a, s) => a + this.dueTo(s), 0);
    const totalPaid = this.payments.reduce((a, p) => a + Number(p.amount), 0);
    const arrears = this.debtors();
    const cards = [
      ['👨‍🎓', 'الطلاب الحاليون', this.students.filter((s) => !this.isExited(s) && s.is_active).length, 'blue'],
      ['💰', `المحصّل لشهر ${MONTHS[due - 1]}`, fmt(collected) + ' دج', 'green'],
      ['⏳', 'المتأخرات الإجمالية', fmt(arrears.reduce((a, x) => a + x.b, 0)) + ' دج', 'orange'],
      ['📋', 'عدد المتأخرين', arrears.length, 'red']
    ];
    if (this.can('write')) cards.push(['👩‍🏫', 'أجور غير مدفوعة', fmt(this.payees.reduce((a, p) => a + this.prest(p), 0)) + ' دج', 'orange']);
    return `<div class="stats-grid">${cards.map(([i, l, v, c]) =>
      `<div class="stat-card stat-${c}"><div class="stat-icon">${i}</div><div class="stat-content"><div class="stat-value">${v}</div><div class="stat-label">${l}</div></div></div>`).join('')}</div>
    ${this.splitTable()}
    <div class="card"><h3>📊 الوضع المالي حتى ${MONTHS[due - 1]}</h3>
      <p>المستحق: <b>${fmt(totalDue)}</b> دج &nbsp;·&nbsp; المدفوع: <b>${fmt(totalPaid)}</b> دج</p>
      <p class="text-muted">يُحسب لكل مادة على حدة، وبحسب الحصص من تاريخ دخول الطالب (${this.settings.sessions_per_month} حصص في الشهر).</p></div>`;
  }

  stuActions(s) {
    if (!this.can('write')) return '';
    return `<button class="btn-sm" title="تعديل" onclick="dashboardService.editStudent('${s.id}')">✏️</button>
      <button class="btn-sm" title="توقف" onclick="dashboardService.exitStudent('${s.id}')">🚪</button>
      <button class="btn-sm" onclick="dashboardService.toggleActive('${s.id}',${!s.is_active})">${s.is_active ? 'أرشفة' : 'تفعيل'}</button>`;
  }
  stuName(s) {
    return `${esc(this.fullName(s))}${s.exit_month ? ` <span class="text-muted">(${this.isExited(s) ? 'متوقف' : 'سيتوقف'} ${esc(s.exit_date || MONTHS[s.exit_month - 1])})</span>` : ''}`;
  }
  stuMuted(s) { return this.isExited(s) || !s.is_active ? 'muted' : ''; }

  // مجموعة لكل مادة، ثم «شامل»، ثم من لا مادة له
  studentGroups() {
    const fixed = (s) => { const l = this.levelOf(s); return !!(l && l.is_fixed); };
    const groups = this.subjects.map((x) => ({ key: x.name, title: x.name,
      list: this.students.filter((s) => !fixed(s) && (this._subs.get(s.id) || []).some((r) => r.subject === x.name)) }));
    groups.push({ key: '__fixed', title: 'التحضيري (شامل)', list: this.students.filter(fixed) });
    groups.push({ key: '__none', title: 'بدون مادة', list: this.students.filter((s) => !fixed(s) && !(this._subs.get(s.id) || []).length) });
    const order = new Map(this.levels.map((l, i) => [l.name, i]));
    groups.forEach((g) => g.list.sort((a, b) => ((order.get(a.class_level) ?? 99) - (order.get(b.class_level) ?? 99)) || this.fullName(a).localeCompare(this.fullName(b), 'ar')));
    return groups.filter((g) => g.list.length);
  }

  // قائمة منسدلة عامة (تحفظ ما فتحته)
  grp(key, title, badges, body) {
    return `<details class="grp" data-key="${esc(key)}" ${this.openGroups.has(key) ? 'open' : ''} ontoggle="dashboardService.grpToggle(this)">
      <summary><b>${title}</b><span>${badges}</span></summary><div class="grp-body">${body}</div></details>`;
  }

  studentTable(list) {
    let lastLevel = null;
    const rows = list.map((s) => {
      const head = s.class_level !== lastLevel ? `<tr class="lvl"><th colspan="3">${esc(s.class_level)}</th></tr>` : '';
      lastLevel = s.class_level;
      const bal = this.balanceOf(s);
      return `${head}<tr class="stu ${this.stuMuted(s)}" data-name="${esc(this.fullName(s))}"><td>${this.stuName(s)}</td>
        <td class="${bal > 0 ? 'neg' : ''}">${fmt(bal)}</td><td class="nowrap">${this.stuActions(s)}</td></tr>`;
    }).join('');
    return `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>المتبقي</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  studentBadges(list) {
    const current = list.filter((s) => s.is_active && !this.isExited(s)).length;
    const late = list.filter((s) => this.balanceOf(s) > 0.005).length;
    return `<span class="badge">${current} تلميذ</span> ${late ? `<span class="badge late">${late} متأخر</span>` : ''}`;
  }

  groupedStudentsHtml() {
    const groups = this.studentGroups();
    if (!groups.length) return '<p class="text-muted">لا يوجد طلاب</p>';
    const prep = groups.find((g) => g.key === '__fixed');
    const rest = groups.filter((g) => g.key !== '__fixed');
    const restStudents = this.students.filter((s) => !this.isPrep(s));
    return (prep ? this.grp('__fixed', '🧸 التحضيري', this.studentBadges(prep.list), this.studentTable(prep.list)) : '') +
      (rest.length ? this.grp('__subjects', '📚 المواد', this.studentBadges(restStudents),
        rest.map((g) => this.grp(g.key, esc(g.title), this.studentBadges(g.list), this.studentTable(g.list))).join('')) : '');
  }

  listStudentsHtml() {
    const rows = this.students.map((s) => {
      const subs = (this._subs.get(s.id) || []).length, lv = this.levelOf(s), bal = this.balanceOf(s);
      return `<tr class="stu ${this.stuMuted(s)}" data-name="${esc(this.fullName(s))}">
        <td>${this.stuName(s)}</td><td>${esc(s.class_level)}</td><td>${lv && lv.is_fixed ? 'شامل' : subs}</td>
        <td>${fmt(this.dueTo(s))}</td><td>${fmt(this.paidBy(s.id))}</td><td class="${bal > 0 ? 'neg' : ''}">${fmt(bal)}</td>
        <td class="nowrap">${this.stuActions(s)}</td></tr>`;
    }).join('');
    return `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>المستوى</th><th>المواد</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-muted">لا يوجد طلاب</td></tr>'}</tbody></table></div>`;
  }

  render_students() {
    const tab = (v, label) => `<button class="btn ${this.stuView === v ? 'btn-primary' : 'btn-secondary'}" onclick="dashboardService.setStuView('${v}')">${label}</button>`;
    return `<div class="card"><div class="section-header"><h3>👨‍🎓 الطلاب (${this.students.length})</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addStudent()">+ إضافة طالب</button>' : ''}</div>
      <div class="actions noprint" style="margin-bottom:.8rem">${tab('subject', '📚 حسب المادة')} ${tab('list', '📋 قائمة واحدة')}</div>
      <input class="form-control" style="margin-bottom:1rem" placeholder="🔎 بحث بالاسم" oninput="dashboardService.filterRowsD(this.value)">
      <div id="stuTable">${this.stuView === 'subject' ? this.groupedStudentsHtml() : this.listStudentsHtml()}</div></div>`;
  }
  setStuView(v) { this.stuView = v; this.switchSection('students'); }
  grpToggle(el) {
    if (this._searching) return; // فتح البحث المؤقت لا يُحفظ
    if (el.open) this.openGroups.add(el.dataset.key); else this.openGroups.delete(el.dataset.key);
  }

  filterRows(q) {
    q = q.trim();
    this._searching = !!q;
    document.querySelectorAll('#dashboardContent tr.stu').forEach((tr) => { tr.style.display = !q || (tr.dataset.name || '').includes(q) ? '' : 'none'; });
    document.querySelectorAll('#dashboardContent tr.lvl').forEach((h) => {
      let n = h.nextElementSibling, any = false;
      while (n && !n.classList.contains('lvl')) { if (n.style.display !== 'none') any = true; n = n.nextElementSibling; }
      h.style.display = any ? '' : 'none';
    });
    document.querySelectorAll('#dashboardContent details.grp').forEach((d) => {
      const any = [...d.querySelectorAll('tr.stu')].some((tr) => tr.style.display !== 'none');
      d.style.display = !q || any ? '' : 'none';
      d.open = q ? any : this.openGroups.has(d.dataset.key);
    });
    // حدث toggle غير متزامن: نرفع الحماية بعد مروره
    if (!q) setTimeout(() => { this._searching = false; }, 0);
  }

  paymentsTree() {
    const byId = new Map(this.students.map((s) => [s.id, s]));
    const part = (sec, title) => {
      const list = this.payments.filter((p) => { const s = byId.get(p.student_id); return s && this.isPrep(s) === (sec === 'prep'); });
      const months = [...new Set(list.map((p) => p.period_month || monthIdx(p.payment_date)))].sort((a, b) => b - a);
      const sum = (l) => l.reduce((a, p) => a + Number(p.amount), 0);
      const body = months.map((m) => {
        const ml = list.filter((p) => (p.period_month || monthIdx(p.payment_date)) === m)
          .sort((a, b) => String(b.payment_date).localeCompare(String(a.payment_date)) || this.studentName(a.student_id).localeCompare(this.studentName(b.student_id), 'ar'));
        const rows = ml.map((p) => `<tr class="stu" data-name="${esc(this.studentName(p.student_id))}"><td>${esc(this.studentName(p.student_id))}</td><td>${fmt(p.amount)}</td>
          <td class="nowrap">${p.legacy_key ? '<span class="text-muted" title="مستورد من التطبيق القديم بلا تاريخ">غير مسجّل</span>' : esc(p.payment_date)}</td>
          <td>${({ cash: 'نقداً', check: 'صك', transfer: 'تحويل' })[p.payment_method] || ''}${p.receipt_number ? ' · ' + esc(p.receipt_number) : ''}</td>
          <td>${this.can('admin') ? `<button class="btn-sm" onclick="dashboardService.deletePayment('${p.id}')" title="حذف">🗑️</button>` : ''}</td></tr>`).join('');
        return this.grp(`pay:${sec}:${m}`, MONTHS[m - 1], `<span class="badge">${fmt(sum(ml))} دج</span> <span class="badge">${ml.length} دفعة</span>`,
          `<div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المبلغ</th><th>تاريخ الدفع</th><th>الطريقة / الوصل</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`);
      }).join('') || '<p class="text-muted" style="padding:.6rem">لا توجد دفعات</p>';
      return this.grp(`pay:${sec}`, title, `<span class="badge">${fmt(sum(list))} دج</span>`, body);
    };
    return part('prep', '🧸 دفعات التحضيري') + part('subjects', '📚 دفعات المواد');
  }

  render_payments() {
    return `<div class="card"><div class="section-header"><h3>💰 الدفعات (${this.payments.length})</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addPayment()">+ تسجيل دفعة</button>' : ''}</div>
      <input class="form-control" style="margin-bottom:1rem" placeholder="🔎 بحث باسم الطالب" oninput="dashboardService.filterRowsD(this.value)">
      <div id="payTree">${this.paymentsTree()}</div></div>`;
  }
  more(key) { this.limits[key] += 100; this.switchSection(this.section); }

  render_debts() {
    const all = this.debtors();
    const part = (title, list) => {
      const total = list.reduce((a, x) => a + x.b, 0);
      const rows = list.map(({ s, b }) => `<tr><td>${esc(this.fullName(s))}</td><td>${esc(s.class_level)}</td><td class="neg">${fmt(b)}</td>
        <td class="nowrap">${this.can('write') ? `<button class="btn-sm" onclick="dashboardService.addPayment('${s.id}')">💰 تسديد</button> ${this.waBtn(s, this.duesMsg(s, b))}` : ''}</td></tr>`).join('');
      return this.grp('debt:' + title, title, `<span class="badge late">${fmt(total)} دج</span> <span class="badge">${list.length} طالب</span>`, `<div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المستوى</th><th>المتبقي (دج)</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" class="text-muted">لا توجد متأخرات 🎉</td></tr>'}</tbody></table></div>`);
    };
    return `<div class="card">${part('🧸 متأخرات التحضيري', all.filter(({ s }) => this.isPrep(s)))}${part('📚 متأخرات المواد', all.filter(({ s }) => !this.isPrep(s)))}</div>`;
  }

  // ---------- الحضور حسب المادة ----------
  attendees(subject) {
    const act = this.students.filter((s) => s.is_active && !this.isExited(s));
    if (subject === '') return act.filter((s) => { const l = this.levelOf(s); return l && l.is_fixed; });
    return act.filter((s) => (this._subs.get(s.id) || []).some((r) => r.subject === subject));
  }

  render_attendance() {
    return `<div class="card"><h3>📊 تسجيل الحضور حسب المادة</h3>
      <div class="form-group"><label for="attDate">التاريخ</label><input type="date" id="attDate" class="form-control" value="${todayStr()}" onchange="dashboardService.loadAttendance()"></div>
      <div class="form-group"><label for="attSub">المادة</label><select id="attSub" class="form-control" onchange="dashboardService.loadAttendance()">
        <option value="">حضور عام / التحضيري</option>${this.subjects.map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('')}</select></div>
      <div class="row"><button class="btn btn-primary" id="scanBtn" onclick="dashboardService.toggleScan()">📷 مسح رمز QR</button>
        <a class="btn btn-secondary" href="#qr" onclick="dashboardService.switchSection('qr');return false">بطاقات QR</a></div>
      <div id="scanBox" style="display:none"><video id="scanVid" playsinline muted style="width:100%;border-radius:10px;margin-top:.6rem"></video>
        <div class="text-muted" id="scanMsg">وجّه الكاميرا نحو رمز التلميذ</div></div>
      <div class="table-wrap" style="margin-top:1rem"><table><thead><tr><th>الطالب</th><th>الحالة</th><th>رسالة غياب</th></tr></thead><tbody id="attBody"></tbody></table></div>
      <button class="btn btn-primary btn-block mt-4" onclick="dashboardService.saveAttendance()">حفظ الحضور</button>
      <div id="attMsg" class="mt-4"></div></div>`;
  }

  attCtx() { return { date: document.getElementById('attDate').value, subject: document.getElementById('attSub').value }; }

  attRow(s, status, source, date, subject) {
    const wa = s.guardian_phone
      ? `<a class="btn-sm wa" target="_blank" rel="noopener" href="${esc(this.waLink(s.guardian_phone, this.absenceMsg(s, date, subject)))}" style="${status === 'absent' ? '' : 'display:none'}">📤 غياب</a>`
      : `<button class="btn-sm wa" style="${status === 'absent' ? '' : 'display:none'}" onclick="dashboardService.editStudent('${s.id}')">➕ رقم الولي</button>`;
    return `<tr data-id="${s.id}"><td>${esc(this.fullName(s))}</td>
      <td><select class="form-control att-sel" data-id="${s.id}" data-src="${esc(source || 'manual')}" onchange="dashboardService.attChange(this)">
        ${[['', '— لم يُسجَّل'], ['present', 'حاضر'], ['absent', 'غائب'], ['late', 'متأخر']].map(([v, t]) => `<option value="${v}" ${status === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select></td><td>${wa}</td></tr>`;
  }
  attChange(sel) {
    const wa = sel.closest('tr').querySelector('.wa');
    if (wa) wa.style.display = sel.value === 'absent' ? '' : 'none';
  }

  async loadAttendance() {
    const body = document.getElementById('attBody');
    if (!body) return;
    const { date, subject } = this.attCtx();
    const { data, error } = await supabase.from('student_attendance').select('student_id,status,source').eq('attendance_date', date).eq('subject', subject);
    if (error) { body.innerHTML = `<tr><td colspan="3" class="neg">${esc(error.message)}</td></tr>`; return; }
    const map = Object.fromEntries((data || []).map((r) => [r.student_id, r]));
    const list = this.attendees(subject);
    body.innerHTML = list.map((s) => this.attRow(s, map[s.id]?.status || '', map[s.id]?.source, date, subject)).join('')
      || '<tr><td colspan="3" class="text-muted">لا يوجد طلاب مسجّلون في هذه المادة</td></tr>';
  }

  async saveAttendance() {
    const { date, subject } = this.attCtx();
    const sels = [...document.querySelectorAll('.att-sel')];
    const up = sels.filter((x) => x.value).map((x) => ({ student_id: x.dataset.id, attendance_date: date, subject, status: x.value, source: x.dataset.src || 'manual', recorded_by: this.userId }));
    const del = sels.filter((x) => !x.value).map((x) => x.dataset.id);
    const msg = document.getElementById('attMsg');
    try {
      if (up.length) { const { error } = await supabase.from('student_attendance').upsert(up, { onConflict: 'student_id,attendance_date,subject' }); if (error) throw error; }
      if (del.length) { const { error } = await supabase.from('student_attendance').delete().eq('attendance_date', date).eq('subject', subject).in('student_id', del); if (error) throw error; }
      msg.innerHTML = '<div class="alert alert-success">تم حفظ الحضور ✓</div>';
    } catch (e) { msg.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
  }

  // ---------- مسح QR ----------
  findByCode(code) { code = String(code || '').trim(); return this.students.find((s) => s.legacy_id === code || s.id === code); }

  async markPresent(s, date, subject, source = 'qr') {
    const { error } = await supabase.from('student_attendance').upsert([{ student_id: s.id, attendance_date: date, subject, status: 'present', source, recorded_by: this.userId }],
      { onConflict: 'student_id,attendance_date,subject' });
    if (error) throw error;
  }

  async onScan(payload) {
    const code = payload.split('#att-')[1] || payload; // يقبل بطاقات التطبيق القديم والجديدة
    const now = Date.now();
    if (code === this.scan.last && now - this.scan.lastT < 3000) return;
    this.scan.last = code; this.scan.lastT = now;
    const msg = document.getElementById('scanMsg');
    const s = this.findByCode(code);
    if (!s) { if (msg) msg.textContent = '❌ رمز غير معروف'; return; }
    const { date, subject } = this.attCtx();
    try {
      await this.markPresent(s, date, subject);
      let row = document.querySelector(`#attBody tr[data-id="${s.id}"]`);
      if (!row) { document.getElementById('attBody').insertAdjacentHTML('beforeend', this.attRow(s, 'present', 'qr', date, subject)); row = document.querySelector(`#attBody tr[data-id="${s.id}"]`); }
      const sel = row.querySelector('.att-sel'); sel.value = 'present'; sel.dataset.src = 'qr'; this.attChange(sel);
      const enrolled = this.attendees(subject).some((x) => x.id === s.id);
      if (msg) msg.textContent = `✔ ${this.fullName(s)}${enrolled ? '' : ' (غير مسجّل في هذه المادة)'}`;
      if (navigator.vibrate) navigator.vibrate(60);
    } catch (e) { if (msg) msg.textContent = '❌ ' + e.message; }
  }

  async toggleScan() { if (this.scan.on) { this.stopScan(); return; } await this.startScan(); }

  async startScan() {
    const msg = document.getElementById('scanMsg');
    try {
      // قارئ QR المدمج في المتصفح (إن وُجد) لا يحتاج أي مكتبة
      let detector = null;
      if (window.BarcodeDetector) {
        try {
          if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (e) { detector = null; }
      }
      if (!detector) await loadLib('jsqr');
      this.scan.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      this.scan.on = true;
      document.getElementById('scanBox').style.display = 'block';
      document.getElementById('scanBtn').textContent = '⏹ إيقاف الكاميرا';
      const v = document.getElementById('scanVid');
      v.srcObject = this.scan.stream; await v.play();
      const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
      let last = 0;
      const tick = (t) => {
        if (!this.scan.on) return;
        if (v.readyState >= 2 && t - last > 200) {
          last = t;
          if (detector) {
            detector.detect(v).then((codes) => { if (this.scan.on && codes[0]) this.onScan(codes[0].rawValue); }).catch(() => {});
          } else {
            c.width = v.videoWidth; c.height = v.videoHeight; x.drawImage(v, 0, 0);
            const im = x.getImageData(0, 0, c.width, c.height), r = window.jsQR && window.jsQR(im.data, c.width, c.height);
            if (r && r.data) this.onScan(r.data);
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch (e) {
      this.stopScan();
      alert('تعذّر تشغيل الكاميرا: ' + e.message + '\nيمكنك مسح البطاقة بكاميرا الهاتف العادية، أو التسجيل يدوياً.');
    }
  }

  stopScan() {
    this.scan.on = false;
    if (this.scan.stream) { this.scan.stream.getTracks().forEach((t) => t.stop()); this.scan.stream = null; }
    const box = document.getElementById('scanBox'), btn = document.getElementById('scanBtn');
    if (box) box.style.display = 'none';
    if (btn) btn.textContent = '📷 مسح رمز QR';
  }

  // عند فتح رابط البطاقة بكاميرا الهاتف العادية: finance.html#att-CODE
  handleScanHash(code) {
    const s = this.findByCode(code);
    history.replaceState(null, '', location.pathname);
    if (!s) { alert('رمز غير معروف'); return; }
    const lv = this.levelOf(s);
    const subs = lv && lv.is_fixed ? [''] : (this._subs.get(s.id) || []).map((r) => r.subject);
    this.modal('تسجيل حضور: ' + this.fullName(s),
      `<div class="form-group"><label>المادة</label><select class="form-control" name="subject">${(subs.length ? subs : ['']).map((x) => `<option value="${esc(x)}">${esc(x || 'حضور عام')}</option>`).join('')}</select></div>` +
      this.field('date', 'التاريخ', 'date', `value="${todayStr()}" required`),
      async (f) => { await this.markPresent(s, f.date, f.subject); });
  }

  // ---------- بطاقات QR ----------
  qrPayload(s) {
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return base + 'index.html#att-' + (s.legacy_id || s.id);
  }
  render_qr() {
    return `<div class="card"><div class="section-header"><h3>🔳 بطاقات QR للحضور</h3>
      <button class="btn btn-primary noprint" onclick="window.print()">🖨️ طباعة</button></div>
      <p class="text-muted noprint">تتوافق مع بطاقات التطبيق القديم أيضاً. لحفظها PDF اختر الطباعة ← حفظ كـ PDF. ${this.can('write') ? '' : ''}</p>
      <input class="form-control noprint" style="margin-bottom:1rem" placeholder="🔎 بحث بالاسم" oninput="dashboardService.filterQr(this.value)">
      <div id="qrGrid" class="qr-grid"><div class="text-muted">جارٍ إنشاء الرموز…</div></div></div>`;
  }
  filterQr(q) { q = q.trim(); document.querySelectorAll('#qrGrid .qc').forEach((c) => { c.style.display = !q || (c.dataset.name || '').includes(q) ? '' : 'none'; }); }
  async drawQrCards() {
    const grid = document.getElementById('qrGrid');
    await loadLib('qrgen');
    const list = this.students.filter((s) => s.is_active && !this.isExited(s));
    grid.innerHTML = list.map((s) => {
      const q = window.qrcode(0, 'M'); q.addData(this.qrPayload(s)); q.make();
      return `<div class="qc" data-name="${esc(this.fullName(s))}"><div class="qr">${q.createSvgTag(4, 2)}</div><b>${esc(this.fullName(s))}</b><small>${esc(s.class_level)}</small></div>`;
    }).join('') || '<div class="text-muted">لا يوجد طلاب</div>';
  }

  // ---------- المصاريف ----------
  expList() {
    return this.expenses.filter((e) => (this.expMonth === 'all' || (e.period_month ?? monthIdx(e.expense_date)) === Number(this.expMonth))
      && (this.expSection === 'all' || this.secOf(e) === this.expSection));
  }
  setExpSectionFilter(v) { this.expSection = v; this.switchSection('expenses'); }
  async setExpSection(id, v) {
    const { error } = await supabase.from('expenses').update({ section: v }).eq('id', id);
    if (error) { alert(error.message); return; }
    this.invalidate(); this.switchSection('expenses');
  }
  setExpMonth(v) { this.expMonth = v; this.switchSection('expenses'); }
  render_expenses() {
    const list = this.expList(), total = list.reduce((a, e) => a + Number(e.amount), 0);
    const by = {};
    list.forEach((e) => { by[e.category] = (by[e.category] || 0) + Number(e.amount); });
    const cats = Object.entries(by).sort((a, b) => b[1] - a[1]);
    const rows = list.slice(0, this.limits.expenses).map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${this.can('write')
      ? `<select class="btn-sm" onchange="dashboardService.setExpSection('${e.id}', this.value)">${Object.entries(SECTIONS).map(([k, t]) => `<option value="${k}" ${this.secOf(e) === k ? 'selected' : ''}>${t}</option>`).join('')}</select>`
      : SECTIONS[this.secOf(e)]}</td><td><span class="badge">${esc(e.category)}</span></td><td>${esc(e.description)}</td><td class="neg">${fmt(e.amount)}</td>
      <td>${this.can('admin') ? `<button class="btn-sm" onclick="dashboardService.deleteExpense('${e.id}')" title="حذف">🗑️</button>` : ''}</td></tr>`).join('');
    return `<div class="stats-grid">
        <div class="stat-card stat-red"><div class="stat-icon">💸</div><div class="stat-content"><div class="stat-value">${fmt(total)} دج</div><div class="stat-label">إجمالي المصاريف ${this.expMonth === 'all' ? '(كل السنة)' : '(' + MONTHS[this.expMonth - 1] + ')'}</div></div></div>
        <div class="stat-card stat-orange"><div class="stat-icon">🧾</div><div class="stat-content"><div class="stat-value">${list.length}</div><div class="stat-label">عدد المعاملات</div></div></div>
        <div class="stat-card"><div class="stat-icon">🗂️</div><div class="stat-content"><div class="stat-value">${cats.length}</div><div class="stat-label">فئات مستعملة</div></div></div></div>
      <div class="actions noprint" style="margin-bottom:.8rem">${[['all', 'الكل'], ...Object.entries(SECTIONS)].map(([k, t]) => `<button class="btn ${this.expSection === k ? 'btn-primary' : 'btn-secondary'}" onclick="dashboardService.setExpSectionFilter('${k}')">${t}</button>`).join('')}</div>
      <div class="card"><div class="section-header"><h3>💸 سجل المصاريف</h3>
        <div class="actions"><select class="form-control" style="width:auto" onchange="dashboardService.setExpMonth(this.value)">
          <option value="all">كل الأشهر</option>${MONTHS.map((t, i) => `<option value="${i + 1}" ${String(this.expMonth) === String(i + 1) ? 'selected' : ''}>${t}</option>`).join('')}</select>
        ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addExpense()">+ إضافة مصروف</button>' : ''}</div></div>
        <p class="text-muted">الإيجار ورواتب الموظفين وأجور الأساتذة تُحسب تلقائياً من قسم «الأجور»، فلا تُسجَّل هنا حتى لا تُحتسب مرتين.</p>
        <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>القسم</th><th>الفئة</th><th>الوصف</th><th>المبلغ</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="text-muted">لا توجد مصاريف</td></tr>'}</tbody></table></div>
        ${list.length > this.limits.expenses ? '<button class="btn btn-secondary btn-block mt-4" onclick="dashboardService.more(\'expenses\')">عرض المزيد</button>' : ''}</div>
      ${cats.length ? `<div class="card"><h3>حسب الفئة</h3><div class="table-wrap"><table><thead><tr><th>الفئة</th><th>المبلغ</th><th>النسبة</th></tr></thead><tbody>${
        cats.map(([c, a]) => `<tr><td>${esc(c)}</td><td>${fmt(a)}</td><td><div class="pbar"><span style="width:${total ? (a / total * 100).toFixed(0) : 0}%"></span></div> ${total ? (a / total * 100).toFixed(1) : 0}%</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  }

  addExpense() {
    const known = [...new Set([...EXPENSE_CATEGORIES, ...this.expenses.map((e) => e.category)])].filter((c) => c !== 'رواتب' && c !== 'إيجار');
    this.modal('إضافة مصروف', this.sectionSelect(this.expSection === 'all' ? 'shared' : this.expSection) + `<div class="form-group"><label>الفئة</label><select class="form-control" name="category" required>${known.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>` +
      this.field('description', 'الوصف') + this.field('amount', 'المبلغ (دج)', 'number', 'required min="1" step="1"') +
      this.field('expense_date', 'التاريخ', 'date', `value="${todayStr()}" required`),
    async (f) => {
      const { error } = await supabase.from('expenses').insert({ section: f.section, category: f.category, description: f.description.trim() || null, amount: Number(f.amount),
        expense_date: f.expense_date, period_month: monthIdx(f.expense_date), recorded_by: this.userId });
      if (error) throw error;
    });
  }
  async deleteExpense(id) {
    if (!confirm('هل أنت متأكد من حذف هذا المصروف؟')) return;
    const { error } = await supabase.from('expenses').delete().eq('id', id);
    if (error) { alert(error.message); return; }
    this.invalidate(); this.switchSection('expenses');
  }

  // ---------- الأجور ----------
  render_wages() {
    const row = (p) => {
      const due = p.kind === 'teacher' ? Array.from({ length: 12 }, (_, i) => this.tp(p, i + 1)).reduce((a, b) => a + b, 0)
        : Array.from({ length: this.settings.due_month }, (_, i) => this.pdue(p, i + 1)).reduce((a, b) => a + b, 0);
      const rest = this.prest(p);
      return `<tr onclick="dashboardService.openPayee('${p.id}')" style="cursor:pointer"><td>${esc(p.name)}<br><span class="text-muted">${
        p.kind === 'teacher' ? esc(p.subject) + (p.level ? ' · ' + esc(p.level) : '') : 'راتب ' + fmt(this.salRate(p, this.settings.due_month)) + ' دج/شهر · ' + SECTIONS[this.secOf(p)] + (p.start_date ? ' · منذ ' + esc(p.start_date) : '')}</span></td>
        <td>${fmt(due)}</td><td>${fmt(this.ppaid(p))}</td><td class="${rest > 0.5 ? 'neg' : ''}">${rest > 0.5 ? fmt(rest) : 'مسدّد'}</td></tr>`;
    };
    const head = '<thead><tr><th>الاسم</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th></tr></thead>';
    const T = this.teachers(), F = this.staffList();
    const addBtns = this.can('admin') ? `<div class="row noprint"><button class="btn btn-primary" onclick="dashboardService.addPayee('teacher')">+ أستاذ</button><button class="btn btn-primary" onclick="dashboardService.addPayee('staff')">+ موظف</button></div>` : '';
    return `${addBtns}<div class="card"><h3>👩‍🏫 الأساتذة (${T.length})</h3><p class="text-muted">النسبة من رسوم المادة ${this.settings.calc_basis === 'due' ? 'المستحقة' : 'المدفوعة'}. اضغط على الاسم لعرض التفاصيل وتسجيل دفعة.</p>
      <div class="table-wrap"><table>${head}<tbody>${T.map(row).join('') || '<tr><td colspan="4" class="text-muted">لا يوجد أساتذة</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>🧑‍💼 الموظفون (${F.length})</h3><p class="text-muted">الراتب يُدفع بعد كل شهر من تاريخ البدء، ويُخصم منه الغياب. اضغط على الاسم لتسجيل الغياب أو الدفع.</p><div class="table-wrap"><table>${head}<tbody>${F.map(row).join('') || '<tr><td colspan="4" class="text-muted">لا يوجد موظفون</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>🏢 الإيجار</h3><p>الإيجار الشهري: <b>${fmt(this.rentAt(this.settings.due_month))}</b> دج &nbsp;·&nbsp; مجموع الثوابت لشهر ${MONTHS[this.settings.due_month - 1]}: <b>${fmt(this.fixedCost(this.settings.due_month))}</b> دج</p></div>`;
  }

  firstUnpaid(p) {
    for (let m = 1; m <= 12; m++) if (this.pdue(p, m) - this.ppaid(p, m) > 0.5) return m;
    return this.settings.due_month;
  }

  async addAbsence(id) {
    const day = document.getElementById('absDay').value;
    if (!day) { alert('اختر يوم الغياب'); return; }
    const { error } = await supabase.from('staff_absences').insert({ payee_id: id, day, recorded_by: this.userId });
    if (error) { alert(error.code === '23505' ? 'هذا اليوم مسجّل من قبل' : error.message); return; }
    await this.reopenPayee(id);
  }
  async removeAbsence(absId, id) {
    const { error } = await supabase.from('staff_absences').delete().eq('id', absId);
    if (error) { alert(error.message); return; }
    await this.reopenPayee(id);
  }
  async reopenPayee(id) { this.invalidate(); await this.switchSection('wages'); this.openPayee(id); }

  short(d) { return `${d.slice(8, 10)}/${d.slice(5, 7)}`; }

  staffSheet(p) {
    const rows = [];
    for (let m = 1; m <= this.settings.due_month; m++) {
      const per = this.period(p, m);
      if (!per.active) continue;
      const net = this.salAt(p, m), paid = this.ppaid(p, m), n = this.absencesIn(p, m).length, ready = this.isPayable(p, m);
      const state = !ready ? `يُدفع يوم ${per.pay}` : (net - paid > 0.5 ? `<span class="neg">متبقٍّ ${fmt(net - paid)}</span>` : 'مسدّد');
      rows.push(`<tr class="${ready ? '' : 'muted'}"><td>${this.short(per.from)} → ${this.short(per.to)}</td><td>${n ? n + ' (−' + fmt(this.deduction(p, m)) + ')' : '0'}</td><td>${fmt(net)}</td><td>${fmt(paid)}</td><td>${state}</td></tr>`);
    }
    const abs = this.absences.filter((a) => a.payee_id === p.id);
    return `<div class="table-wrap"><table><thead><tr><th>الفترة</th><th>الغياب</th><th>الصافي</th><th>المدفوع</th><th>الحالة</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="5" class="text-muted">لم تبدأ أي فترة بعد</td></tr>'}</tbody></table></div>
      <h4 style="margin:.8rem 0 .4rem">أيام الغياب</h4>
      <p>${abs.map((a) => `<span class="badge">${esc(a.day)} <button type="button" class="btn-sm" onclick="dashboardService.removeAbsence('${a.id}','${p.id}')">✕</button></span>`).join(' ') || '<span class="text-muted">لا غياب مسجّل</span>'}</p>
      <div class="row"><input type="date" id="absDay" class="form-control" style="width:auto" value="${this.today()}"><button type="button" class="btn btn-secondary" onclick="dashboardService.addAbsence('${p.id}')">+ تسجيل غياب</button></div>
      <p class="text-muted">كل يوم غياب يُخصم منه الراتب ÷ ${this.settings.salary_day_divisor || 30}.</p>`;
  }

  openPayee(id) {
    const p = this.payees.find((x) => x.id === id);
    if (!p) return;
    const rows = [];
    for (let m = 1; m <= 12; m++) {
      const d = this.pdue(p, m), pd = this.ppaid(p, m);
      if (d > 0 || pd > 0) rows.push(`<tr><td>${MONTHS[m - 1]}</td><td>${fmt(d)}</td><td>${fmt(pd)}</td><td class="${d - pd > 0.5 ? 'neg' : ''}">${fmt(Math.max(0, d - pd))}</td></tr>`);
    }
    const hist = this.wagePays.filter((w) => w.payee_id === id).sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)));
    const sheet = p.kind === 'staff' ? this.staffSheet(p)
      : `<div class="table-wrap"><table><thead><tr><th>الشهر</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="4" class="text-muted">لا مستحقات</td></tr>'}</tbody></table></div>`;
    const first = this.firstUnpaid(p), rest = this.pdue(p, first) - this.ppaid(p, first);
    const body = sheet + `
      <p class="text-muted" style="margin:.6rem 0">الدفعات: ${hist.map((w) => `${esc(w.paid_on)} (${MONTHS[w.period_month - 1]}): ${fmt(w.amount)}`).join(' · ') || 'لا توجد'}</p>
      ${this.can('admin') ? `<button type="button" class="btn-sm" onclick="dashboardService.editPayee('${id}')">✏️ تعديل بيانات ${p.kind === 'teacher' ? 'الأستاذ' : 'الموظف'}</button>` : ''}
      <h4 style="margin:.8rem 0 .4rem">تسجيل دفعة جديدة</h4>` +
      this.monthSelect('period_month', first, p.kind === 'staff' ? 'عن فترة تبدأ في شهر' : 'عن شهر') +
      this.field('amount', 'المبلغ (دج)', 'number', `required min="1" step="1" ${rest > 0.5 ? 'value="' + Math.round(rest) + '"' : ''}`) +
      this.field('paid_on', 'تاريخ الدفع', 'date', `value="${todayStr()}" required`);
    this.modal(p.name, body, async (f) => {
      const { error } = await supabase.from('wage_payments').insert({ payee_id: id, period_month: Number(f.period_month), paid_on: f.paid_on, amount: Number(f.amount), recorded_by: this.userId });
      if (error) throw error;
    });
  }

  // ---------- رسائل الأولياء ----------
  render_notifications() {
    const d = this.debtors();
    const rows = d.map(({ s, b }) => `<tr><td>${esc(this.fullName(s))}</td><td>${fmt(b)}</td>
      <td class="nowrap">${this.waBtn(s, this.duesMsg(s, b))} <button class="btn-sm" onclick="dashboardService.copyMsg('${s.id}')">📋 نسخ</button></td></tr>`).join('');
    const none = d.filter((x) => !x.s.guardian_phone).length;
    return `<div class="card"><h3>📱 رسائل دفع المستحقات للأولياء</h3>
      <p class="text-muted">يفتح الزر واتساب بنص جاهز وأنت تضغط «إرسال». ${none ? `(${none} متأخراً بلا رقم ولي، أضف رقمه من الزر)` : ''}</p>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="text-muted">لا توجد متأخرات</td></tr>'}</tbody></table></div>
      ${this.can('admin') ? '<button class="btn btn-secondary btn-block mt-4" onclick="dashboardService.editMessages()">✏️ تعديل نص الرسائل</button>' : ''}</div>`;
  }
  async copyMsg(id) {
    const s = this.students.find((x) => x.id === id);
    try { await navigator.clipboard.writeText(this.duesMsg(s, this.balanceOf(s))); alert('تم نسخ الرسالة'); } catch (e) { alert(this.duesMsg(s, this.balanceOf(s))); }
  }
  editMessages() {
    this.modal('نص الرسائل', this.field('school_name', 'اسم المدرسة', 'text', 'required') +
      this.area('msg_absence', 'رسالة الغياب', this.settings.msg_absence) + this.area('msg_dues', 'رسالة المستحقات', this.settings.msg_dues) +
      '<p class="text-muted">المتغيرات: {parent} {name} {subject} {date} {amount} {month} {school}</p>',
    async (f) => {
      const { error } = await supabase.from('finance_settings').update({ school_name: f.school_name.trim(), msg_absence: f.msg_absence, msg_dues: f.msg_dues, updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }

  // ---------- التقارير والرسوم البيانية ----------
  reportData() {
    const due = this.settings.due_month;
    const last = Math.max(due, ...this.payments.map((p) => p.period_month || 0), ...this.expenses.map((e) => e.period_month || 0));
    const wages = this.can('write');
    const months = [];
    for (let m = 1; m <= last; m++) {
      const dueM = this.students.reduce((a, s) => a + this.fmv(s, m), 0);
      const inc = this.payments.filter((p) => (p.period_month ?? monthIdx(p.payment_date)) === m).reduce((a, p) => a + Number(p.amount), 0);
      const staffC = wages && m <= due ? this.staffList().reduce((a, b) => a + this.salAt(b, m), 0) : 0;
      const rentC = wages && m <= due ? this.rentAt(m) : 0;
      const teachC = wages ? this.teacherCost(m) : 0;
      const oth = this.otherCost(m);
      months.push({ m, dueM, inc, staffC, rentC, teachC, oth, out: staffC + rentC + teachC + oth });
    }
    return { due, last, wages, months };
  }

  render_reports() {
    const r = this.reportData();
    const tIn = r.months.reduce((a, x) => a + x.inc, 0), tOut = r.months.reduce((a, x) => a + x.out, 0);
    const arrears = this.debtors().reduce((a, x) => a + x.b, 0);
    const rows = r.months.map((x) => `<tr><td>${MONTHS[x.m - 1]}</td><td>${x.m <= r.due ? fmt(x.dueM) : '—'}</td><td>${fmt(x.inc)}</td>${r.wages ? `<td>${fmt(x.staffC + x.rentC + x.teachC)}</td>` : ''}<td>${fmt(x.oth)}</td>
      <td class="${x.inc - x.out < 0 ? 'neg' : ''}">${fmt(x.inc - x.out)}</td></tr>`).join('');
    return `<div class="stats-grid">
      <div class="stat-card stat-green"><div class="stat-icon">💰</div><div class="stat-content"><div class="stat-value">${fmt(tIn)} دج</div><div class="stat-label">إجمالي المحصّل</div></div></div>
      <div class="stat-card stat-red"><div class="stat-icon">💸</div><div class="stat-content"><div class="stat-value">${fmt(tOut)} دج</div><div class="stat-label">إجمالي التكاليف</div></div></div>
      <div class="stat-card ${tIn - tOut >= 0 ? '' : 'stat-orange'}"><div class="stat-icon">📊</div><div class="stat-content"><div class="stat-value">${fmt(tIn - tOut)} دج</div><div class="stat-label">الصافي ${tIn ? '(' + ((tIn - tOut) / tIn * 100).toFixed(1) + '%)' : ''}</div></div></div>
      <div class="stat-card stat-orange"><div class="stat-icon">📋</div><div class="stat-content"><div class="stat-value">${fmt(arrears)} دج</div><div class="stat-label">المتأخرات</div></div></div></div>
      ${this.splitTable()}
      <div class="card"><div class="section-header"><h3>📈 التقرير الشهري</h3><div class="actions noprint">
        <button class="btn btn-secondary" onclick="window.print()">🖨️ طباعة</button>
        <button class="btn btn-secondary" onclick="dashboardService.exportCsv()">⬇️ CSV</button>
        ${this.can('admin') ? `<button class="btn btn-primary" onclick="dashboardService.archiveMonth()">🗂️ أرشفة ${MONTHS[r.due - 1]}</button>` : ''}</div></div>
        <div class="charts-grid"><div class="chart-container"><h4>المحصّل مقابل التكاليف</h4><canvas id="chIncome"></canvas></div>
        <div class="chart-container"><h4>توزيع التكاليف</h4><canvas id="chCosts"></canvas></div></div>
        <div class="table-wrap"><table><thead><tr><th>الشهر</th><th>المستحق</th><th>المحصّل</th>${r.wages ? '<th>أجور وإيجار</th>' : ''}<th>مصاريف أخرى</th><th>الصافي</th></tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><th>المجموع</th><th></th><th>${fmt(tIn)}</th>${r.wages ? '<th></th>' : ''}<th></th><th class="${tIn - tOut < 0 ? 'neg' : ''}">${fmt(tIn - tOut)}</th></tr></tfoot></table></div>
        <p class="text-muted">الأجور المحسوبة: إيجار + رواتب الموظفين + نسب الأساتذة حتى شهر ${MONTHS[r.due - 1]}.</p></div>
      <div id="archList"></div>`;
  }

  async drawReports() {
    const r = this.reportData();
    try {
      await loadLib('chart');
      const cs = getComputedStyle(document.body);
      window.Chart.defaults.color = cs.color;
      window.Chart.defaults.borderColor = document.documentElement.getAttribute('data-theme') === 'dark' ? '#2b3a55' : '#e5e7eb';
      const labels = r.months.map((x) => MONTHS[x.m - 1]);
      this._charts.push(new window.Chart(document.getElementById('chIncome'), { type: 'bar',
        data: { labels, datasets: [{ label: 'المحصّل', data: r.months.map((x) => x.inc), backgroundColor: 'rgba(16,185,129,.75)' },
          { label: 'التكاليف', data: r.months.map((x) => x.out), backgroundColor: 'rgba(239,68,68,.75)' }] },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } } }));
      const sum = (k) => r.months.reduce((a, x) => a + x[k], 0);
      const byCat = {};
      this.expenses.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + Number(e.amount); });
      const parts = [['رواتب الموظفين', sum('staffC')], ['الإيجار', sum('rentC')], ['أجور الأساتذة', sum('teachC')], ...Object.entries(byCat)].filter(([, v]) => v > 0);
      this._charts.push(new window.Chart(document.getElementById('chCosts'), { type: 'doughnut',
        data: { labels: parts.map((x) => x[0]), datasets: [{ data: parts.map((x) => Math.round(x[1])),
          backgroundColor: ['#3b82f6', '#8b5cf6', '#f59e0b', '#ef4444', '#10b981', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'] }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } }));
    } catch (e) {
      document.querySelectorAll('.chart-container').forEach((c) => { c.innerHTML += `<div class="text-muted">${esc(e.message)}</div>`; });
    }
    this.loadArchived();
  }

  async loadArchived() {
    const box = document.getElementById('archList');
    if (!box) return;
    const { data, error } = await supabase.from('archived_reports').select('*').order('created_at', { ascending: false }).limit(12);
    if (error || !data || !data.length) return;
    box.innerHTML = `<div class="card"><h3>🗂️ التقارير المؤرشفة</h3><div class="table-wrap"><table><thead><tr><th>الشهر</th><th>المحصّل</th><th>التكاليف</th><th>الصافي</th><th>الطلاب</th><th>أُرشف في</th></tr></thead><tbody>${
      data.map((a) => `<tr><td>${MONTHS[a.period_month - 1]} ${a.school_year_start}</td><td>${fmt(a.total_income)}</td><td>${fmt(a.total_expenses)}</td><td>${fmt(a.net_profit)}</td><td>${a.students_count}</td><td>${esc(String(a.created_at).slice(0, 10))}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  async archiveMonth() {
    const r = this.reportData(), x = r.months.find((y) => y.m === r.due);
    if (!x) { alert('لا بيانات لهذا الشهر'); return; }
    if (!confirm(`أرشفة تقرير شهر ${MONTHS[r.due - 1]}؟`)) return;
    const deb = this.debtors();
    const { error } = await supabase.from('archived_reports').insert({ period_month: r.due, school_year_start: this.settings.school_year_start,
      total_income: x.inc, total_expenses: x.out, net_profit: x.inc - x.out,
      students_count: this.students.filter((s) => s.is_active && !this.isExited(s)).length,
      details: { due: x.dueM, staff: x.staffC, rent: x.rentC, teachers: x.teachC, other: x.oth, arrears: deb.reduce((a, d) => a + d.b, 0), debtors: deb.length }, created_by: this.userId });
    if (error) { alert(error.message); return; }
    this.switchSection('reports');
  }

  exportCsv() {
    const r = this.reportData();
    const head = ['الشهر', 'المستحق', 'المحصّل', ...(r.wages ? ['رواتب الموظفين', 'الإيجار', 'أجور الأساتذة'] : []), 'مصاريف أخرى', 'الصافي'];
    const lines = [head, ...r.months.map((x) => [MONTHS[x.m - 1], Math.round(x.dueM), Math.round(x.inc), ...(r.wages ? [Math.round(x.staffC), Math.round(x.rentC), Math.round(x.teachC)] : []), Math.round(x.oth), Math.round(x.inc - x.out)])];
    const csv = '\ufeff' + lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'financial-report.csv'; a.click();
  }

  // ---------- الإعدادات ----------
  render_settings() {
    const adm = this.can('admin'), wr = this.can('write');
    const lv = this.levels.map((l, i) => `<tr><td>${esc(l.name)}</td><td>${fmt(l.price)}</td><td>${l.is_fixed ? 'شامل' : 'لكل مادة'}</td><td>${adm ? `<button class="btn-sm" onclick="dashboardService.editLevel(${i})">✏️</button>` : ''}</td></tr>`).join('');
    const sb = this.subjects.map((x, i) => `<tr><td>${esc(x.name)}</td><td>${x.teacher_pct ?? '—'}%</td><td>${adm ? `<button class="btn-sm" onclick="dashboardService.editSubject(${i})">✏️</button>` : ''}</td></tr>`).join('');
    const row = (t, d, btn) => `<div class="setting-item"><div><h4>${t}</h4><p class="text-muted">${d}</p></div>${btn || ''}</div>`;
    const b = (label, fn, cls = 'btn-secondary') => `<button class="btn ${cls}" onclick="dashboardService.${fn}">${label}</button>`;
    return `<div class="card"><h3>⚙️ الإعدادات</h3>
      ${row('الشهر الحالي للحساب', `يُحسب المستحق حتى ${MONTHS[this.settings.due_month - 1]}`, adm ? b('تغيير', 'setDueMonth()') : '')}
      ${row('الإيجار الشهري', `${fmt(this.rentAt(this.settings.due_month))} دج`, adm ? b('تغيير', 'setRent()') : '')}
      ${row('أساس حساب أجر الأستاذ', this.settings.calc_basis === 'due' ? 'من الرسوم المستحقة' : 'من الرسوم المدفوعة', adm ? b('تغيير', 'setBasis()') : '')}
      ${row('خصم يوم الغياب', `الراتب ÷ ${this.settings.salary_day_divisor || 30}`, adm ? b('تغيير', 'setDivisor()') : '')}
      ${row('رسائل الأولياء', 'نص رسالة الغياب ورسالة المستحقات', adm ? b('تعديل', 'editMessages()') : '')}</div>
      <div class="card"><div class="section-header"><h3>🎓 المستويات والأسعار</h3>${adm ? b('+ مستوى', 'addLevel()', 'btn-primary') : ''}</div>
        <div class="table-wrap"><table><thead><tr><th>المستوى</th><th>السعر الشهري</th><th>الحساب</th><th></th></tr></thead><tbody>${lv}</tbody></table></div>
        <p class="text-muted">تغيير السعر يطبَّق على كل الأشهر (لا يوجد سجل أسعار).</p></div>
      <div class="card"><div class="section-header"><h3>📚 المواد</h3>${adm ? b('+ مادة', 'addSubject()', 'btn-primary') : ''}</div>
        <div class="table-wrap"><table><thead><tr><th>المادة</th><th>نسبة الأستاذ الافتراضية</th><th></th></tr></thead><tbody>${sb}</tbody></table></div></div>
      <div class="card"><h3>🛡️ الأمان والبيانات</h3>
      ${adm ? row('المستخدمون والأدوار', 'من يدخل ومن يملك أي صلاحية', b('إدارة', 'manageUsers()')) : ''}
      ${wr ? row('نسخة احتياطية', 'تنزيل كل بياناتك في ملف JSON واحد (احتفظ به في مكان آمن)', b('⬇️ تنزيل', 'exportBackup()')) : ''}
      ${row('التحقق بخطوتين', 'إدارة حماية حسابك', '<a class="btn btn-primary" href="setup-2fa.html">إدارة</a>')}
      ${row('تغيير كلمة السر', 'اختر كلمة سر قوية جديدة', b('تغيير', 'changePassword()'))}
      ${row('سجل الأحداث الأمنية', 'آخر 10 أحداث على حسابك', b('عرض', 'viewSecurityLogs()'))}
      ${adm ? row('لوحة سجل الأمان الكاملة', 'كل أحداث الدخول (للمدير)', '<a class="btn btn-secondary" href="dashboard.html">فتح</a>') : ''}
      ${adm ? row('النسخة القديمة (أرشيف)', 'تطبيق المدرسة السابق، للاطلاع فقط ولا تُدخل فيه بيانات جديدة', '<a class="btn btn-secondary" href="legacy.html">فتح</a>') : ''}
      <div id="settingsOut"></div></div>`;
  }

  // ---------- إدارة الإعدادات (للمدير) ----------
  editLevel(i) {
    const l = this.levels[i];
    this.modal('تعديل مستوى: ' + l.name, this.field('price', 'السعر الشهري (دج)', 'number', `required min="0" step="1" value="${Number(l.price)}"`) +
      `<div class="form-group"><label>طريقة الحساب</label><select class="form-control" name="is_fixed"><option value="0" ${l.is_fixed ? '' : 'selected'}>لكل مادة على حدة</option><option value="1" ${l.is_fixed ? 'selected' : ''}>مبلغ شامل لكل المواد</option></select></div>` +
      '<p class="text-muted">يُطبَّق على كل الأشهر، بما فيها السابقة.</p>',
    async (f) => {
      const { error } = await supabase.from('fee_levels').update({ price: Number(f.price), is_fixed: f.is_fixed === '1' }).eq('name', l.name);
      if (error) throw error;
    });
  }
  addLevel() {
    this.modal('إضافة مستوى', this.field('name', 'اسم المستوى', 'text', 'required') + this.field('price', 'السعر الشهري (دج)', 'number', 'required min="0" step="1"') +
      '<div class="form-group"><label>طريقة الحساب</label><select class="form-control" name="is_fixed"><option value="0">لكل مادة على حدة</option><option value="1">مبلغ شامل لكل المواد</option></select></div>',
    async (f) => {
      const { error } = await supabase.from('fee_levels').insert({ name: f.name.trim(), price: Number(f.price), is_fixed: f.is_fixed === '1',
        sort_order: Math.max(0, ...this.levels.map((x) => x.sort_order || 0)) + 1 });
      if (error) throw error;
    });
  }
  editSubject(i) {
    const x = this.subjects[i];
    this.modal('نسبة الأستاذ الافتراضية: ' + x.name, this.field('teacher_pct', 'النسبة % من رسوم المادة', 'number', `min="0" max="100" step="1" value="${x.teacher_pct ?? 0}"`),
    async (f) => {
      const { error } = await supabase.from('fee_subjects').update({ teacher_pct: Number(f.teacher_pct) }).eq('name', x.name);
      if (error) throw error;
    });
  }
  addSubject() {
    this.modal('إضافة مادة', this.field('name', 'اسم المادة', 'text', 'required') + this.field('teacher_pct', 'نسبة الأستاذ الافتراضية %', 'number', 'min="0" max="100" step="1" value="0"'),
    async (f) => {
      const { error } = await supabase.from('fee_subjects').insert({ name: f.name.trim(), teacher_pct: Number(f.teacher_pct) || 0,
        sort_order: Math.max(0, ...this.subjects.map((x) => x.sort_order || 0)) + 1 });
      if (error) throw error;
    });
  }
  setRent() {
    this.modal('الإيجار الشهري', this.field('amount', 'المبلغ الجديد (دج)', 'number', `required min="0" step="1" value="${Number(this.settings.rent) || 0}"`) +
      this.monthSelect('from_month', this.settings.due_month, 'ابتداءً من شهر') + '<p class="text-muted">الأشهر السابقة تبقى بقيمتها القديمة.</p>',
    async (f) => {
      const r = histPatch(this.settings.rent, this.settings.rent_history, Number(f.amount), f.from_month);
      const { error } = await supabase.from('finance_settings').update({ rent: r.base, rent_history: r.hist, updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }
  setDivisor() {
    this.modal('خصم يوم الغياب', this.field('n', 'يُقسَّم الراتب على (عدد أيام)', 'number', `required min="1" max="31" step="1" value="${this.settings.salary_day_divisor || 30}"`),
    async (f) => {
      const { error } = await supabase.from('finance_settings').update({ salary_day_divisor: Number(f.n), updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }
  setBasis() {
    this.modal('أساس حساب أجر الأستاذ', `<div class="form-group"><label>تُحسب نسبة الأستاذ من</label><select class="form-control" name="calc_basis">
      <option value="due" ${this.settings.calc_basis === 'due' ? 'selected' : ''}>الرسوم المستحقة</option><option value="paid" ${this.settings.calc_basis === 'paid' ? 'selected' : ''}>الرسوم المدفوعة فعلاً</option></select></div>`,
    async (f) => {
      const { error } = await supabase.from('finance_settings').update({ calc_basis: f.calc_basis, updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }

  // ---------- الأساتذة والموظفون ----------
  subjectOptions(sel) { return this.subjects.map((x) => `<option value="${esc(x.name)}" ${x.name === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); }
  levelOptions(sel) { return `<option value="">كل المستويات</option>` + this.levels.map((l) => `<option value="${esc(l.name)}" ${l.name === sel ? 'selected' : ''}>${esc(l.name)}</option>`).join(''); }

  addPayee(kind) {
    const t = kind === 'teacher';
    this.modal(t ? 'إضافة أستاذ' : 'إضافة موظف', this.field('name', 'الاسم', 'text', 'required') +
      (t ? `<div class="form-group"><label>المادة</label><select class="form-control" name="subject" required>${this.subjectOptions('')}</select></div>
            <div class="form-group"><label>المستوى</label><select class="form-control" name="level">${this.levelOptions('')}</select></div>` +
           this.field('pct', 'نسبته % (اتركه فارغاً لنسبة المادة الافتراضية)', 'number', 'min="0" max="100" step="1"')
         : this.field('salary', 'الراتب الشهري (دج)', 'number', 'required min="0" step="1"') + this.startFields(null) + this.sectionSelect('shared')),
    async (f) => {
      const row = { legacy_id: 'n-' + Math.random().toString(36).slice(2, 10), kind, name: f.name.trim() };
      if (t) Object.assign(row, { section: 'subjects', subject: f.subject, level: f.level || null, pct: f.pct === '' ? null : Number(f.pct) });
      else Object.assign(row, { base_amount: Number(f.salary) || 0, section: f.section, start_date: f.start_date || null });
      const { error } = await supabase.from('payees').insert(row);
      if (error) throw error;
    });
  }

  editPayee(id) {
    const p = this.payees.find((x) => x.id === id);
    if (!p) return;
    const t = p.kind === 'teacher', m = this.settings.due_month;
    const cur = t ? (this.pcAt(p, m, this.subjects.find((x) => x.name === p.subject))) : this.salRate(p, m);
    this.modal('تعديل: ' + p.name, this.field('name', 'الاسم', 'text', `required value="${esc(p.name)}"`) +
      (t ? `<div class="form-group"><label>المادة</label><select class="form-control" name="subject" required>${this.subjectOptions(p.subject)}</select></div>
            <div class="form-group"><label>المستوى</label><select class="form-control" name="level">${this.levelOptions(p.level)}</select></div>`
         : this.startFields(p) + this.sectionSelect(this.secOf(p))) +
      this.field('new_val', t ? `نسبة جديدة % (الحالية ${cur}%)` : `راتب جديد (الحالي ${fmt(cur)} دج)`, 'number', 'min="0" step="1" placeholder="اتركه فارغاً بلا تغيير"') +
      this.monthSelect('from_month', m, 'يسري ابتداءً من شهر') +
      `<div class="row"><button type="button" class="btn-sm" onclick="dashboardService.deletePayee('${id}')">🗑️ حذف (إن لم تكن له دفعات)</button></div>`,
    async (f) => {
      const upd = { name: f.name.trim() };
      if (t) { upd.subject = f.subject; upd.level = f.level || null; } else { upd.section = f.section; upd.start_date = f.start_date || null; }
      if (f.new_val !== '') {
        const v = Number(f.new_val);
        if (t) { const r = histPatch(p.pct, p.pct_history, v, f.from_month); upd.pct = r.base; upd.pct_history = r.hist; }
        else { const r = histPatch(p.base_amount, p.amount_history, v, f.from_month); upd.base_amount = r.base; upd.amount_history = r.hist; }
      }
      const { error } = await supabase.from('payees').update(upd).eq('id', id);
      if (error) throw error;
    });
  }

  async deletePayee(id) {
    const p = this.payees.find((x) => x.id === id);
    if (!p || !confirm('حذف ' + p.name + ' نهائياً؟')) return;
    const { error } = await supabase.from('payees').delete().eq('id', id);
    if (error) { alert('تعذّر الحذف: له دفعات مسجّلة. يمكنك تعديل بياناته بدل حذفه.'); return; }
    this.closeModal(); this.invalidate(); this.switchSection('wages');
  }

  async deletePayment(id) {
    const p = this.payments.find((x) => x.id === id);
    if (!p || !confirm(`حذف دفعة ${fmt(p.amount)} دج للطالب ${this.studentName(p.student_id)}؟`)) return;
    const { error } = await supabase.from('payments').delete().eq('id', id);
    if (error) { alert(error.message); return; }
    await authService.logSecurityEvent('PAYMENT_DELETED', { payment_id: id, student_id: p.student_id, amount: Number(p.amount), period_month: p.period_month });
    this.invalidate(); this.switchSection('payments');
  }

  // ---------- المستخدمون والأدوار ----------
  async manageUsers() {
    const { data, error } = await supabase.rpc('admin_list_users');
    if (error) { alert(error.message); return; }
    document.getElementById('modal').innerHTML = `<div class="modal-back"><div class="modal-card"><h3>👥 المستخدمون والأدوار</h3>${
      data.map((u) => `<div class="setting-item"><div><b>${esc(u.email)}</b><div class="text-muted">آخر دخول: ${u.last_sign_in_at ? esc(String(u.last_sign_in_at).slice(0, 10)) : '—'}</div></div>
        <div class="checks" style="grid-template-columns:1fr">${Object.keys(ROLE_AR).map((r) => `<label class="chk"><input type="checkbox" ${u.roles.includes(r) ? 'checked' : ''} onchange="dashboardService.toggleRole('${u.id}','${r}',this)"> ${ROLE_AR[r]}</label>`).join('')}</div></div>`).join('')}
      <p class="text-muted">لإضافة مستخدم: ينشئ حسابه من register.html (أو تنشئه من Supabase ← Authentication ← Users)، ثم تمنحه دوراً هنا. بلا دور لا يرى أي بيانات.</p>
      <div class="row"><button class="btn btn-secondary" onclick="dashboardService.closeModal()">إغلاق</button></div></div></div>`;
  }
  async toggleRole(uid, role, el) {
    const { error } = await supabase.rpc('admin_set_role', { p_user: uid, p_role: role, p_enable: el.checked });
    if (error) { el.checked = !el.checked; alert(error.message.includes('own admin') ? 'لا يمكنك سحب دور المدير من نفسك.' : error.message); }
  }

  // ---------- نسخة احتياطية ----------
  async exportBackup() {
    try {
      const get = (t, o) => this.fetchAll(t, o, true);
      const [students, student_subjects, payments, expenses, payees, wage_payments, student_attendance, fee_levels, fee_subjects, settings, staff_absences] = await Promise.all([
        get('students', 'created_at'), get('student_subjects', 'created_at'), get('payments', 'created_at'), get('expenses', 'created_at'), get('payees', 'created_at'),
        get('wage_payments', 'created_at'), get('student_attendance', 'created_at'), get('fee_levels', 'sort_order'), get('fee_subjects', 'sort_order'), get('finance_settings', 'id'), get('staff_absences', 'created_at')]);
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), app: 'school-finance', students, student_subjects, payments, expenses, payees,
        wage_payments, student_attendance, fee_levels, fee_subjects, finance_settings: settings, staff_absences }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `school-backup-${todayStr()}.json`; a.click();
      authService.logSecurityEvent('BACKUP_EXPORTED', { students: students.length, payments: payments.length });
    } catch (e) { alert('تعذّر إنشاء النسخة: ' + e.message); }
  }

  // ---------- النوافذ ----------
  modal(title, bodyHtml, onSubmit) {
    const m = document.getElementById('modal');
    m.innerHTML = `<div class="modal-back"><form class="modal-card" id="mForm"><h3>${esc(title)}</h3>${bodyHtml}
      <div id="mErr" class="alert alert-danger" style="display:none"></div>
      <div class="row"><button type="submit" class="btn btn-primary">حفظ</button><button type="button" class="btn btn-secondary" onclick="dashboardService.closeModal()">إلغاء</button></div></form></div>`;
    document.getElementById('mForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), f = Object.fromEntries(fd.entries());
      f._subs = fd.getAll('sub');
      try { await onSubmit(f); this.closeModal(); this.invalidate(); await this.switchSection(this.section); }
      catch (err) { const el = document.getElementById('mErr'); el.textContent = err.message; el.style.display = 'block'; }
    });
  }
  closeModal() { document.getElementById('modal').innerHTML = ''; }
  field(name, label, type = 'text', extra = '') { return `<div class="form-group"><label>${label}</label><input class="form-control" name="${name}" type="${type}" ${extra}></div>`; }
  area(name, label, value) { return `<div class="form-group"><label>${label}</label><textarea class="form-control" name="${name}" rows="3">${esc(value)}</textarea></div>`; }
  monthSelect(name, selected, label) {
    return `<div class="form-group"><label>${label}</label><select class="form-control" name="${name}">${MONTHS.map((t, i) => `<option value="${i + 1}" ${i + 1 === selected ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  }
  levelSelect(sel) { return `<div class="form-group"><label>المستوى</label><select class="form-control" name="class_level" required>${this.levels.map((l) => `<option value="${esc(l.name)}" ${l.name === sel ? 'selected' : ''}>${esc(l.name)} — ${fmt(l.price)} دج${l.is_fixed ? ' (شامل)' : ''}</option>`).join('')}</select></div>`; }
  subjectChecks(selected) { return `<div class="form-group"><label>المواد (للمستويات غير الشاملة)</label><div class="checks">${this.subjects.map((s) => `<label class="chk"><input type="checkbox" name="sub" value="${esc(s.name)}" ${selected.includes(s.name) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div></div>`; }
  sessSelect(selected) {
    const sn = this.settings.sessions_per_month;
    return `<div class="form-group"><label>الحصص المحسوبة في شهر الدخول (من ${sn})</label><select class="form-control" name="join_sessions">${Array.from({ length: sn }, (_, i) => sn - i).map((n) => `<option value="${n}" ${n === selected ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  }

  addStudent() {
    const sn = this.settings.sessions_per_month;
    this.modal('إضافة طالب', [this.field('first_name', 'الاسم الكامل', 'text', 'required'), this.levelSelect(''), this.subjectChecks([]),
      this.monthSelect('join_month', this.settings.due_month, 'شهر الدخول'), this.sessSelect(sn),
      this.field('entry_date', 'تاريخ الدخول', 'date', `value="${todayStr()}"`), this.field('discount_percent', 'تخفيض %', 'number', 'min="0" max="100" step="1" value="0"'),
      this.field('guardian_name', 'اسم الولي (اختياري)'), this.field('guardian_phone', 'هاتف الولي (اختياري)', 'tel')].join(''),
    async (f) => {
      const { data, error } = await supabase.from('students').insert({ first_name: f.first_name.trim(), last_name: '', class_level: f.class_level,
        join_month: Number(f.join_month), join_sessions: Number(f.join_sessions), entry_date: f.entry_date || null, discount_percent: Number(f.discount_percent) || 0,
        guardian_name: f.guardian_name.trim() || null, guardian_phone: f.guardian_phone.trim() || null }).select('id').single();
      if (error) throw error;
      if (f._subs.length) { const { error: e2 } = await supabase.from('student_subjects').insert(f._subs.map((subject) => ({ student_id: data.id, subject, has_own_start: false }))); if (e2) throw e2; }
    });
  }

  editStudent(id) {
    const s = this.students.find((x) => x.id === id);
    if (!s) return;
    const cur = (this._subs.get(id) || []).map((r) => r.subject);
    this.modal('تعديل: ' + this.fullName(s), [this.field('first_name', 'الاسم الكامل', 'text', `required value="${esc(this.fullName(s))}"`), this.levelSelect(s.class_level), this.subjectChecks(cur),
      this.monthSelect('join_month', s.join_month || 1, 'شهر الدخول'), this.sessSelect(s.join_sessions ?? this.settings.sessions_per_month),
      this.field('discount_percent', 'تخفيض %', 'number', `min="0" max="100" step="1" value="${Number(s.discount_percent) || 0}"`),
      this.field('guardian_name', 'اسم الولي', 'text', `value="${esc(s.guardian_name || '')}"`), this.field('guardian_phone', 'هاتف الولي', 'tel', `value="${esc(s.guardian_phone || '')}"`),
      '<p class="text-muted">تنبيه: تغيير المستوى أو المواد أو شهر الدخول يعيد حساب كل الأشهر، بما فيها السابقة.</p>'].join(''),
    async (f) => {
      const { error } = await supabase.from('students').update({ first_name: f.first_name.trim(), last_name: '', class_level: f.class_level, join_month: Number(f.join_month),
        join_sessions: Number(f.join_sessions), discount_percent: Number(f.discount_percent) || 0, guardian_name: f.guardian_name.trim() || null, guardian_phone: f.guardian_phone.trim() || null }).eq('id', id);
      if (error) throw error;
      const add = f._subs.filter((x) => !cur.includes(x)), rem = cur.filter((x) => !f._subs.includes(x));
      if (rem.length) { const { error: e1 } = await supabase.from('student_subjects').delete().eq('student_id', id).in('subject', rem); if (e1) throw e1; }
      if (add.length) { const { error: e2 } = await supabase.from('student_subjects').insert(add.map((subject) => ({ student_id: id, subject, has_own_start: false }))); if (e2) throw e2; }
    });
  }

  exitChg(d) {
    if (!d) return;
    const sn = this.settings.sessions_per_month, dim = new Date(+d.slice(0, 4), +d.slice(5, 7), 0).getDate();
    const v = Math.max(1, Math.min(sn, Math.round(sn * (+d.slice(8, 10)) / dim)));
    const el = document.querySelector('#mForm [name=exit_sessions]');
    if (el) el.value = String(v);
  }

  exitStudent(id) {
    const s = this.students.find((x) => x.id === id);
    if (!s) return;
    const sn = this.settings.sessions_per_month, cur = s.exit_sessions ?? sn;
    this.modal((s.exit_month ? 'تعديل توقف: ' : 'تسجيل توقف: ') + this.fullName(s),
      `<div class="form-group"><label>تاريخ التوقف عن الدراسة</label><input class="form-control" type="date" name="exit_date" value="${esc(s.exit_date || '')}" onchange="dashboardService.exitChg(this.value)"></div>
       <div class="form-group"><label>الحصص المدروسة في شهر التوقف (من ${sn})</label><select class="form-control" name="exit_sessions">${Array.from({ length: sn }, (_, i) => i + 1).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
       <p class="text-muted">لا تُحتسب رسوم الأشهر بعد شهر التوقف. ${s.exit_month ? 'اترك التاريخ فارغاً ثم احفظ لإلغاء التوقف.' : ''}</p>`,
    async (f) => {
      const upd = f.exit_date ? { exit_date: f.exit_date, exit_month: monthIdx(f.exit_date), exit_sessions: Number(f.exit_sessions) } : { exit_date: null, exit_month: null, exit_sessions: null };
      const { error } = await supabase.from('students').update(upd).eq('id', id);
      if (error) throw error;
    });
  }

  async toggleActive(id, active) {
    const { error } = await supabase.from('students').update({ is_active: active }).eq('id', id);
    if (error) alert(error.message); else { this.invalidate(); this.switchSection('students'); }
  }

  monthsStatus(st) {
    return MONTHS.map((name, i) => {
      const m = i + 1, due = this.fmv(st, m), paid = this._spay.get(st.id + ':' + m) || 0;
      return { m, name, due, paid, rest: Math.max(0, due - paid) };
    });
  }

  payMonthsFor(id) {
    const box = document.getElementById('payMonths'), st = this.students.find((x) => x.id === id);
    if (!box || !st) return;
    const cur = this.settings.due_month;
    const rows = this.monthsStatus(st).filter((x) => x.due > 0 || x.paid > 0).map((x) => `<tr class="${x.m > cur ? 'muted' : ''}">
      <td>${x.name}</td><td>${fmt(x.due)}</td><td>${fmt(x.paid)}</td>
      <td><input class="form-control pay-m" style="min-width:90px" type="number" min="0" step="1" name="m_${x.m}" data-rest="${x.rest}" data-month="${x.m}" placeholder="${fmt(x.rest)}" oninput="dashboardService.payTotal()"></td></tr>`).join('');
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>الشهر</th><th>المستحق</th><th>المدفوع</th><th>المبلغ الآن</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="text-muted">لا رسوم على هذا الطالب</td></tr>'}</tbody></table></div>
      <div class="row"><button type="button" class="btn-sm" onclick="dashboardService.payFill()">ملء المتبقي حتى ${MONTHS[cur - 1]}</button><b id="paySum">المجموع: 0 دج</b></div>`;
  }
  payFill() {
    document.querySelectorAll('#payMonths .pay-m').forEach((el) => {
      if (Number(el.dataset.month) <= this.settings.due_month && Number(el.dataset.rest) > 0) el.value = Math.round(Number(el.dataset.rest));
    });
    this.payTotal();
  }
  payTotal() {
    const t = [...document.querySelectorAll('#payMonths .pay-m')].reduce((a, el) => a + (Number(el.value) || 0), 0);
    const out = document.getElementById('paySum');
    if (out) out.textContent = `المجموع: ${fmt(t)} دج`;
  }
  // سطر مستقل لكل شهر
  paymentRows(f) {
    return Object.keys(f).filter((k) => /^m_\d+$/.test(k) && Number(f[k]) > 0).map((k) => ({
      student_id: f.student_id, amount: Number(f[k]), period_month: Number(k.slice(2)), payment_date: f.payment_date,
      payment_method: f.payment_method, receipt_number: (f.receipt_number || '').trim() || null, recorded_by: this.userId
    }));
  }

  addPayment(studentId) {
    const act = this.students.filter((s) => s.is_active).sort((a, b) => this.fullName(a).localeCompare(this.fullName(b), 'ar'));
    const opt = (l) => l.map((s) => `<option value="${s.id}" ${s.id === studentId ? 'selected' : ''}>${esc(this.fullName(s))} — متبقٍّ ${fmt(this.balanceOf(s))}</option>`).join('');
    this.modal('تسجيل دفعة', `<div class="form-group"><label>الطالب</label><select class="form-control" name="student_id" required onchange="dashboardService.payMonthsFor(this.value)">
        <option value="">— اختر الطالب —</option><optgroup label="التحضيري">${opt(act.filter((s) => this.isPrep(s)))}</optgroup><optgroup label="المواد">${opt(act.filter((s) => !this.isPrep(s)))}</optgroup></select></div>
      <div id="payMonths" class="form-group"><p class="text-muted">اختر الطالب لتظهر أشهره.</p></div>` +
      this.field('payment_date', 'تاريخ الدفع', 'date', `value="${todayStr()}" required`) +
      `<div class="form-group"><label>الطريقة</label><select class="form-control" name="payment_method"><option value="cash">نقداً</option><option value="check">صك</option><option value="transfer">تحويل</option></select></div>` +
      this.field('receipt_number', 'رقم الوصل'),
    async (f) => {
      const rows = this.paymentRows(f);
      if (!rows.length) throw new Error('أدخل مبلغاً لشهر واحد على الأقل');
      const { error } = await supabase.from('payments').insert(rows);
      if (error) throw error;
    });
    if (studentId) this.payMonthsFor(studentId);
  }

  setDueMonth() {
    this.modal('الشهر الحالي للحساب', this.monthSelect('due_month', this.settings.due_month, 'احسب المستحق حتى شهر'), async (f) => {
      const { error } = await supabase.from('finance_settings').update({ due_month: Number(f.due_month), updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }

  changePassword() {
    this.modal('تغيير كلمة السر', this.field('pw', 'كلمة السر الجديدة', 'password', 'required autocomplete="new-password"') + this.field('pw2', 'تأكيد كلمة السر', 'password', 'required autocomplete="new-password"'),
    async (f) => { if (f.pw !== f.pw2) throw new Error('كلمتا السر غير متطابقتين'); await authService.updatePassword(f.pw); alert('تم تغيير كلمة السر'); });
  }

  async viewSecurityLogs() {
    const out = document.getElementById('settingsOut');
    const { data, error } = await supabase.from('security_logs').select('action,created_at').eq('user_id', this.userId).order('created_at', { ascending: false }).limit(10);
    if (error) { out.innerHTML = `<div class="alert alert-danger">${esc(error.message)}</div>`; return; }
    out.innerHTML = `<div class="table-wrap"><table><thead><tr><th>الحدث</th><th>الوقت</th></tr></thead><tbody>${
      (data || []).map((l) => `<tr><td>${esc(l.action)}</td><td>${esc(new Date(l.created_at).toLocaleString('ar-DZ'))}</td></tr>`).join('') || '<tr><td colspan="2" class="text-muted">لا أحداث</td></tr>'}</tbody></table></div>`;
  }
}

const dashboardService = new DashboardService();
function handleLogout() { if (confirm('هل تريد تسجيل الخروج؟')) authService.signOut(); }
function goToProfile() { dashboardService.switchSection('settings'); }
