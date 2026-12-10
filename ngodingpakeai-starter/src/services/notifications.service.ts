import "server-only";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notificationLogs, notifications, user } from "@/db/schema";
import { ApiError } from "@/lib/api";
import { notificationHref } from "@/lib/notification-href";
import { sendMail } from "@/lib/mail";
import type { ListQueryInput } from "@/validators/common";

const fields = {
  id: notifications.id,
  type: notifications.type,
  title: notifications.title,
  body: notifications.body,
  readAt: notifications.readAt,
  createdAt: notifications.createdAt,
};

export async function listOwnNotifications(
  userId: string,
  { limit, offset }: ListQueryInput,
  roles: string[],
) {
  const rows = await db
    .select(fields)
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit + 1)
    .offset(offset);

  const [unread] = await db
    .select({ value: count() })
    .from(notifications)
    .where(
      and(eq(notifications.userId, userId), isNull(notifications.readAt)),
    );

  return {
    data: rows.slice(0, limit).map((row) => ({
      ...row,
      href: notificationHref({
        type: row.type,
        title: row.title,
        body: row.body,
        roles,
      }),
    })),
    meta: {
      limit,
      offset,
      hasMore: rows.length > limit,
      unread: unread?.value ?? 0,
    },
  };
}

export async function markOwnRead(userId: string, id: string) {
  const [existing] = await db
    .select({ id: notifications.id, readAt: notifications.readAt })
    .from(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .limit(1);
  if (!existing)
    throw new ApiError(404, "NOT_FOUND", "Notifikasi tidak ditemukan.");
  if (!existing.readAt) {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
  }
  return { id };
}

export async function markAllOwnRead(userId: string) {
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(eq(notifications.userId, userId), isNull(notifications.readAt)),
    )
    .returning({ id: notifications.id });
  return { updated: updated.length };
}

export async function deleteOwnNotification(userId: string, id: string) {
  const [row] = await db
    .delete(notifications)
    .where(
      and(eq(notifications.id, id), eq(notifications.userId, userId)),
    )
    .returning({ id: notifications.id });
  if (!row)
    throw new ApiError(404, "NOT_FOUND", "Notifikasi tidak ditemukan.");
  return row;
}

export async function clearOwnNotifications(userId: string) {
  const removed = await db
    .delete(notifications)
    .where(eq(notifications.userId, userId))
    .returning({ id: notifications.id });
  return { deleted: removed.length };
}

// Notifikasi in-app untuk seluruh HRD/admin/HOD. Dipakai untuk aktivitas
// yang perlu diketahui manajer, mis. karyawan baru atau pengajuan baru.
export async function notifyLocationSpoof(input: {
  offenderId: string;
  employeeName: string;
  nik: string;
  date: string;
  recipientIds: string[];
}) {
  const dedupeKey = `location-spoof:${input.offenderId}:${input.date}`;
  const [existing] = await db
    .select({ id: notificationLogs.id })
    .from(notificationLogs)
    .where(eq(notificationLogs.dedupeKey, dedupeKey))
    .limit(1);
  if (existing) return { created: 0 };

  const ids = [...new Set(input.recipientIds)].filter(
    (id) => id && id !== input.offenderId,
  );
  await db.insert(notificationLogs).values({
    userId: input.offenderId,
    channel: "in-app",
    event: "location-spoof",
    target: "hrd-hod",
    status: ids.length > 0 ? "sent" : "failed",
    error: ids.length > 0 ? null : "Tidak ada penerima HRD/HOD.",
    dedupeKey,
  });
  if (ids.length === 0) return { created: 0 };

  const when = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
  await db.insert(notifications).values(
    ids.map((userId) => ({
      userId,
      type: "attendance",
      title: "Lokasi palsu terdeteksi",
      body: `${input.employeeName} (${input.nik}) mencoba absen dengan lokasi yang tidak asli pada ${when}. Absensi tidak disimpan.`,
    })),
  );
  return { created: ids.length };
}

export async function notifyManagersInApp(input: {
  type: string;
  title: string;
  body: string;
}) {
  const managers = await db
    .select({ id: user.id, role: user.role })
    .from(user);
  const ids = managers
    .filter((row) =>
      (row.role ?? "")
        .split(",")
        .map((role) => role.trim())
        .some((role) => ["hrd", "admin", "hod"].includes(role)),
    )
    .map((row) => row.id);
  if (ids.length === 0) return { created: 0 };
  await db.insert(notifications).values(
    ids.map((userId) => ({
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
    })),
  );
  return { created: ids.length };
}

type NotifyInput = {
  event: string;
  type: string;
  title: string;
  body: string;
  // Bila diisi, pengiriman email di-dedupe memakai kunci ini (mis.
  // `reminder-check-in:<userId>:<date>`), supaya tidak spam di hari yang sama.
  dedupeKey?: string;
};

async function sendEmailAndLog(
  target: { id: string; email: string },
  input: NotifyInput,
) {
  const result = await sendMail({
    to: target.email,
    subject: `${input.title} — Hadirku Lecarassa`,
    text: input.body,
  });
  await db.insert(notificationLogs).values({
    userId: target.id,
    channel: "email",
    event: input.event,
    target: target.email,
    status: result.sent ? "sent" : "failed",
    error: result.sent ? null : result.reason,
    dedupeKey: input.dedupeKey ?? null,
  });
  return result.sent;
}

// Notifikasi in-app + email untuk satu user. Pemanggil tidak perlu menunggu;
// email dikirim di background dan error tidak menggagalkan operasi utama.
export async function notifyUser(userId: string, input: NotifyInput) {
  const [target] = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  if (!target) return { inApp: false, email: false };

  if (input.dedupeKey) {
    const [existing] = await db
      .select({ id: notificationLogs.id })
      .from(notificationLogs)
      .where(eq(notificationLogs.dedupeKey, input.dedupeKey))
      .limit(1);
    if (existing) return { inApp: false, email: false };
  }

  await db.insert(notifications).values({
    userId: target.id,
    type: input.type,
    title: input.title,
    body: input.body,
  });

  let email = false;
  try {
    email = await sendEmailAndLog(target, input);
  } catch (error) {
    console.error(
      "Email delivery failed:",
      error instanceof Error ? error.message : error,
    );
  }
  return { inApp: true, email };
}

export function notifyUserInBackground(userId: string, input: NotifyInput) {
  void notifyUser(userId, input).catch((error) => {
    console.error(
      "Notification failed:",
      error instanceof Error ? error.message : error,
    );
  });
}
