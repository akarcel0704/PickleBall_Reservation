import { getAdminUser } from "@/app/admin-auth";
import { isAuthorizedRole } from "@/app/admin-authorization";
import { getD1 } from "@/db";
import type { AdminReservation, ReservationStatus } from "@/lib/admin-reservations";
import { expireUnpaidReservations } from "@/lib/reservation-expiration";
import { notifyReservationStatus, type ReservationEmailDetails } from "@/lib/reservation-email";
import type { ReservationSelection } from "@/lib/reservations";

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

async function getAdminApiAccess() {
  const user = await getAdminUser();
  if (!user) return { allowed: false, status: 401, message: "Sign in is required." } as const;
  if (!isAuthorizedRole(user, "owner")) return { allowed: false, status: 403, message: "Owner access is required." } as const;
  return { allowed: true } as const;
}

export async function GET(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.allowed) {
    return Response.json({ error: access.message }, { status: access.status });
  }

  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date)) {
    return Response.json({ error: "A valid date is required." }, { status: 400 });
  }

  try {
    await expireUnpaidReservations();
    const result = await getD1()
      .prepare(
        `SELECT
          id,
          confirmation_code AS confirmationCode,
          court_id AS courtId,
          booking_date AS bookingDate,
          start_time AS startTime,
          guest_name AS guestName,
          email,
          phone,
          player_count AS playerCount,
          status,
          created_at AS createdAt,
          payment_deadline AS paymentDeadline,
          payment_proof_uploaded_at AS paymentProofUploadedAt,
          CASE WHEN payment_proof_key IS NOT NULL THEN 1 ELSE 0 END AS hasPaymentProof
        FROM reservations
        WHERE booking_date = ?
        ORDER BY start_time, court_id, created_at`,
      )
      .bind(date)
      .all<AdminReservation>();

    return Response.json({ reservations: result.results });
  } catch {
    return Response.json({ error: "Reservations could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const access = await getAdminApiAccess();
  if (!access.allowed) {
    return Response.json({ error: access.message }, { status: access.status });
  }

  try {
    await expireUnpaidReservations();
    const payload = (await request.json()) as { id?: number; status?: ReservationStatus };
    const id = Number(payload.id);
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      !payload.status ||
      !["pending", "confirmed", "declined", "cancelled"].includes(payload.status)
    ) {
      return Response.json({ error: "A valid reservation and status are required." }, { status: 400 });
    }

    const db = getD1();
    const reservation = await db
      .prepare(
        `SELECT
          confirmation_code AS confirmationCode,
          court_id AS courtId,
          booking_date AS bookingDate,
          start_time AS startTime,
          guest_name AS guestName,
          email,
          phone,
          player_count AS playerCount,
          request_group_code AS requestGroupCode,
          payment_deadline AS paymentDeadline,
          payment_proof_key AS paymentProofKey
        FROM reservations
        WHERE id = ?`,
      )
      .bind(id)
      .first<Omit<ReservationEmailDetails, "selections"> & {
        requestGroupCode: string | null;
        paymentDeadline: number | null;
        paymentProofKey: string | null;
      }>();

    if (!reservation) {
      return Response.json({ error: "Reservation not found." }, { status: 404 });
    }

    if (payload.status === "confirmed" && !reservation.paymentProofKey) {
      return Response.json({ error: "Payment proof is required before approval." }, { status: 409 });
    }

    const selectionResult = await db
      .prepare(
        reservation.requestGroupCode
          ? `SELECT court_id AS courtId, start_time AS startTime
             FROM reservations
             WHERE request_group_code = ?
             ORDER BY start_time, court_id`
          : "SELECT court_id AS courtId, start_time AS startTime FROM reservations WHERE id = ?",
      )
      .bind(reservation.requestGroupCode ?? id)
      .all<ReservationSelection>();

    const result = await db
      .prepare(
        reservation.requestGroupCode
          ? "UPDATE reservations SET status = ? WHERE request_group_code = ?"
          : "UPDATE reservations SET status = ? WHERE id = ?",
      )
      .bind(payload.status, reservation.requestGroupCode ?? id)
      .run();

    if (!result.meta.changes) {
      return Response.json({ error: "Reservation not found." }, { status: 404 });
    }

    await notifyReservationStatus(
      {
        ...reservation,
        selections: selectionResult.results.length
          ? selectionResult.results
          : [{ courtId: reservation.courtId, startTime: reservation.startTime }],
      },
      payload.status,
    );
    return Response.json({ id, status: payload.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE constraint failed")) {
      return Response.json({ error: "That court time is already held by another reservation request." }, { status: 409 });
    }
    return Response.json({ error: "The reservation could not be updated." }, { status: 500 });
  }
}
