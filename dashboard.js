// ============================================
// لوحة التحكم المالي - مدرسة النور الخاصة
// نموذج الرسوم مطابق لتطبيق المدرسة: لكل مادة بشكل منفصل، وبحسب الحصص من تاريخ الدخول
// ============================================

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => new Date().toISOString().slice(0, 10);
const MONTHS = ['سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر', 'جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان', 'جويلية', 'أوت'];
// رقم شهر السنة الدراسية (سبتمبر = 1) من تاريخ
const monthIdx = (dateStr) => ((Number(String(dateStr).slice(5, 7)) - 9 + 12) % 12) + 1;

class DashboardService {
  constructor() {
    this.userRole = null;
    this.students = [];
    this.payments = [];
    this.expenses = [];
    this.levels = [];
    this.subjects = [];
    this.stuSubjects = [];
    this.payees = [];
    this.wagePays = [];
    this.settings = { sessions_per_month: 4, due_month: 1, school_year_start: 2026 };
    this.section = 'home';
    this._pay = new Map();
    this._subs = new Map();
    this._spay = new Map();
  }

  can(action) {
    const r = this.userRole;
    if (action === 'write') return r === 'admin' || r === 'accountant';
    if (action === 'admin') return r === 'admin';
    return !!r;
  }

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
    const n = document.getElementById('userName');
    const r = document.getElementById('userRole');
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
      `<a href="#${i.section}" class="sidebar-link" data-section="${i.section}"><span class="icon">${i.icon}</span><span>${i.label}</span></a>`
    ).join('');
    nav.querySelectorAll('.sidebar-link').forEach((link) => {
      link.addEventListener('click', (e) => { e.preventDefault(); this.switchSection(link.dataset.section); });
    });
  }

  // ---------- جلب البيانات (مع تجاوز حد 1000 صف) ----------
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

  async loadData() {
    const [students, payments, levels, subjects, stuSubjects, settings] = await Promise.all([
      this.fetchAll('students', 'created_at'),
      this.fetchAll('payments', 'created_at'),
      supabase.from('fee_levels').select('*').order('sort_order'),
      supabase.from('fee_subjects').select('*').order('sort_order'),
      this.fetchAll('student_subjects', 'created_at', true),
      supabase.from('finance_settings').select('*').eq('id', 1).maybeSingle()
    ]);
    if (levels.error) throw levels.error;
    if (subjects.error) throw subjects.error;
    this.students = students;
    this.payments = payments;
    this.levels = levels.data || [];
    this.subjects = subjects.data || [];
    this.stuSubjects = stuSubjects;
    if (settings.data) this.settings = settings.data;
    const e = await supabase.from('expenses').select('*').order('expense_date', { ascending: false });
    this.expenses = e.error ? [] : (e.data || []); // المصاريف للمدير والمحاسب فقط

    this.payees = []; this.wagePays = [];
    if (this.can('write')) {
      const [pe, wp] = await Promise.all([this.fetchAll('payees', 'created_at', true), this.fetchAll('wage_payments', 'created_at', true)]);
      this.payees = pe; this.wagePays = wp;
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
  }

  // ---------- حساب الرسوم (نفس منطق التطبيق القديم) ----------
  fcv(jm, js, m, sn) { const j = jm || 1; return m < j ? 0 : (m === j ? Math.min(js ?? sn, sn) / sn : 1); }
  fzv(xm, xs, m, sn) { return !xm ? 1 : (m > xm ? 0 : (m === xm ? Math.min(xs ?? sn, sn) / sn : 1)); }

  levelOf(st) { return this.levels.find((l) => l.name === st.class_level); }

  // رسوم شهر واحد (fm في التطبيق القديم)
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

  // نصيب مادة واحدة من رسوم الشهر (sf في التطبيق القديم)
  sfv(st, m, subject) {
    const lv = this.levelOf(st);
    if (!lv || lv.is_fixed) return 0;
    const sn = this.settings.sessions_per_month;
    const k = Number(lv.price) * (1 - Number(st.discount_percent || 0) / 100);
    const r = (this._subs.get(st.id) || []).find((x) => x.subject === subject);
    const c = r && r.has_own_start ? this.fcv(r.join_month, r.join_sessions, m, sn) : this.fcv(st.join_month, st.join_sessions, m, sn);
    return k * Math.min(c, this.fzv(st.exit_month, st.exit_sessions, m, sn));
  }

  // ---------- الأجور (نفس منطق التطبيق القديم) ----------
  valAt(base, hist, m) {
    let v = +base || 0, k = 0;
    for (const e of hist || []) if (e.m <= m && e.m >= k) { v = +e.a || 0; k = e.m; }
    return v;
  }
  rentAt(m) { return this.valAt(this.settings.rent, this.settings.rent_history, m); }
  salAt(p, m) { return this.valAt(p.base_amount, p.amount_history, m); }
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
  pdue(p, m) { return p.kind === 'teacher' ? this.tp(p, m) : (m <= this.settings.due_month ? this.salAt(p, m) : 0); }
  ppaid(p, m) {
    return this.wagePays.filter((w) => w.payee_id === p.id && (!m || w.period_month === m)).reduce((a, w) => a + Number(w.amount), 0);
  }
  prest(p) { let r = 0; for (let m = 1; m <= 12; m++) r += Math.max(0, this.pdue(p, m) - this.ppaid(p, m)); return r; }
  fixedCost(m) {
    return m <= this.settings.due_month ? this.rentAt(m) + this.staffList().reduce((a, b) => a + this.salAt(b, m), 0) : 0;
  }
  teacherCost(m) { return this.teachers().reduce((a, t) => a + this.tp(t, m), 0); }
  otherCost(m) { return this.expenses.filter((e) => (e.period_month ?? monthIdx(e.expense_date)) === m).reduce((a, e) => a + Number(e.amount), 0); }

  paidBy(id) { return this._pay.get(id) || 0; }
  balanceOf(st) { return this.dueTo(st) - this.paidBy(st.id); }
  studentName(id) { const s = this.students.find((x) => x.id === id); return s ? s.first_name + (s.last_name ? ' ' + s.last_name : '') : '—'; }
  fullName(s) { return s.first_name + (s.last_name ? ' ' + s.last_name : ''); }
  isExited(s) { return !!s.exit_month && s.exit_month <= this.settings.due_month; }

  // ---------- التنقل ----------
  async switchSection(section) {
    this.section = section;
    document.querySelectorAll('.sidebar-link').forEach((l) => l.classList.toggle('active', l.dataset.section === section));
    const titles = { home: 'الرئيسية', students: 'إدارة الطلاب', payments: 'إدارة الدفعات', debts: 'الديون والمتأخرات',
      attendance: 'الحضور والغياب', expenses: 'إدارة المصاريف', wages: 'أجور الأساتذة والموظفين', notifications: 'تذكيرات واتساب',
      reports: 'التقارير المالية', settings: 'الإعدادات' };
    document.getElementById('pageTitle').textContent = titles[section] || 'لوحة التحكم';
    const area = document.getElementById('dashboardContent');
    area.innerHTML = '<div class="alert alert-info">جارٍ التحميل…</div>';
    try {
      await this.loadData();
      area.innerHTML = this['render_' + section]();
      if (section === 'attendance') this.loadAttendance(document.getElementById('attDate').value);
    } catch (error) {
      this.showError('تعذّر تحميل البيانات: ' + error.message);
    }
  }

  // ---------- الأقسام ----------
  render_home() {
    const due = this.settings.due_month;
    const collected = this.payments.filter((p) => (p.period_month ?? monthIdx(p.payment_date)) === due)
      .reduce((a, p) => a + Number(p.amount), 0);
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
      `<div class="stat-card stat-${c}"><div class="stat-icon">${i}</div><div class="stat-content"><div class="stat-value">${v}</div><div class="stat-label">${l}</div></div></div>`
    ).join('')}</div>
    <div class="card"><h3>📊 الوضع المالي حتى ${MONTHS[due - 1]}</h3>
      <p>المستحق: <b>${fmt(totalDue)}</b> دج &nbsp;·&nbsp; المدفوع: <b>${fmt(totalPaid)}</b> دج</p>
      <p class="text-muted">يُحسب لكل مادة على حدة، وبحسب الحصص من تاريخ دخول الطالب (${this.settings.sessions_per_month} حصص في الشهر).</p></div>`;
  }

  render_students() {
    const rows = this.students.map((s) => {
      const subs = (this._subs.get(s.id) || []).length;
      const lv = this.levelOf(s);
      const bal = this.balanceOf(s);
      return `<tr class="${this.isExited(s) || !s.is_active ? 'muted' : ''}" data-name="${esc(this.fullName(s))}">
        <td>${esc(this.fullName(s))}${s.exit_month ? ` <span class="text-muted">(${this.isExited(s) ? 'متوقف' : 'سيتوقف'} ${esc(s.exit_date || MONTHS[s.exit_month - 1])})</span>` : ''}</td>
        <td>${esc(s.class_level)}</td><td>${lv && lv.is_fixed ? 'شامل' : subs}</td>
        <td>${fmt(this.dueTo(s))}</td><td>${fmt(this.paidBy(s.id))}</td>
        <td class="${bal > 0 ? 'neg' : ''}">${fmt(bal)}</td>
        <td>${this.can('write') ? `<button class="btn-sm" onclick="dashboardService.exitStudent('${s.id}')">${s.exit_month ? '✏️ التوقف' : '🚪 توقف'}</button> <button class="btn-sm" onclick="dashboardService.toggleActive('${s.id}',${!s.is_active})">${s.is_active ? 'أرشفة' : 'تفعيل'}</button>` : ''}</td></tr>`;
    }).join('');
    return `<div class="card"><div class="section-header"><h3>👨‍🎓 الطلاب (${this.students.length})</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addStudent()">+ إضافة طالب</button>' : ''}</div>
      <input class="form-control" style="margin-bottom:1rem" placeholder="🔎 بحث بالاسم" oninput="dashboardService.filterRows(this.value)">
      <div class="table-wrap"><table id="stuTable"><thead><tr><th>الاسم</th><th>المستوى</th><th>المواد</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-muted">لا يوجد طلاب</td></tr>'}</tbody></table></div></div>`;
  }

  filterRows(q) {
    q = q.trim();
    document.querySelectorAll('#stuTable tbody tr').forEach((tr) => {
      tr.style.display = !q || (tr.dataset.name || '').includes(q) ? '' : 'none';
    });
  }

  render_payments() {
    const rows = [...this.payments].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 150).map((p) =>
      `<tr><td>${esc(p.period_month ? MONTHS[p.period_month - 1] : '')}</td><td>${esc(this.studentName(p.student_id))}</td>
      <td>${fmt(p.amount)}</td><td>${({ cash: 'نقداً', check: 'صك', transfer: 'تحويل' })[p.payment_method] || ''}</td><td>${esc(p.receipt_number)}</td></tr>`).join('');
    return `<div class="card"><div class="section-header"><h3>💰 الدفعات (${this.payments.length})</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addPayment()">+ تسجيل دفعة</button>' : ''}</div>
      <div class="table-wrap"><table><thead><tr><th>عن شهر</th><th>الطالب</th><th>المبلغ</th><th>الطريقة</th><th>الوصل</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="text-muted">لا توجد دفعات</td></tr>'}</tbody></table></div></div>`;
  }

  debtors() {
    return this.students.map((s) => ({ s, b: this.balanceOf(s) })).filter((x) => x.b > 0.005).sort((a, b) => b.b - a.b);
  }

  render_debts() {
    const d = this.debtors();
    const total = d.reduce((a, x) => a + x.b, 0);
    const rows = d.map(({ s, b }) => `<tr><td>${esc(this.fullName(s))}</td><td>${esc(s.class_level)}</td><td class="neg">${fmt(b)}</td></tr>`).join('');
    return `<div class="card"><h3>📋 المتأخرات: ${fmt(total)} دج (${d.length} طالب)</h3>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المستوى</th><th>المتبقي (دج)</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="text-muted">لا توجد متأخرات 🎉</td></tr>'}</tbody></table></div></div>`;
  }

  render_attendance() {
    return `<div class="card"><h3>📊 تسجيل الحضور</h3>
      <div class="form-group"><label for="attDate">التاريخ:</label>
      <input type="date" id="attDate" class="form-control" value="${todayStr()}" onchange="dashboardService.loadAttendance(this.value)"></div>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>الحالة</th></tr></thead><tbody id="attBody"></tbody></table></div>
      <button class="btn btn-primary btn-block mt-4" onclick="dashboardService.saveAttendance()">حفظ الحضور</button>
      <div id="attMsg" class="mt-4"></div></div>`;
  }

  async loadAttendance(date) {
    const body = document.getElementById('attBody');
    if (!body) return;
    const { data, error } = await supabase.from('student_attendance').select('student_id,status').eq('attendance_date', date);
    if (error) { body.innerHTML = `<tr><td colspan="2" class="neg">${esc(error.message)}</td></tr>`; return; }
    const map = Object.fromEntries((data || []).map((r) => [r.student_id, r.status]));
    body.innerHTML = this.students.filter((s) => s.is_active && !this.isExited(s)).map((s) => `<tr><td>${esc(this.fullName(s))}</td>
      <td><select class="form-control att-sel" data-id="${s.id}">
        ${[['present', 'حاضر'], ['absent', 'غائب'], ['late', 'متأخر']].map(([v, t]) =>
          `<option value="${v}" ${(map[s.id] || 'present') === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select></td></tr>`).join('') || '<tr><td colspan="2" class="text-muted">لا يوجد طلاب</td></tr>';
  }

  async saveAttendance() {
    const date = document.getElementById('attDate').value;
    const rows = [...document.querySelectorAll('.att-sel')].map((sel) => ({
      student_id: sel.dataset.id, attendance_date: date, status: sel.value, recorded_by: this.userId
    }));
    const msg = document.getElementById('attMsg');
    if (!rows.length) return;
    const { error } = await supabase.from('student_attendance').upsert(rows, { onConflict: 'student_id,attendance_date' });
    msg.innerHTML = error ? `<div class="alert alert-danger">${esc(error.message)}</div>` : '<div class="alert alert-success">تم حفظ الحضور ✓</div>';
  }

  render_expenses() {
    const rows = this.expenses.slice(0, 150).map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}</td><td>${fmt(e.amount)}</td></tr>`).join('');
    return `<div class="card"><div class="section-header"><h3>💸 المصاريف</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addExpense()">+ إضافة مصروف</button>' : ''}</div>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>البند</th><th>الوصف</th><th>المبلغ</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4" class="text-muted">لا توجد مصاريف</td></tr>'}</tbody></table></div></div>`;
  }

  waLink(phone, text) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    else if (d.startsWith('0')) d = '213' + d.slice(1);
    return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
  }

  render_notifications() {
    const d = this.debtors().filter(({ s }) => s.guardian_phone);
    const missing = this.debtors().length - d.length;
    const rows = d.map(({ s, b }) => {
      const text = `السلام عليكم ${s.guardian_name || ''}، نذكّركم بأن المبلغ المتبقي على التلميذ ${this.fullName(s)} هو ${fmt(b)} دج. شكراً لتعاونكم. مدرسة النور الخاصة`;
      return `<tr><td>${esc(this.fullName(s))}</td><td>${fmt(b)}</td>
        <td><a class="btn-sm" target="_blank" rel="noopener" href="${esc(this.waLink(s.guardian_phone, text))}">📤 إرسال واتساب</a></td></tr>`;
    }).join('');
    return `<div class="card"><h3>📱 تذكير الأولياء بالمتأخرات</h3>
      <p class="text-muted">يظهر هنا من له رقم هاتف ولي مسجّل. ${missing ? `(${missing} متأخراً بلا رقم هاتف، أضف الرقم لهم أولاً)` : ''}</p>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="text-muted">لا يوجد متأخرون لديهم رقم هاتف</td></tr>'}</tbody></table></div></div>`;
  }

  render_reports() {
    const due = this.settings.due_month;
    const last = Math.max(due, ...this.payments.map((p) => p.period_month || 0), ...this.expenses.map((e) => e.period_month || 0));
    const wages = this.can('write');
    const rows = [];
    let tIn = 0, tOut = 0;
    for (let m = 1; m <= last; m++) {
      const dueM = this.students.reduce((a, s) => a + this.fmv(s, m), 0);
      const inc = this.payments.filter((p) => (p.period_month ?? monthIdx(p.payment_date)) === m).reduce((a, p) => a + Number(p.amount), 0);
      const wage = wages ? this.fixedCost(m) + this.teacherCost(m) : 0;
      const oth = this.otherCost(m);
      tIn += inc; tOut += wage + oth;
      rows.push(`<tr><td>${MONTHS[m - 1]}</td><td>${m <= due ? fmt(dueM) : '—'}</td><td>${fmt(inc)}</td>${wages ? `<td>${fmt(wage)}</td>` : ''}<td>${fmt(oth)}</td><td class="${inc - wage - oth < 0 ? 'neg' : ''}">${fmt(inc - wage - oth)}</td></tr>`);
    }
    return `<div class="card"><h3>📈 التقرير الشهري (دج)</h3><div class="table-wrap"><table>
      <thead><tr><th>الشهر</th><th>المستحق</th><th>المحصّل</th>${wages ? '<th>أجور وإيجار</th>' : ''}<th>مصاريف أخرى</th><th>الصافي</th></tr></thead><tbody>${rows.join('')}</tbody>
      <tfoot><tr><th>المجموع</th><th></th><th>${fmt(tIn)}</th>${wages ? '<th></th>' : ''}<th></th><th class="${tIn - tOut < 0 ? 'neg' : ''}">${fmt(tIn - tOut)}</th></tr></tfoot></table></div>
      <p class="text-muted">الأجور المحسوبة: إيجار + رواتب الموظفين + نسب الأساتذة (حتى شهر ${MONTHS[due - 1]}).</p></div>`;
  }

  render_settings() {
    return `<div class="card"><h3>⚙️ الإعدادات</h3>
      <div class="setting-item"><div><h4>الشهر الحالي للحساب</h4><p class="text-muted">يُحسب المستحق حتى هذا الشهر (حالياً: ${MONTHS[this.settings.due_month - 1]})</p></div>
        ${this.can('admin') ? '<button class="btn btn-secondary" onclick="dashboardService.setDueMonth()">تغيير</button>' : ''}</div>
      <div class="setting-item"><div><h4>الإيجار الشهري</h4><p class="text-muted">${fmt(this.rentAt(this.settings.due_month))} دج</p></div></div>
      <div class="setting-item"><div><h4>أسعار المستويات</h4><p class="text-muted">${this.levels.map((l) => `${esc(l.name)}: ${fmt(l.price)}${l.is_fixed ? ' (شامل)' : ''}`).join(' · ')}</p></div></div>
      <div class="setting-item"><div><h4>التحقق بخطوتين</h4><p class="text-muted">إدارة حماية حسابك</p></div>
        <a class="btn btn-primary" href="setup-2fa.html">إدارة</a></div>
      <div class="setting-item"><div><h4>تغيير كلمة السر</h4><p class="text-muted">اختر كلمة سر قوية جديدة</p></div>
        <button class="btn btn-secondary" onclick="dashboardService.changePassword()">تغيير</button></div>
      <div class="setting-item"><div><h4>سجل الأحداث الأمنية</h4><p class="text-muted">آخر 10 أحداث على حسابك</p></div>
        <button class="btn btn-secondary" onclick="dashboardService.viewSecurityLogs()">عرض</button></div>
      <div id="settingsOut"></div></div>`;
  }

  // ---------- نوافذ الإدخال ----------
  modal(title, bodyHtml, onSubmit) {
    const m = document.getElementById('modal');
    m.innerHTML = `<div class="modal-back"><form class="modal-card" id="mForm"><h3>${esc(title)}</h3>${bodyHtml}
      <div id="mErr" class="alert alert-danger" style="display:none"></div>
      <div class="row"><button type="submit" class="btn btn-primary">حفظ</button>
      <button type="button" class="btn btn-secondary" onclick="dashboardService.closeModal()">إلغاء</button></div></form></div>`;
    document.getElementById('mForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const f = Object.fromEntries(fd.entries());
      f._subs = fd.getAll('sub');
      try { await onSubmit(f); this.closeModal(); await this.switchSection(this.section); }
      catch (err) { const el = document.getElementById('mErr'); el.textContent = err.message; el.style.display = 'block'; }
    });
  }
  closeModal() { document.getElementById('modal').innerHTML = ''; }
  field(name, label, type = 'text', extra = '') {
    return `<div class="form-group"><label>${label}</label><input class="form-control" name="${name}" type="${type}" ${extra}></div>`;
  }
  monthSelect(name, selected, label) {
    return `<div class="form-group"><label>${label}</label><select class="form-control" name="${name}">${
      MONTHS.map((t, i) => `<option value="${i + 1}" ${i + 1 === selected ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
  }

  addStudent() {
    const sn = this.settings.sessions_per_month;
    this.modal('إضافة طالب', [
      this.field('first_name', 'الاسم الكامل', 'text', 'required'),
      `<div class="form-group"><label>المستوى</label><select class="form-control" name="class_level" required>${
        this.levels.map((l) => `<option value="${esc(l.name)}">${esc(l.name)} — ${fmt(l.price)} دج${l.is_fixed ? ' (شامل)' : ''}</option>`).join('')}</select></div>`,
      `<div class="form-group"><label>المواد (للمستويات غير الشاملة)</label><div class="checks">${
        this.subjects.map((s) => `<label class="chk"><input type="checkbox" name="sub" value="${esc(s.name)}"> ${esc(s.name)}</label>`).join('')}</div></div>`,
      this.monthSelect('join_month', this.settings.due_month, 'شهر الدخول'),
      `<div class="form-group"><label>الحصص المتبقية في شهر الدخول (من ${sn})</label><select class="form-control" name="join_sessions">${
        Array.from({ length: sn }, (_, i) => sn - i).map((n) => `<option value="${n}">${n}</option>`).join('')}</select></div>`,
      this.field('entry_date', 'تاريخ الدخول', 'date', `value="${todayStr()}"`),
      this.field('discount_percent', 'تخفيض %', 'number', 'min="0" max="100" step="1" value="0"'),
      this.field('guardian_name', 'اسم الولي (اختياري)'), this.field('guardian_phone', 'هاتف الولي (اختياري)', 'tel')
    ].join(''), async (f) => {
      const { data, error } = await supabase.from('students').insert({
        first_name: f.first_name.trim(), last_name: '', class_level: f.class_level,
        join_month: Number(f.join_month), join_sessions: Number(f.join_sessions), entry_date: f.entry_date || null,
        discount_percent: Number(f.discount_percent) || 0,
        guardian_name: f.guardian_name.trim() || null, guardian_phone: f.guardian_phone.trim() || null
      }).select('id').single();
      if (error) throw error;
      if (f._subs.length) {
        const { error: e2 } = await supabase.from('student_subjects').insert(
          f._subs.map((subject) => ({ student_id: data.id, subject, has_own_start: false })));
        if (e2) throw e2;
      }
    });
  }

  exitChg(d) {
    if (!d) return;
    const sn = this.settings.sessions_per_month;
    const dim = new Date(+d.slice(0, 4), +d.slice(5, 7), 0).getDate();
    const v = Math.max(1, Math.min(sn, Math.round(sn * (+d.slice(8, 10)) / dim)));
    const el = document.querySelector('#mForm [name=exit_sessions]');
    if (el) el.value = String(v);
  }

  exitStudent(id) {
    const s = this.students.find((x) => x.id === id);
    if (!s) return;
    const sn = this.settings.sessions_per_month;
    const cur = s.exit_sessions ?? sn;
    this.modal(s.exit_month ? 'تعديل توقف: ' + this.fullName(s) : 'تسجيل توقف: ' + this.fullName(s),
      `<div class="form-group"><label>تاريخ التوقف عن الدراسة</label><input class="form-control" type="date" name="exit_date" value="${esc(s.exit_date || '')}" onchange="dashboardService.exitChg(this.value)"></div>
       <div class="form-group"><label>الحصص المدروسة في شهر التوقف (من ${sn})</label><select class="form-control" name="exit_sessions">${
         Array.from({ length: sn }, (_, i) => i + 1).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
       <p class="text-muted">لا تُحتسب رسوم الأشهر بعد شهر التوقف، وتبقى الأشهر السابقة كما هي. ${s.exit_month ? 'اترك التاريخ فارغاً ثم احفظ لإلغاء التوقف.' : ''}</p>`,
    async (f) => {
      const upd = f.exit_date
        ? { exit_date: f.exit_date, exit_month: monthIdx(f.exit_date), exit_sessions: Number(f.exit_sessions) }
        : { exit_date: null, exit_month: null, exit_sessions: null };
      const { error } = await supabase.from('students').update(upd).eq('id', id);
      if (error) throw error;
    });
  }

  render_wages() {
    const row = (p) => {
      const due = p.kind === 'teacher' ? Array.from({ length: 12 }, (_, i) => this.tp(p, i + 1)).reduce((a, b) => a + b, 0)
        : Array.from({ length: this.settings.due_month }, (_, i) => this.salAt(p, i + 1)).reduce((a, b) => a + b, 0);
      const rest = this.prest(p);
      return `<tr onclick="dashboardService.openPayee('${p.id}')" style="cursor:pointer"><td>${esc(p.name)}<br><span class="text-muted">${
        p.kind === 'teacher' ? esc(p.subject) + (p.level ? ' · ' + esc(p.level) : '') : 'راتب ' + fmt(this.salAt(p, this.settings.due_month)) + ' دج/شهر'}</span></td>
        <td>${fmt(due)}</td><td>${fmt(this.ppaid(p))}</td><td class="${rest > 0.5 ? 'neg' : ''}">${rest > 0.5 ? fmt(rest) : 'مسدّد'}</td></tr>`;
    };
    const head = '<thead><tr><th>الاسم</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th></tr></thead>';
    const T = this.teachers(), F = this.staffList();
    const fixedNow = this.fixedCost(this.settings.due_month);
    return `<div class="card"><h3>👩‍🏫 الأساتذة (${T.length})</h3><p class="text-muted">النسبة من رسوم المادة ${this.settings.calc_basis === 'due' ? 'المستحقة' : 'المدفوعة'}. اضغط على الاسم لعرض التفاصيل وتسجيل دفعة.</p>
      <div class="table-wrap"><table>${head}<tbody>${T.map(row).join('') || '<tr><td colspan="4" class="text-muted">لا يوجد أساتذة</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>🧑‍💼 الموظفون (${F.length})</h3>
      <div class="table-wrap"><table>${head}<tbody>${F.map(row).join('') || '<tr><td colspan="4" class="text-muted">لا يوجد موظفون</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>🏢 الإيجار</h3><p>الإيجار الشهري: <b>${fmt(this.rentAt(this.settings.due_month))}</b> دج &nbsp;·&nbsp; مجموع الثوابت لشهر ${MONTHS[this.settings.due_month - 1]} (إيجار + رواتب): <b>${fmt(fixedNow)}</b> دج</p></div>`;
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
    const body = `<div class="table-wrap"><table><thead><tr><th>الشهر</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="4" class="text-muted">لا مستحقات</td></tr>'}</tbody></table></div>
      <p class="text-muted" style="margin:.6rem 0">الدفعات: ${hist.map((w) => `${esc(w.paid_on)} (${MONTHS[w.period_month - 1]}): ${fmt(w.amount)}`).join(' · ') || 'لا توجد'}</p>
      <h4 style="margin:.8rem 0 .4rem">تسجيل دفعة جديدة</h4>` +
      this.monthSelect('period_month', this.settings.due_month, 'عن شهر') + this.field('amount', 'المبلغ (دج)', 'number', 'required min="1" step="1"') +
      this.field('paid_on', 'تاريخ الدفع', 'date', `value="${todayStr()}" required`);
    this.modal(p.name, body, async (f) => {
      const { error } = await supabase.from('wage_payments').insert({
        payee_id: id, period_month: Number(f.period_month), paid_on: f.paid_on, amount: Number(f.amount), recorded_by: this.userId
      });
      if (error) throw error;
    });
  }

  async toggleActive(id, active) {
    const { error } = await supabase.from('students').update({ is_active: active }).eq('id', id);
    if (error) alert(error.message); else this.switchSection('students');
  }

  addPayment() {
    const opts = this.students.filter((s) => s.is_active).map((s) =>
      `<option value="${s.id}">${esc(this.fullName(s))} — متبقٍّ ${fmt(this.balanceOf(s))}</option>`).join('');
    this.modal('تسجيل دفعة', `<div class="form-group"><label>الطالب</label><select class="form-control" name="student_id" required>${opts}</select></div>` +
      this.field('amount', 'المبلغ (دج)', 'number', 'required min="1" step="1"') +
      this.monthSelect('period_month', this.settings.due_month, 'عن شهر') +
      `<div class="form-group"><label>الطريقة</label><select class="form-control" name="payment_method"><option value="cash">نقداً</option><option value="check">صك</option><option value="transfer">تحويل</option></select></div>` +
      this.field('payment_date', 'تاريخ الاستلام', 'date', `value="${todayStr()}" required`) + this.field('receipt_number', 'رقم الوصل'),
    async (f) => {
      const { error } = await supabase.from('payments').insert({
        student_id: f.student_id, amount: Number(f.amount), payment_method: f.payment_method,
        payment_date: f.payment_date, period_month: Number(f.period_month),
        receipt_number: f.receipt_number.trim() || null, recorded_by: this.userId
      });
      if (error) throw error;
    });
  }

  addExpense() {
    this.modal('إضافة مصروف', this.field('category', 'البند', 'text', 'required') + this.field('description', 'الوصف') +
      this.field('amount', 'المبلغ (دج)', 'number', 'required min="1" step="1"') + this.field('expense_date', 'التاريخ', 'date', `value="${todayStr()}" required`),
    async (f) => {
      const { error } = await supabase.from('expenses').insert({
        category: f.category.trim(), description: f.description.trim() || null, amount: Number(f.amount),
        expense_date: f.expense_date, recorded_by: this.userId
      });
      if (error) throw error;
    });
  }

  setDueMonth() {
    this.modal('الشهر الحالي للحساب', this.monthSelect('due_month', this.settings.due_month, 'احسب المستحق حتى شهر'),
    async (f) => {
      const { error } = await supabase.from('finance_settings').update({ due_month: Number(f.due_month), updated_at: new Date().toISOString() }).eq('id', 1);
      if (error) throw error;
    });
  }

  changePassword() {
    this.modal('تغيير كلمة السر', this.field('pw', 'كلمة السر الجديدة', 'password', 'required autocomplete="new-password"') +
      this.field('pw2', 'تأكيد كلمة السر', 'password', 'required autocomplete="new-password"'),
    async (f) => {
      if (f.pw !== f.pw2) throw new Error('كلمتا السر غير متطابقتين');
      await authService.updatePassword(f.pw);
      alert('تم تغيير كلمة السر');
    });
  }

  async viewSecurityLogs() {
    const out = document.getElementById('settingsOut');
    const { data, error } = await supabase.from('security_logs').select('action,created_at')
      .eq('user_id', this.userId).order('created_at', { ascending: false }).limit(10);
    if (error) { out.innerHTML = `<div class="alert alert-danger">${esc(error.message)}</div>`; return; }
    out.innerHTML = `<div class="table-wrap"><table><thead><tr><th>الحدث</th><th>الوقت</th></tr></thead><tbody>${
      (data || []).map((l) => `<tr><td>${esc(l.action)}</td><td>${esc(new Date(l.created_at).toLocaleString('ar-DZ'))}</td></tr>`).join('') ||
      '<tr><td colspan="2" class="text-muted">لا أحداث</td></tr>'}</tbody></table></div>`;
  }
}

const dashboardService = new DashboardService();

function handleLogout() {
  if (confirm('هل تريد تسجيل الخروج؟')) authService.signOut();
}
function goToProfile() { dashboardService.switchSection('settings'); }
