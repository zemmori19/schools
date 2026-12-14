// ============================================
// ملف التهيئة - مدرسة النور الخاصة
// ============================================

const SUPABASE_URL = 'https://yixaridavvddkqqrcbjb.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlpeGFyaWRhdnZkZGtxcXJjYmpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4MDY2MTIsImV4cCI6MjExMjM4MjYxMn0.jTvB-gEM420PdYBBkhjw7gxES_DQKc9TaAvZfTuwACU';

// مجلد الموقع الحالي (يعمل في جذر الموقع أو داخل مجلد فرعي)
// إعدادات تطبيق تسيير المدرسة (index.html) — لا تحذف هذا السطر
window.CFG = { url: SUPABASE_URL, key: SUPABASE_ANON_KEY };

const APP_BASE = window.location.pathname.replace(/\/[^\/]*$/, '');

const APP_CONFIG = {
  name: 'مدرسة النور الخاصة',
  version: '2026-12-14.1',
  loginPage: APP_BASE + '/login.html',
  dashboardPage: APP_BASE + '/index.html',
  securityPage: APP_BASE + '/dashboard.html',
  resetPasswordPage: APP_BASE + '/reset-password.html'
};

const SECURITY_CONFIG = {
  passwordMinLength: 8,
  maxLoginAttempts: 5,
  lockoutDuration: 15 * 60 * 1000,
  csrfTokenName: 'csrf_token'
};

// ملاحظة: مكتبة Supabase من CDN تعرّف متغيراً عاماً باسم supabase، لذلك نستعمل var
// (وليس const) حتى لا يحدث خطأ "Identifier 'supabase' has already been declared".
var supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function validateConfig() {
  if (SUPABASE_URL.includes('YOUR_PROJECT') || SUPABASE_ANON_KEY.includes('YOUR_ANON_KEY')) {
    console.error('❌ يرجى تحديث إعدادات Supabase في ملف التهيئة');
    return false;
  }
  return true;
}
