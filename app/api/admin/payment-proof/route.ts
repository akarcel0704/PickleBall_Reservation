import { getAdminUser } from "@/app/admin-auth";
import { isAuthorizedRole } from "@/app/admin-authorization";
import { getD1 } from "@/db";
import { getPaymentProofBucket } from "@/lib/payment-storage";

export async function GET(request: Request) {
  const user = await getAdminUser();
  if (!user) return Response.json({ error: "Sign in is required." }, { status: 401 });
  if (!isAuthorizedRole(user, "owner")) return Response.json({ error: "Owner access is required." }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id < 1) {
    return Response.json({ error: "A valid reservation is required." }, { status: 400 });
  }

  try {
    const reservation = await getD1()
      .prepare(
        `SELECT payment_proof_key AS paymentProofKey, payment_proof_mime_type AS paymentProofMimeType
         FROM reservations
         WHERE id = ?`,
      )
      .bind(id)
      .first<{ paymentProofKey: string | null; paymentProofMimeType: string | null }>();

    if (!reservation?.paymentProofKey) {
      return Response.json({ error: "Payment proof was not uploaded." }, { status: 404 });
    }

    const object = await getPaymentProofBucket().get(reservation.paymentProofKey);
    if (!object) return Response.json({ error: "Payment proof was not found." }, { status: 404 });

    return new Response(object.body, {
      headers: {
        "Content-Type": reservation.paymentProofMimeType || object.httpMetadata?.contentType || "application/octet-stream",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Payment proof storage is not configured")) {
      return Response.json({ error: message }, { status: 503 });
    }
    return Response.json({ error: "Payment proof could not be loaded." }, { status: 500 });
  }
}
