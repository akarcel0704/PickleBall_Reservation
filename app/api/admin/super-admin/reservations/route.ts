import { getAdminUser } from "@/app/admin-auth";
import { isAuthorizedRole } from "@/app/admin-authorization";
import { getD1 } from "@/db";
import type { AdminReservation } from "@/lib/admin-reservations";

function isIsoDate(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)); }

export async function GET(request: Request) {
  const user = await getAdminUser();
  if (!user) return Response.json({ error: "Sign in is required." }, { status: 401 });
  if (!isAuthorizedRole(user, "super-admin")) return Response.json({ error: "Super-admin access is required." }, { status: 403 });
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date)) return Response.json({ error: "A valid date is required." }, { status: 400 });
  try {
    const result = await getD1().prepare(`SELECT id, confirmation_code AS confirmationCode, court_id AS courtId, booking_date AS bookingDate, start_time AS startTime, guest_name AS guestName, email, phone, player_count AS playerCount, status, created_at AS createdAt FROM reservations WHERE booking_date = ? AND status IN ('confirmed', 'cancelled') ORDER BY start_time, court_id, created_at`).bind(date).all<AdminReservation>();
    return Response.json({ reservations: result.results });
  } catch { return Response.json({ error: "Reservations could not be loaded." }, { status: 500 }); }
}
