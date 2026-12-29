"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clock3, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { courtName, formatBookingDate, formatTimeRange } from "@/lib/reservations";

type PaymentDetails = {
  requestGroupCode: string;
  confirmationCode: string;
  guestName: string;
  bookingDate: string;
  playerCount: number;
  status: "pending" | "confirmed" | "declined" | "cancelled";
  paymentDeadline: number | null;
  hasPaymentProof: boolean;
  paymentProofUploadedAt: number | null;
  selections: { courtId: "court-1" | "court-2" | "court-3"; startTime: string }[];
};

async function readResponse<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Something went wrong.");
  return body;
}

function formatCountdown(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

export function PaymentForm({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [details, setDetails] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState(Boolean(initialCode));
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!initialCode) return;
    void loadDetails(initialCode);
  }, [initialCode]);

  useEffect(() => {
    if (!details?.paymentDeadline) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [details?.paymentDeadline]);

  const remaining = details?.paymentDeadline ? details.paymentDeadline - now : null;
  const expired = remaining !== null && remaining <= 0;
  const canUpload = details?.status === "pending" && !details.hasPaymentProof && !uploaded && !expired;

  async function loadDetails(requestCode: string) {
    setLoading(true);
    setLookupError(null);
    setDetails(null);
    try {
      const response = await fetch(`/api/payment?code=${encodeURIComponent(requestCode.trim())}`, { cache: "no-store" });
      setDetails(await readResponse<PaymentDetails>(response));
    } catch (error) {
      setLookupError(error instanceof Error ? error.message : "Reservation details could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  async function submitLookup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await loadDetails(code);
  }

  async function submitUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !details) return;
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.set("confirmationCode", details.confirmationCode);
      form.set("file", file);
      const response = await fetch("/api/payment", { method: "POST", body: form });
      await readResponse<{ uploaded: boolean }>(response);
      setUploaded(true);
      setFile(null);
      await loadDetails(details.confirmationCode);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Payment proof could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  const selectionSummary = useMemo(
    () => details?.selections.map((selection) => `${courtName(selection.courtId)} · ${formatTimeRange(selection.startTime)}`).join(" • "),
    [details],
  );

  return (
    <div className="mt-7">
      <form onSubmit={submitLookup} className="flex flex-col gap-2 sm:flex-row">
        <Input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="PB-XXXXXXXX-01" aria-label="Reservation request code" className="h-11 font-mono" />
        <Button type="submit" variant="outline" className="h-11" disabled={loading || !code.trim()}>Find reservation</Button>
      </form>

      {loading && <p className="mt-5 text-sm text-muted-foreground">Loading reservation details…</p>}
      {lookupError && <div className="mt-5 flex gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800"><AlertCircle className="mt-0.5 size-5 shrink-0" /><p>{lookupError}</p></div>}

      {details && !loading && (
        <div className="mt-6 space-y-5">
          <div className="rounded-xl border border-[#d7e5f3] bg-[#f6f9fd] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-xs font-medium uppercase tracking-[0.12em] text-[#60758d]">Request code</p><p className="mt-1 font-mono text-lg font-semibold text-[#0b356b]">{details.requestGroupCode}</p></div>
              <StatusLabel status={details.status} />
            </div>
            <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">Guest</dt><dd className="font-medium">{details.guestName}</dd></div>
              <div><dt className="text-muted-foreground">Date</dt><dd className="font-medium">{formatBookingDate(details.bookingDate)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-muted-foreground">Slots</dt><dd className="font-medium">{selectionSummary}</dd></div>
            </dl>
          </div>

          {details.status !== "pending" ? (
            <div className="flex gap-3 rounded-xl bg-[#f6f9fd] p-4 text-sm text-[#365b80]"><CheckCircle2 className="mt-0.5 size-5 shrink-0" /><p>This request is already {details.status}. No further payment upload is needed.</p></div>
          ) : details.hasPaymentProof || uploaded ? (
            <div className="flex gap-3 rounded-xl bg-[#f0f8df] p-4 text-sm text-[#405f00]"><CheckCircle2 className="mt-0.5 size-5 shrink-0" /><p>Payment proof uploaded successfully. The owner will review it before confirming the reservation.</p></div>
          ) : expired ? (
            <div className="flex gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800"><AlertCircle className="mt-0.5 size-5 shrink-0" /><p>The one-hour payment window has expired. This request will be declined and you may submit a new reservation.</p></div>
          ) : (
            <form onSubmit={submitUpload} className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
              <div className="flex gap-3 text-amber-900"><Clock3 className="mt-0.5 size-5 shrink-0" /><div><p className="font-semibold">Upload within 1 hour</p><p className="mt-1 text-sm">Time remaining: <span className="font-mono font-semibold">{remaining === null ? "—" : formatCountdown(remaining)}</span></p></div></div>
              <p className="text-sm text-amber-900/80">Use a clear JPG, PNG, or WebP screenshot, up to 5 MB. Your reservation remains pending until the owner approves it.</p>
              <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="h-auto cursor-pointer bg-white py-3" />
              {uploadError && <p className="text-sm font-medium text-red-700">{uploadError}</p>}
              <Button type="submit" className="bg-[#0b356b] hover:bg-[#082a57]" disabled={!file || uploading || !canUpload}><Upload />{uploading ? "Uploading…" : "Upload payment proof"}</Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function StatusLabel({ status }: { status: PaymentDetails["status"] }) {
  const label = status === "pending" ? "Pending review" : status[0].toUpperCase() + status.slice(1);
  return <span className={`rounded-full px-3 py-1 text-xs font-medium ${status === "pending" ? "bg-amber-100 text-amber-800" : "bg-[#e8f2fb] text-[#2463a6]"}`}>{label}</span>;
}
