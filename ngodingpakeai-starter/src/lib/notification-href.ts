const ADMIN_REQUEST = "/admin/jadwal?tab=request";
const ADMIN_SCHEDULE = "/admin/jadwal";
const ADMIN_PAYROLL = "/admin/penggajian";
const ADMIN_TRAINING = "/admin/training";
const ADMIN_EMPLOYEES = "/admin/karyawan";
const APP_REQUESTS = "/app/attendant";
const APP_SCHEDULE = "/app/jadwal";
const APP_HISTORY = "/app/riwayat";
const APP_TRAINING = "/app/training";
const APP_HOME = "/app";

const has = (roles: string[], role: string) => roles.includes(role);

// Hanya jalur yang benar-benar ada di aplikasi. Notifikasi tanpa halaman
// (apresiasi, sistem, akses akun, gaji untuk karyawan, lokasi palsu)
// mengembalikan null supaya daftar tidak mengarahkan ke mana pun.
export function notificationHref(input: {
  type: string;
  title: string;
  body?: string;
  roles: string[];
}) {
  const roles = input.roles;
  const isAdmin = has(roles, "hrd") || has(roles, "admin");
  const isManager = isAdmin || has(roles, "hod");
  const isEmployee =
    has(roles, "user") || has(roles, "marketing") || has(roles, "hod");
  const text = `${input.title} ${input.body ?? ""}`;
  const waiting = /menunggu|perlu ditinjau|perlu diputuskan/i.test(text);

  if (
    input.type === "request" ||
    input.type === "request-approved" ||
    input.type === "request-rejected"
  ) {
    if (waiting && isManager) return ADMIN_REQUEST;
    if (!waiting && isEmployee && !isAdmin) return APP_REQUESTS;
    return null;
  }

  if (input.type === "schedule") {
    const team = /\btim\b/i.test(input.title);
    if (team && isManager) return ADMIN_SCHEDULE;
    if (!team && isEmployee && !isAdmin) return APP_SCHEDULE;
    if (isAdmin) return ADMIN_SCHEDULE;
    if (isEmployee) return APP_SCHEDULE;
    return null;
  }

  if (input.type === "payroll") {
    return isAdmin ? ADMIN_PAYROLL : null;
  }

  if (input.type === "training") {
    const personal = /terdaftar|\banda\b/i.test(text);
    if (personal && isEmployee && !isAdmin) return APP_TRAINING;
    if (isManager) return ADMIN_TRAINING;
    if (isEmployee) return APP_TRAINING;
    return null;
  }

  if (input.type === "employee") {
    const pending = /menunggu|karyawan baru/i.test(text);
    if (pending && isManager) return ADMIN_EMPLOYEES;
    if (!pending && isEmployee && !isAdmin) return APP_HOME;
    if (isAdmin) return ADMIN_EMPLOYEES;
    return null;
  }

  if (input.type === "reminder") {
    return isEmployee && !isAdmin ? APP_HOME : null;
  }

  if (input.type === "attendance") {
    if (/palsu|tidak asli/i.test(text)) return null;
    return isEmployee && !isAdmin ? APP_HISTORY : null;
  }

  return null;
}
