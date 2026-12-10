import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, positions, user } from "@/db/schema";
import {
  nextRoleString,
  resolveAppAccess,
  roleAccess,
  splitRoles,
  type AppAccess,
} from "@/lib/account-access";
import { notifyUserInBackground } from "@/services/notifications.service";

type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type AccessChange = {
  userId: string;
  access: AppAccess;
};

const COPY: Record<AppAccess, { title: string; body: string }> = {
  hod: {
    title: "Akses akun menjadi HOD",
    body: "HRD mengubah akses Anda menjadi HOD. Menu manajemen (jadwal, persetujuan, training, dan laporan) terbuka, dan absensi tidak wajib di dalam radius lokasi.",
  },
  marketing: {
    title: "Akses akun menjadi Marketing",
    body: "HRD mengubah akses Anda menjadi tim Marketing. Absensi cukup foto, tanpa wajib berada di radius lokasi.",
  },
  user: {
    title: "Akses akun kembali menjadi karyawan",
    body: "Akses aplikasi Anda kembali seperti karyawan biasa. Absensi mengikuti lokasi kerja.",
  },
};

export function announceAccessChange(change: AccessChange) {
  const copy = COPY[change.access];
  notifyUserInBackground(change.userId, {
    event: "account-access",
    type: "account",
    title: copy.title,
    body: copy.body,
  });
}

export function announceAccessChanges(changes: AccessChange[]) {
  for (const change of changes) announceAccessChange(change);
}

// Selaraskan user.role dengan jabatan, departemen, dan status kepala divisi.
// Dipanggil di dalam transaksi yang sama dengan perubahan datanya.
export async function syncAccountAccess(
  userId: string,
  executor?: Executor,
): Promise<AccessChange | null> {
  if (!executor) {
    return db.transaction((tx) => syncAccountAccess(userId, tx));
  }

  const [account] = await executor
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!account) return null;
  // HRD dan admin tetap di dashboard. Jangan menimpa mereka dengan akses
  // karyawan, HOD, atau marketing.
  const currentRoles = splitRoles(account.role);
  if (currentRoles.some((role) => role === "hrd" || role === "admin")) {
    const cleaned = currentRoles
      .filter((role) => role !== "user" && role !== "hod" && role !== "marketing")
      .join(",");
    if (cleaned && cleaned !== account.role) {
      await executor
        .update(user)
        .set({ role: cleaned })
        .where(eq(user.id, userId));
    }
    return null;
  }

  const [profile] = await executor
    .select({
      positionName: positions.name,
      departmentName: departments.name,
      departmentCode: departments.code,
    })
    .from(employees)
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(eq(employees.userId, userId))
    .limit(1);

  const [managed] = await executor
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.managerUserId, userId))
    .limit(1);

  const access = resolveAppAccess({
    positionName: profile?.positionName,
    departmentName: profile?.departmentName,
    departmentCode: profile?.departmentCode,
    managesDepartment: Boolean(managed),
  });
  const next = nextRoleString(account.role, access);
  const stored = account.role && account.role.length > 0 ? account.role : "user";
  if (stored !== next) {
    await executor.update(user).set({ role: next }).where(eq(user.id, userId));
  }
  if (roleAccess(account.role) === access) return null;
  return { userId, access };
}
