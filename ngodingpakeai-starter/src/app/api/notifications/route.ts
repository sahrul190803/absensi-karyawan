import { withApiSession } from "@/lib/api";
import {
  clearOwnNotifications,
  listOwnNotifications,
  markAllOwnRead,
} from "@/services/notifications.service";
import { listQuerySchema } from "@/validators/common";

export const runtime = "nodejs";

export function GET(request: Request) {
  return withApiSession(request, async (session) => {
    const query = listQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    const roles = String(session.user.role ?? "user")
      .split(",")
      .map((role) => role.trim())
      .filter(Boolean);
    return Response.json(
      await listOwnNotifications(session.user.id, query, roles),
    );
  });
}

export function PATCH(request: Request) {
  return withApiSession(request, async (session) =>
    Response.json({ data: await markAllOwnRead(session.user.id) }),
  );
}

export function DELETE(request: Request) {
  return withApiSession(request, async (session) =>
    Response.json({ data: await clearOwnNotifications(session.user.id) }),
  );
}
