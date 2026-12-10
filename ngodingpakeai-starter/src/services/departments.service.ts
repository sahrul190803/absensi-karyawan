import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees } from "@/db/schema";
import { ApiError } from "@/lib/api";
import {
  announceAccessChanges,
  syncAccountAccess,
  type AccessChange,
} from "@/services/account-access.service";
import type { ListQueryInput } from "@/validators/common";
import type {
  CreateDepartmentInput,
  UpdateDepartmentInput,
} from "@/validators/departments";

const fields = {
  id: departments.id,
  code: departments.code,
  name: departments.name,
  managerUserId: departments.managerUserId,
  active: departments.active,
  createdAt: departments.createdAt,
  updatedAt: departments.updatedAt,
};

// Kepala divisi harus akun karyawan terdaftar, supaya penunjukan lewat API
// tidak bisa memberi role HOD ke user id sembarangan.
const requireEmployeeAccount = async (managerUserId: string) => {
  const [row] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(eq(employees.userId, managerUserId))
    .limit(1);
  if (!row)
    throw new ApiError(
      422,
      "MANAGER_NOT_EMPLOYEE",
      "Kepala divisi harus akun karyawan yang sudah terdaftar.",
    );
};

// Cross-account reads and writes. Only call behind a permission check.
export async function listAnyDepartments({ limit, offset }: ListQueryInput) {
  const rows = await db
    .select(fields)
    .from(departments)
    .orderBy(asc(departments.name))
    .limit(limit + 1)
    .offset(offset);
  return {
    data: rows.slice(0, limit),
    meta: { limit, offset, hasMore: rows.length > limit },
  };
}

// Kode dibuat otomatis dari nama saat form tidak mengisinya (mis. pembuatan
// cepat departemen langsung dari form tambah karyawan).
const slugifyCode = (name: string) => {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (base || "DEPT").slice(0, 14);
};

const uniqueDepartmentCode = async (name: string) => {
  const base = slugifyCode(name);
  let candidate = base;
  let suffix = 2;
  for (;;) {
    const [existing] = await db
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.code, candidate))
      .limit(1);
    if (!existing) return candidate;
    const suffixText = `-${suffix}`;
    candidate = `${base.slice(0, 20 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
};

export async function createAnyDepartment(input: CreateDepartmentInput) {
  const code = input.code?.trim()
    ? input.code
    : await uniqueDepartmentCode(input.name);
  const managerUserId = input.managerUserId?.trim() || null;
  if (managerUserId) await requireEmployeeAccount(managerUserId);
  const changes: AccessChange[] = [];
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(departments)
      .values({ ...input, code, managerUserId })
      .returning(fields);
    if (managerUserId) {
      const change = await syncAccountAccess(managerUserId, tx);
      if (change) changes.push(change);
    }
    return created;
  });
  announceAccessChanges(changes);
  return row;
}

export async function updateAnyDepartment(
  id: string,
  input: UpdateDepartmentInput,
) {
  const managerChanged = Object.hasOwn(input, "managerUserId");
  const managerUserId = managerChanged
    ? input.managerUserId?.trim() || null
    : undefined;
  if (managerUserId) await requireEmployeeAccount(managerUserId);

  const changes: AccessChange[] = [];
  const row = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ managerUserId: departments.managerUserId })
      .from(departments)
      .where(eq(departments.id, id))
      .limit(1);
    if (!existing) return undefined;

    const [updated] = await tx
      .update(departments)
      .set({ ...input, managerUserId })
      .where(eq(departments.id, id))
      .returning(fields);
    if (!updated) return undefined;

    const userIds = new Set<string>();
    if (existing.managerUserId) userIds.add(existing.managerUserId);
    if (updated.managerUserId) userIds.add(updated.managerUserId);
    const members = await tx
      .select({ userId: employees.userId })
      .from(employees)
      .where(eq(employees.departmentId, id));
    for (const member of members) userIds.add(member.userId);
    for (const userId of userIds) {
      const change = await syncAccountAccess(userId, tx);
      if (change) changes.push(change);
    }
    return updated;
  });
  announceAccessChanges(changes);
  return row;
}

export async function deleteAnyDepartment(id: string) {
  const changes: AccessChange[] = [];
  const removed = await db.transaction(async (tx) => {
    const members = await tx
      .select({ userId: employees.userId })
      .from(employees)
      .where(eq(employees.departmentId, id));
    const [row] = await tx
      .delete(departments)
      .where(eq(departments.id, id))
      .returning({
        id: departments.id,
        managerUserId: departments.managerUserId,
      });
    if (!row) return false;
    const userIds = new Set(members.map((member) => member.userId));
    if (row.managerUserId) userIds.add(row.managerUserId);
    for (const userId of userIds) {
      const change = await syncAccountAccess(userId, tx);
      if (change) changes.push(change);
    }
    return true;
  });
  announceAccessChanges(changes);
  return removed;
}
