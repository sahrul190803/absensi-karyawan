import { withApiSession } from "@/lib/api";
import {
  deleteOwnNotification,
  markOwnRead,
} from "@/services/notifications.service";
import { idSchema } from "@/validators/common";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export function PATCH(request: Request, context: Context) {
  return withApiSession(request, async (session) => {
    const id = idSchema.parse((await context.params).id);
    return Response.json({
      data: await markOwnRead(session.user.id, id),
    });
  });
}

export function DELETE(request: Request, context: Context) {
  return withApiSession(request, async (session) => {
    const id = idSchema.parse((await context.params).id);
    await deleteOwnNotification(session.user.id, id);
    return new Response(null, { status: 204 });
  });
}
