// Akses aplikasi karyawan diturunkan dari data yang diubah HRD, bukan dari
// form role terpisah. HOD dan Marketing menggantikan akses karyawan biasa.

export type AppAccess = "user" | "hod" | "marketing";

const APP_ACCESS_ROLES = new Set<AppAccess>(["user", "hod", "marketing"]);

export const splitRoles = (role: string | null | undefined) =>
  (role ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);

const isHodTitle = (name: string | null | undefined) =>
  Boolean(name && /\b(hod|head|kepala)\b/i.test(name));

const isMarketingLabel = (value: string | null | undefined) =>
  Boolean(value && /\bmarketing\b/i.test(value));

export function resolveAppAccess(input: {
  positionName?: string | null;
  departmentName?: string | null;
  departmentCode?: string | null;
  managesDepartment: boolean;
}): AppAccess {
  if (input.managesDepartment || isHodTitle(input.positionName)) return "hod";
  if (
    isMarketingLabel(input.positionName) ||
    isMarketingLabel(input.departmentName) ||
    input.departmentCode?.toUpperCase() === "MKT"
  ) {
    return "marketing";
  }
  return "user";
}

// Akses yang sedang dipakai akun. Role hrd/admin tidak dihitung di sini.
export function roleAccess(role: string | null | undefined): AppAccess {
  const names = splitRoles(role);
  if (names.includes("hod")) return "hod";
  if (names.includes("marketing")) return "marketing";
  return "user";
}

// Label daftar karyawan. HRD/admin ditampilkan apa adanya.
export function displayedAccess(
  role: string | null | undefined,
): AppAccess | "hrd" {
  const names = splitRoles(role);
  if (names.includes("admin") || names.includes("hrd")) return "hrd";
  return roleAccess(role);
}

// Role hrd/admin dipertahankan. user, hod, dan marketing saling menggantikan.
export function nextRoleString(
  role: string | null | undefined,
  access: AppAccess,
) {
  const preserved = splitRoles(role).filter(
    (name) => !APP_ACCESS_ROLES.has(name as AppAccess),
  );
  const next = access === "user" ? preserved : [...preserved, access];
  return (next.length ? next : ["user"]).join(",");
}
