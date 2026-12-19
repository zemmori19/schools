// الوضع الليلي: يتبع إعداد الجهاز افتراضياً، ويحفظ اختيارك
(function () {
  var KEY = 'theme', root = document.documentElement, btn;
  function sys() { return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    root.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0b1220' : '#1f3a8a');
    if (btn) btn.textContent = t === 'dark' ? '☀️' : '🌙';
  }
  apply(saved() || sys());
  window.toggleTheme = function () {
    var t = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, t); } catch (e) { /* التخزين غير متاح */ }
    apply(t);
    if (window.dashboardService && dashboardService.section === 'reports') dashboardService.switchSection('reports');
  };
  document.addEventListener('DOMContentLoaded', function () {
    btn = document.createElement('button');
    btn.id = 'themeBtn'; btn.type = 'button';
    btn.setAttribute('aria-label', 'تبديل الوضع الليلي');
    btn.onclick = window.toggleTheme;
    document.body.appendChild(btn);
    apply(root.getAttribute('data-theme'));
  });
})();
