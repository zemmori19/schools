// تسجيل Service Worker مع تحديث تلقائي: يفحص عند فتح الصفحة، وعند العودة إليها، وكل 30 دقيقة
(function () {
  if (!('serviceWorker' in navigator)) return;
  var reloading = false, pending = false;
  var hadController = !!navigator.serviceWorker.controller; // أول تثبيت لا يحتاج إعادة تحميل

  function typing() {
    var a = document.activeElement;
    return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
  }
  function reload() {
    if (reloading) return;
    if (document.visibilityState !== 'visible' || typing()) { pending = true; return; } // لا نقاطعك أثناء الكتابة
    reloading = true;
    location.reload();
  }

  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (hadController) reload();
    hadController = true;
  });

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      var check = function () { reg.update().catch(function () {}); };
      check();
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') { check(); if (pending) { pending = false; reload(); } }
      });
      window.addEventListener('focusout', function () { if (pending) setTimeout(function () { pending = false; reload(); }, 500); });
    }).catch(function () {});
  });
})();
