import { env } from "cloudflare:workers";

const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_PAYMENT_PROOF_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function getPaymentProofBucket() {
  if (!env.PAYMENT_PROOFS) {
    throw new Error("Payment proof storage is not configured.");
  }
  return env.PAYMENT_PROOFS;
}

export function isAllowedPaymentProof(type: string, size: number) {
  return ALLOWED_PAYMENT_PROOF_TYPES.has(type) && size > 0 && size <= PAYMENT_PROOF_MAX_BYTES;
}

export function paymentProofExtension(type: string) {
  return type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

export function paymentProofMaxBytes() {
  return PAYMENT_PROOF_MAX_BYTES;
}
