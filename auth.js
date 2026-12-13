// ============================================
// نظام المصادقة - مدرسة النور الخاصة (MFA مدمج من Supabase)
// ============================================

class AuthService {
  constructor() {
    this.currentUser = null;
    this.currentRole = null;
  }

  validatePassword(password) {
    const requirements = {
      length: { regex: /.{8,}/, message: '8 أحرف على الأقل' },
      uppercase: { regex: /[A-Z]/, message: 'حرف كبير واحد على الأقل (A-Z)' },
      lowercase: { regex: /[a-z]/, message: 'حرف صغير واحد على الأقل (a-z)' },
      number: { regex: /[0-9]/, message: 'رقم واحد على الأقل (0-9)' },
      special: { regex: /[@$!%*?&]/, message: 'رمز خاص واحد على الأقل (@$!%*?&)' }
    };
    const errors = [];
    let strength = 0;
    for (const rule of Object.values(requirements)) {
      if (rule.regex.test(password)) strength++;
      else errors.push(rule.message);
    }
    return {
      valid: errors.length === 0,
      errors,
      strength,
      strengthLabel: strength <= 2 ? 'ضعيفة' : strength <= 4 ? 'متوسطة' : 'قوية'
    };
  }

  // جلب IP مع مهلة قصيرة حتى لا يتجمّد الدخول إذا كان الخدمة محجوبة
  async getUserIP() {
    if (this._ip) return this._ip;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const response = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
      clearTimeout(timer);
      this._ip = (await response.json()).ip || 'unknown';
    } catch (error) {
      this._ip = 'unknown';
    }
    return this._ip;
  }

  async callRateLimit(ip, email, action) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/rate-limit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({ ip, email, action }),
        signal: ctrl.signal
      });
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async checkRateLimit(ip, email) {
    try {
      return await this.callRateLimit(ip, email, 'check');
    } catch (error) {
      console.error('Rate limit check failed:', error);
      return { allowed: true, remainingAttempts: 5 };
    }
  }

  async recordFailedAttempt(ip, email) {
    try { await this.callRateLimit(ip, email, 'record'); }
    catch (error) { console.error('Failed to record attempt:', error); }
  }

  async logSecurityEvent(action, details = {}) {
    try {
      const ip = await this.getUserIP();
      await supabase.from('security_logs').insert({
        user_id: this.currentUser?.id || null,
        action,
        ip_address: ip,
        user_agent: navigator.userAgent,
        details
      });
    } catch (error) {
      console.error('Failed to log security event:', error);
    }
  }

  async signUp(email, password) {
    const validation = this.validatePassword(password);
    if (!validation.valid) {
      throw new Error('كلمة السر لا تفي بالمتطلبات: ' + validation.errors.join(', '));
    }
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      await this.logSecurityEvent('SIGNUP_FAILED', { email, error: error.message });
      throw error;
    }
    await this.logSecurityEvent('SIGNUP_SUCCESS', { email });
    return data;
  }

  async signIn(email, password) {
    const ip = await this.getUserIP();
    const rateCheck = await this.checkRateLimit(ip, email);
    if (!rateCheck.allowed) throw new Error(rateCheck.message);

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      await this.recordFailedAttempt(ip, email);
      await this.logSecurityEvent('LOGIN_FAILED', { email });
      const remaining = Math.max(0, (rateCheck.remainingAttempts ?? 5) - 1);
      throw new Error(`بيانات الدخول غير صحيحة. المحاولات المتبقية: ${remaining}`);
    }

    this.currentUser = data.user;
    await this.loadUserRole();
    await this.logSecurityEvent('LOGIN_SUCCESS', { email });

    // هل يحتاج الحساب لخطوة MFA إضافية؟
    if (await this.needsMFA()) {
      return { requires2FA: true, userId: data.user.id };
    }
    return { success: true, user: data.user };
  }

  async loadUserRole() {
    if (!this.currentUser) return null;
    const { data, error } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', this.currentUser.id)
      .order('role')
      .limit(1);
    if (error || !data || data.length === 0) {
      this.currentRole = null;
      return null;
    }
    this.currentRole = data[0].role;
    return this.currentRole;
  }

  // ---------------- MFA المدمج ----------------

  // true إذا كان للمستخدم عامل مفعّل والجلسة ما زالت aal1
  async needsMFA() {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) return false;
    return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
  }

  // التحقق من الرمز أثناء تسجيل الدخول
  async verifyMFA(code) {
    const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
    if (fErr) throw fErr;
    const factor = factors.totp[0];
    if (!factor) throw new Error('لا يوجد عامل تحقق مفعّل لهذا الحساب');

    const { error } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code
    });
    if (error) {
      await this.logSecurityEvent('2FA_FAILED', {});
      throw new Error('رمز التحقق غير صحيح');
    }
    await this.logSecurityEvent('2FA_SUCCESS', {});
    return true;
  }

  // حالة MFA للحساب الحالي
  async getMFAStatus() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    const verified = data.totp[0] || null; // totp يحوي المفعّلة فقط
    return { enabled: !!verified, factorId: verified ? verified.id : null };
  }

  // بدء التفعيل: يرجع QR والسر
  async enrollMFA() {
    const { data: all } = await supabase.auth.mfa.listFactors();
    // إزالة المحاولات غير المكتملة السابقة
    for (const f of (all?.all || [])) {
      if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'authenticator-' + Date.now()
    });
    if (error) throw error;
    return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
  }

  // إكمال التفعيل بإدخال أول رمز
  async confirmEnrollMFA(factorId, code) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) throw new Error('رمز التحقق غير صحيح');
    await this.logSecurityEvent('2FA_ENABLED', {});
    return true;
  }

  // تعطيل MFA (يتطلب جلسة aal2)
  async disableMFA(factorId) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) throw new Error('تعذّر التعطيل. تأكد من إدخال رمز التحقق في هذه الجلسة.');
    await this.logSecurityEvent('2FA_DISABLED', {});
    return true;
  }

  // ---------------- كلمة السر والجلسة ----------------

  async resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + APP_CONFIG.resetPasswordPage
    });
    if (error) {
      await this.logSecurityEvent('PASSWORD_RESET_FAILED', { email });
      throw error;
    }
    await this.logSecurityEvent('PASSWORD_RESET_REQUESTED', { email });
    return true;
  }

  async updatePassword(newPassword) {
    const validation = this.validatePassword(newPassword);
    if (!validation.valid) {
      throw new Error('كلمة السر لا تفي بالمتطلبات: ' + validation.errors.join(', '));
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      await this.logSecurityEvent('PASSWORD_UPDATE_FAILED', {});
      throw error;
    }
    await this.logSecurityEvent('PASSWORD_UPDATED', {});
    return true;
  }

  async signOut() {
    try {
      await this.logSecurityEvent('LOGOUT', {});
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Sign out error:', error);
    }
    this.currentUser = null;
    this.currentRole = null;
    sessionStorage.clear();
    window.location.href = APP_CONFIG.loginPage;
  }

  async checkSession() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        window.location.href = APP_CONFIG.loginPage;
        return null;
      }
      this.currentUser = session.user;
      await this.loadUserRole();
      return session;
    } catch (error) {
      window.location.href = APP_CONFIG.loginPage;
      return null;
    }
  }

  getCurrentUser() { return this.currentUser; }
  getCurrentRole() { return this.currentRole; }
  hasPermission(requiredRole) { return this.currentRole === requiredRole; }
}

const authService = new AuthService();
