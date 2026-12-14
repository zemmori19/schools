// ============================================
// لوحة التحكم المالي - مدرسة النور الخاصة
// تعمل مع جداول: students, payments, expenses, student_attendance
// ============================================

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => new Date().toISOString().slice(0, 10);

class DashboardService {
  constructor() {
    this.userRole = null;
    this.students = [];
    this.payments = [];
    this.expenses = [];
    this.section = 'home';
  }

  // ---------- صلاحيات الواجهة (الحماية الفعلية في RLS) ----------
  can(action) {
    const r = this.userRole;
    if (action === 'write') return r === 'admin' || r === 'accountant';
    if (action === 'attendance') return !!r;
    if (action === 'delete') return r === 'admin';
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

  // ---------- البيانات ----------
  async loadData() {
    const [s, p, e] = await Promise.all([
      supabase.from('students').select('*').order('created_at', { ascending: false }),
      supabase.from('payments').select('*').order('payment_date', { ascending: false }),
      supabase.from('expenses').select('*').order('expense_date', { ascending: false })
    ]);
    if (s.error) throw s.error;
    if (p.error) throw p.error;
    // المصاريف متاحة للمدير والمحاسب فقط
    this.students = s.data || [];
    this.payments = p.data || [];
    this.expenses = e.error ? [] : (e.data || []);
  }

  paidBy(studentId) {
    return this.payments.filter((p) => p.student_id === studentId).reduce((a, p) => a + Number(p.amount), 0);
  }
  balanceOf(st) {
    return Number(st.registration_fee || 0) + Number(st.tuition_fee || 0) - this.paidBy(st.id);
  }
  studentName(id) {
    const s = this.students.find((x) => x.id === id);
    return s ? `${s.first_name} ${s.last_name}` : '—';
  }

  // ---------- التنقل ----------
  async switchSection(section) {
    this.section = section;
    document.querySelectorAll('.sidebar-link').forEach((l) =>
      l.classList.toggle('active', l.dataset.section === section));
    const titles = { home: 'الرئيسية', students: 'إدارة الطلاب', payments: 'إدارة الدفعات', debts: 'الديون والمتأخرات',
      attendance: 'الحضور والغياب', expenses: 'إدارة المصاريف', notifications: 'تذكيرات واتساب',
      reports: 'التقارير المالية', settings: 'الإعدادات' };
    document.getElementById('pageTitle').textContent = titles[section] || 'لوحة التحكم';
    const area = document.getElementById('dashboardContent');
    area.innerHTML = '<div class="alert alert-info">جارٍ التحميل…</div>';
    try {
      if (section !== 'settings') await this.loadData();
      area.innerHTML = this['render_' + section]();
      this.after(section);
    } catch (error) {
      this.showError('تعذّر تحميل البيانات: ' + error.message);
    }
  }

  after(section) {
    if (section === 'attendance') this.loadAttendance(document.getElementById('attDate').value);
  }

  // ---------- الأقسام ----------
  render_home() {
    const act = this.students.filter((s) => s.is_active);
    const month = todayStr().slice(0, 7);
    const collected = this.payments.filter((p) => String(p.payment_date).startsWith(month))
      .reduce((a, p) => a + Number(p.amount), 0);
    const bal = act.map((s) => this.balanceOf(s));
    const unpaid = bal.filter((b) => b > 0).reduce((a, b) => a + b, 0);
    const late = bal.filter((b) => b > 0).length;
    const cards = [
      ['👨‍🎓', 'الطلاب المسجلون', act.length, 'blue'],
      ['💰', 'المحصّل هذا الشهر', fmt(collected) + ' دج', 'green'],
      ['⏳', 'المستحقات غير المدفوعة', fmt(unpaid) + ' دج', 'orange'],
      ['📋', 'عدد الطلاب المتأخرين', late, 'red']
    ];
    return `<div class="stats-grid">${cards.map(([i, l, v, c]) =>
      `<div class="stat-card stat-${c}"><div class="stat-icon">${i}</div><div class="stat-content"><div class="stat-value">${v}</div><div class="stat-label">${l}</div></div></div>`
    ).join('')}</div>
    ${act.length === 0 ? '<div class="card"><p class="text-muted">لا يوجد طلاب بعد. ابدأ من قسم «الطلاب» ← إضافة طالب جديد.</p></div>' : ''}`;
  }

  render_students() {
    const rows = this.students.map((s) => `<tr class="${s.is_active ? '' : 'muted'}">
      <td>${esc(s.first_name)} ${esc(s.last_name)}</td><td>${esc(s.class_level)}</td>
      <td>${esc(s.guardian_name)}<br><span class="text-muted">${esc(s.guardian_phone)}</span></td>
      <td>${fmt(Number(s.registration_fee) + Number(s.tuition_fee))}</td>
      <td>${fmt(this.paidBy(s.id))}</td>
      <td class="${this.balanceOf(s) > 0 ? 'neg' : ''}">${fmt(this.balanceOf(s))}</td>
      <td>${this.can('write') ? `<button class="btn-sm" onclick="dashboardService.toggleActive('${s.id}',${!s.is_active})">${s.is_active ? 'إيقاف' : 'تفعيل'}</button>` : ''}</td></tr>`).join('');
    return `<div class="card"><div class="section-header"><h3>👨‍🎓 الطلاب (${this.students.length})</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addStudent()">+ إضافة طالب</button>' : ''}</div>
      <div class="table-wrap"><table><thead><tr><th>الاسم</th><th>المستوى</th><th>الولي</th><th>الرسوم</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" class="text-muted">لا يوجد طلاب</td></tr>'}</tbody></table></div></div>`;
  }

  render_payments() {
    const rows = this.payments.slice(0, 100).map((p) => `<tr><td>${esc(p.payment_date)}</td><td>${esc(this.studentName(p.student_id))}</td>
      <td>${fmt(p.amount)}</td><td>${({ cash: 'نقداً', check: 'صك', transfer: 'تحويل' })[p.payment_method] || ''}</td><td>${esc(p.receipt_number)}</td></tr>`).join('');
    return `<div class="card"><div class="section-header"><h3>💰 آخر الدفعات</h3>
      ${this.can('write') ? '<button class="btn btn-primary" onclick="dashboardService.addPayment()">+ تسجيل دفعة</button>' : ''}</div>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الطالب</th><th>المبلغ</th><th>الطريقة</th><th>الوصل</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="text-muted">لا توجد دفعات</td></tr>'}</tbody></table></div></div>`;
  }

  debtors() {
    return this.students.filter((s) => s.is_active).map((s) => ({ s, b: this.balanceOf(s) }))
      .filter((x) => x.b > 0).sort((a, b) => b.b - a.b);
  }

  render_debts() {
    const d = this.debtors();
    const total = d.reduce((a, x) => a + x.b, 0);
    const rows = d.map(({ s, b }) => `<tr><td>${esc(s.first_name)} ${esc(s.last_name)}</td><td>${esc(s.guardian_phone)}</td><td class="neg">${fmt(b)}</td></tr>`).join('');
    return `<div class="card"><h3>📋 المتأخرات: ${fmt(total)} دج (${d.length} طالب)</h3>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>هاتف الولي</th><th>المتبقي (دج)</th></tr></thead>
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
    body.innerHTML = this.students.filter((s) => s.is_active).map((s) => `<tr><td>${esc(s.first_name)} ${esc(s.last_name)}</td>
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
    const rows = this.expenses.slice(0, 100).map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}</td><td>${fmt(e.amount)}</td></tr>`).join('');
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
    const d = this.debtors();
    const rows = d.map(({ s, b }) => {
      const text = `السلام عليكم ${s.guardian_name}، نذكّركم بأن المبلغ المتبقي على التلميذ ${s.first_name} ${s.last_name} هو ${fmt(b)} دج. شكراً لتعاونكم. مدرسة النور الخاصة`;
      return `<tr><td>${esc(s.first_name)} ${esc(s.last_name)}</td><td>${fmt(b)}</td>
        <td><a class="btn-sm" target="_blank" rel="noopener" href="${esc(this.waLink(s.guardian_phone, text))}">📤 إرسال واتساب</a></td></tr>`;
    }).join('');
    return `<div class="card"><h3>📱 تذكير الأولياء بالمتأخرات</h3>
      <p class="text-muted">يفتح الزر تطبيق واتساب بنص جاهز، وأنت من يضغط «إرسال» لكل ولي.</p>
      <div class="table-wrap"><table><thead><tr><th>الطالب</th><th>المتبقي</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="text-muted">لا توجد متأخرات</td></tr>'}</tbody></table></div></div>`;
  }

  render_reports() {
    const months = [];
    const d = new Date();
    for (let i = 0; i < 6; i++) { months.push(new Date(d.getFullYear(), d.getMonth() - i, 1).toISOString().slice(0, 7)); }
    const sum = (arr, key, m, dk) => arr.filter((x) => String(x[dk]).startsWith(m)).reduce((a, x) => a + Number(x[key]), 0);
    const rows = months.map((m) => {
      const inc = sum(this.payments, 'amount', m, 'payment_date');
      const out = sum(this.expenses, 'amount', m, 'expense_date');
      return `<tr><td>${m}</td><td>${fmt(inc)}</td><td>${fmt(out)}</td><td class="${inc - out < 0 ? 'neg' : ''}">${fmt(inc - out)}</td></tr>`;
    }).join('');
    return `<div class="card"><h3>📈 آخر 6 أشهر (دج)</h3><div class="table-wrap"><table>
      <thead><tr><th>الشهر</th><th>المحصّل</th><th>المصاريف</th><th>الصافي</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  render_settings() {
    return `<div class="card"><h3>⚙️ الإعدادات</h3>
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
      const fd = Object.fromEntries(new FormData(e.target).entries());
      try { await onSubmit(fd); this.closeModal(); await this.switchSection(this.section); }
      catch (err) { const el = document.getElementById('mErr'); el.textContent = err.message; el.style.display = 'block'; }
    });
  }
  closeModal() { document.getElementById('modal').innerHTML = ''; }
  field(name, label, type = 'text', extra = '') {
    return `<div class="form-group"><label>${label}</label><input class="form-control" name="${name}" type="${type}" ${extra}></div>`;
  }

  addStudent() {
    this.modal('إضافة طالب', [
      this.field('first_name', 'الاسم', 'text', 'required'), this.field('last_name', 'اللقب', 'text', 'required'),
      this.field('class_level', 'المستوى'), this.field('guardian_name', 'اسم الولي', 'text', 'required'),
      this.field('guardian_phone', 'هاتف الولي', 'tel', 'required'),
      this.field('registration_fee', 'رسوم التسجيل (دج)', 'number', 'min="0" step="1" value="0"'),
      this.field('tuition_fee', 'رسوم التمدرس (دج)', 'number', 'min="0" step="1" value="0"'),
      `<div class="form-group"><label>نظام الدفع</label><select class="form-control" name="payment_plan">
        <option value="monthly">شهري</option><option value="quarterly">فصلي</option><option value="yearly">سنوي</option><option value="full">دفعة واحدة</option></select></div>`
    ].join(''), async (f) => {
      const { error } = await supabase.from('students').insert({
        first_name: f.first_name.trim(), last_name: f.last_name.trim(), class_level: f.class_level.trim() || null,
        guardian_name: f.guardian_name.trim(), guardian_phone: f.guardian_phone.trim(),
        registration_fee: Number(f.registration_fee) || 0, tuition_fee: Number(f.tuition_fee) || 0, payment_plan: f.payment_plan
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
      `<option value="${s.id}">${esc(s.first_name)} ${esc(s.last_name)} — متبقٍّ ${fmt(this.balanceOf(s))}</option>`).join('');
    this.modal('تسجيل دفعة', `<div class="form-group"><label>الطالب</label><select class="form-control" name="student_id" required>${opts}</select></div>` +
      this.field('amount', 'المبلغ (دج)', 'number', 'required min="1" step="1"') +
      `<div class="form-group"><label>الطريقة</label><select class="form-control" name="payment_method"><option value="cash">نقداً</option><option value="check">صك</option><option value="transfer">تحويل</option></select></div>` +
      this.field('payment_date', 'التاريخ', 'date', `value="${todayStr()}" required`) + this.field('receipt_number', 'رقم الوصل'),
    async (f) => {
      const { error } = await supabase.from('payments').insert({
        student_id: f.student_id, amount: Number(f.amount), payment_method: f.payment_method,
        payment_date: f.payment_date, receipt_number: f.receipt_number.trim() || null, recorded_by: this.userId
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
