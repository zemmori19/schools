// ============================================
// خدمات الأمان - مدرسة النور الخاصة
// ============================================

class SecurityService {
  constructor() {
    this.encryptionKey = null;
  }

  async initEncryption() {
    try {
      const storedKey = sessionStorage.getItem('encryption_key');
      if (storedKey) {
        this.encryptionKey = await window.crypto.subtle.importKey(
          'jwk', JSON.parse(storedKey), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
        );
      } else {
        this.encryptionKey = await window.crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
        );
        const exported = await window.crypto.subtle.exportKey('jwk', this.encryptionKey);
        sessionStorage.setItem('encryption_key', JSON.stringify(exported));
      }
      return true;
    } catch (error) {
      console.error('فشل تهيئة التشفير:', error);
      return false;
    }
  }

  async encrypt(text) {
    if (!this.encryptionKey) await this.initEncryption();
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, this.encryptionKey, new TextEncoder().encode(text)
    );
    return { iv: Array.from(iv), data: Array.from(new Uint8Array(encrypted)) };
  }

  async decrypt(encryptedData) {
    if (!this.encryptionKey) await this.initEncryption();
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(encryptedData.iv) },
      this.encryptionKey,
      new Uint8Array(encryptedData.data)
    );
    return new TextDecoder().decode(decrypted);
  }

  // تعقيم المدخلات لمنع XSS
  sanitizeInput(input) {
    const div = document.createElement('div');
    div.textContent = input;
    return div.innerHTML;
  }

  generateCSRFToken() {
    const array = new Uint8Array(32);
    window.crypto.getRandomValues(array);
    return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  setCSRFToken() {
    const token = this.generateCSRFToken();
    sessionStorage.setItem(SECURITY_CONFIG.csrfTokenName, token);
    return token;
  }

  getCSRFToken() {
    return sessionStorage.getItem(SECURITY_CONFIG.csrfTokenName);
  }
}

const securityService = new SecurityService();
