import Link from "next/link";
import { BUSINESS } from "@/lib/business";
import { PaymentForm } from "./payment-form";

export const dynamic = "force-dynamic";

export default async function PaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const params = await searchParams;

  return (
    <main className="min-h-screen bg-[#f6f9fd] px-4 py-8 text-foreground sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <header className="mb-6 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 text-[#0b356b]">
            <img src="/paddle-bay-logo.png" alt={`${BUSINESS.name} logo`} width={52} height={52} className="size-12 rounded-full bg-white object-contain" />
            <span className="font-semibold">{BUSINESS.name}</span>
          </Link>
          <Link href="/" className="text-sm font-medium text-[#2463a6] hover:underline">Back to booking</Link>
        </header>
        <section className="rounded-2xl border border-border bg-white p-6 shadow-[0_18px_60px_rgba(11,53,107,0.08)] sm:p-9">
          <p className="text-sm font-medium text-[#60758d]">Reservation payment</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#0b356b]">Upload payment proof</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Upload a clear screenshot or photo of your payment. The owner will review it before confirming your court reservation.</p>
          <PaymentForm initialCode={params.code ?? ""} />
        </section>
      </div>
    </main>
  );
}
