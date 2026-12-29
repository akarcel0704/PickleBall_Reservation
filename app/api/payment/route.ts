import { getD1 } from "@/db";
import { expireUnpaidReservations, requestGroupCodeFromConfirmation } from "@/lib/reservation-expiration";
import { getPaymentProofBucket, isAllowedPaymentProof, paymentProofExtension, paymentProofMaxBytes } from "@/lib/payment-storage";

type PaymentReservationRow = {
  id: number;
  confirmationCode: string;
  courtId: string;
  bookingDate: string;
  startTime: string;
  guestName: string;
  playerCount: number;
  status: "pending" | "confirmed" | "declined" | "cancelled";
  paymentDeadline: number | null;
  paymentProofKey: string | null;
  paymentProofUploadedAt: number | null;
};

function groupCode(value: string) {
  return requestGroupCodeFromConfirmation(value.trim().toUpperCase());
}

async function findRequest(confirmationCode: string) {
  const requestGroupCode = groupCode(confirmationCode);
  const result = await getD1()
    .prepare(
      `SELECT
        id,
        confirmation_code AS confirmationCode,
        court_id AS courtId,
        booking_date AS bookingDate,
        start_time AS startTime,
        guest_name AS guestName,
        player_count AS playerCount,
        status,
        payment_deadline AS paymentDeadline,
        payment_proof_key AS paymentProofKey,
        payment_proof_uploaded_at AS paymentProofUploadedAt
       FROM reservations
       WHERE request_group_code = ?
       ORDER BY confirmation_code`,
    )
    .bind(requestGroupCode)
    .all<PaymentReservationRow>();
  return { requestGroupCode, rows: result.results };
}

export async function GET(request: Request) {
  try {
    await expireUnpaidReservations();
    const confirmationCode = new URL(request.url).searchParams.get("code") ?? "";
    if (!confirmationCode) return Response.json({ error: "A request code is required." }, { status: 400 });
    const { requestGroupCode, rows } = await findRequest(confirmationCode);
    const first = rows[0];
    if (!first) return Response.json({ error: "Reservation request not found." }, { status: 404 });
    return Response.json({
      requestGroupCode,
      confirmationCode: first.confirmationCode,
      guestName: first.guestName,
      bookingDate: first.bookingDate,
      playerCount: first.playerCount,
      status: first.status,
      paymentDeadline: first.paymentDeadline,
      hasPaymentProof: rows.some((row) => Boolean(row.paymentProofKey)),
      paymentProofUploadedAt: rows.find((row) => row.paymentProofUploadedAt)?.paymentProofUploadedAt ?? null,
      selections: rows.map((row) => ({ courtId: row.courtId, startTime: row.startTime })),
    });
  } catch {
    return Response.json({ error: "Payment details could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await expireUnpaidReservations();
    const form = await request.formData();
    const confirmationCode = String(form.get("confirmationCode") ?? "");
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "Please choose a payment image." }, { status: 400 });
    if (!isAllowedPaymentProof(file.type, file.size)) {
      return Response.json({ error: `Use a JPG, PNG, or WebP image up to ${paymentProofMaxBytes() / 1024 / 1024} MB.` }, { status: 400 });
    }

    const { requestGroupCode, rows } = await findRequest(confirmationCode);
    const first = rows[0];
    if (!first) return Response.json({ error: "Reservation request not found." }, { status: 404 });
    if (first.status !== "pending") return Response.json({ error: "This reservation request is no longer accepting payment proof." }, { status: 409 });
    if (first.paymentDeadline !== null && first.paymentDeadline <= Date.now() && !rows.some((row) => row.paymentProofKey)) {
      await getD1().prepare("UPDATE reservations SET status = 'declined' WHERE request_group_code = ? AND status = 'pending'").bind(requestGroupCode).run();
      return Response.json({ error: "The one-hour payment window has expired." }, { status: 410 });
    }

    const key = `payment-proofs/${requestGroupCode}/${crypto.randomUUID()}.${paymentProofExtension(file.type)}`;
    await getPaymentProofBucket().put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type },
      customMetadata: { requestGroupCode, confirmationCode: first.confirmationCode },
    });
    const uploadedAt = Date.now();
    await getD1()
      .prepare(
        `UPDATE reservations
         SET payment_proof_key = ?, payment_proof_mime_type = ?, payment_proof_uploaded_at = ?
         WHERE request_group_code = ? AND status = 'pending'`,
      )
      .bind(key, file.type, uploadedAt, requestGroupCode)
      .run();
    const oldKeys = [...new Set(rows.map((row) => row.paymentProofKey).filter((value): value is string => Boolean(value) && value !== key))];
    await Promise.all(oldKeys.map((oldKey) => getPaymentProofBucket().delete(oldKey)));
    return Response.json({ uploaded: true, uploadedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Payment proof storage is not configured")) return Response.json({ error: message }, { status: 503 });
    return Response.json({ error: "Payment proof could not be uploaded." }, { status: 500 });
  }
}
