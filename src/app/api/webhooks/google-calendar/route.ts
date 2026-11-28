import { db, isDbConfigured } from "@/db";
import { handleCalendarNotification } from "@/services/calendar-pull";

export const dynamic = "force-dynamic";

/**
 * Google Calendar push notifications (no body). Authenticated by channel id,
 * per-channel secret token and resource id; it only schedules an incremental
 * sync that `npm run calendar:sync` performs. Always answers 204 so unknown
 * channels learn nothing.
 */
export async function POST(request: Request) {
  if (isDbConfigured()) {
    const h = request.headers;
    await handleCalendarNotification(db, {
      channelId: h.get("x-goog-channel-id"),
      token: h.get("x-goog-channel-token"),
      resourceId: h.get("x-goog-resource-id"),
      state: h.get("x-goog-resource-state"),
    }).catch(() => undefined);
  }
  return new Response(null, { status: 204 });
}
