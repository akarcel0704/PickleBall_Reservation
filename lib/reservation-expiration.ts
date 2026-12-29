import { getD1 } from "@/db";

export const PAYMENT_WINDOW_MS = 60 * 60 * 1000;

export function requestGroupCodeFromConfirmation(confirmationCode: string) {
  return confirmationCode.replace(/-\d{2}$/, "");
}

export async function expireUnpaidReservations() {
  const result = await getD1()
    .prepare(
      `UPDATE reservations
       SET status = 'declined'
       WHERE status = 'pending'
         AND payment_proof_key IS NULL
         AND COALESCE(payment_deadline, created_at + ?) <= ?`,
    )
    .bind(PAYMENT_WINDOW_MS, Date.now())
    .run();
  return result.meta.changes;
}
