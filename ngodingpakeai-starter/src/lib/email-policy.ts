const GMAIL = /^[^\s@]+@gmail\.com$/i;
const DEMO = /^[^\s@]+@hadirku\.demo$/i;

export function isGmailAddress(email: string) {
  return GMAIL.test(email.trim());
}

// Pendaftaran publik wajib Gmail. Domain demo hanya untuk akun lokal yang
// sudah dibuat sebelumnya, bukan untuk form daftar.
export function isAllowedSignupEmail(email: string) {
  const value = email.trim().toLowerCase();
  return GMAIL.test(value) || DEMO.test(value);
}

export const GMAIL_SIGNUP_MESSAGE =
  "Daftar dengan email Gmail, contoh nama@gmail.com.";
