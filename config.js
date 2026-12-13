// ============================================
// ملف التهيئة - مدرسة النور الخاصة
// ============================================

const SUPABASE_URL = 'https://yixaridavvddkqqrcbjb.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlpeGFyaWRhdnZkZGtxcXJjYmpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4MDY2MTIsImV4cCI6MjExMjM4MjYxMn0.jTvB-gEM420PdYBBkhjw7gxES_DQKc9TaAvZfTuwACU';

// المسار الأساسي للموقع (يعمل في جذر الموقع أو داخل مجلد فرعي مثل /school)
const APP_BASE = window.location.pathname.replace(/\/ui\/[^\/]*$/, '');

const APP_CONFIG = {
  name: 'مدرسة النور الخاصة',
  version: '2026-12-13.1',
  loginPage: APP_BASE + '/ui/login.html',
  dashboardPage: APP_BASE + '/ui/dashboard.html',
  resetPasswordPage: APP_BASE + '/ui/reset-password.html'
};

const SECURITY_CONFIG = {
  passwordMinLength: 8,
  maxLoginAttempts: 5,
  lockoutDuration: 15 * 60 * 1000,
  csrfTokenName: 'csrf_token'
};

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function validateConfig() {
  if (SUPABASE_URL.includes('YOUR_PROJECT') || SUPABASE_ANON_KEY.includes('YOUR_ANON_KEY')) {
    console.error('❌ يرجى تحديث إعدادات Supabase في ملف التهيئة');
    return false;
  }
  return true;
}
