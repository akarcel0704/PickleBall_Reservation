"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Phone,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Toaster } from "@/components/ui/sonner";
import {
  COURTS,
  TIME_SLOTS,
  courtName,
  formatBookingDate,
  formatTime,
  formatTimeRange,
  todayIso,
  type BookingDetails,
  type BookingRequestReceipt,
  type CourtId,
  type ReservedSlot,
} from "@/lib/reservations";
import { BUSINESS } from "@/lib/business";

type SelectedSlot = { courtId: CourtId; startTime: string };

type ModelContext = {
  registerTool: (
    tool: {
      name: string;
      title: string;
      description: string;
      inputSchema: Record<string, unknown>;
      annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
      execute: (input: Record<string, unknown>) => Promise<unknown>;
    },
    options?: { signal?: AbortSignal },
  ) => void | Promise<void>;
};

declare global {
  interface Document {
    readonly modelContext?: ModelContext;
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Request failed");
  return body;
}

function addDays(value: string, amount: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function formatDayName(value: string) {
  return new Intl.DateTimeFormat("en-PH", { weekday: "short", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`))
    .toUpperCase();
}

function formatMonthRange(start: string, end: string) {
  const formatter = new Intl.DateTimeFormat("en-PH", { month: "short", year: "numeric", timeZone: "UTC" });
  const first = formatter.format(new Date(`${start}T00:00:00Z`));
  const last = formatter.format(new Date(`${end}T00:00:00Z`));
  return first === last ? first.toUpperCase() : `${first} – ${last}`.toUpperCase();
}

export function ReservationApp() {
  const [date, setDate] = useState(todayIso);
  const [calendarStart, setCalendarStart] = useState(todayIso);
  const [reserved, setReserved] = useState<ReservedSlot[]>([]);
  const [selected, setSelected] = useState<SelectedSlot | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<BookingRequestReceipt | null>(null);
  const [guest, setGuest] = useState({
    guestName: "",
    email: "",
    phone: "",
    playerCount: "4",
  });

  const refreshAvailability = useCallback(async (bookingDate: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await readResponse<{ reservations: ReservedSlot[] }>(
        await fetch(`/api/reservations?date=${encodeURIComponent(bookingDate)}`, {
          cache: "no-store",
        }),
      );
      setReserved(data.reservations);
      return data.reservations;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Availability is unavailable.";
      setLoadError(message);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => void refreshAvailability(date), 0);
    return () => window.clearTimeout(timeout);
  }, [date, refreshAvailability]);

  const reservedKeys = useMemo(
    () => new Set(reserved.map((slot) => `${slot.courtId}-${slot.startTime}`)),
    [reserved],
  );

  const calendarDates = useMemo(
    () => Array.from({ length: 14 }, (_, index) => addDays(calendarStart, index)),
    [calendarStart],
  );
  const monthRange = formatMonthRange(calendarDates[0], calendarDates[calendarDates.length - 1]);

  const createReservation = useCallback(
    async (details: BookingDetails) => {
      const data = await readResponse<{ reservation: BookingRequestReceipt }>(
        await fetch("/api/reservations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(details),
        }),
      );
      setConfirmation(data.reservation);
      setSelected(null);
      await refreshAvailability(details.bookingDate);
      return data.reservation;
    },
    [refreshAvailability],
  );

  useEffect(() => {
    const context = document.modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = async () => {
      await context.registerTool(
        {
          name: "list_available_court_slots",
          title: "List available court slots",
          description: "List the open one-hour pickleball court times for a date in YYYY-MM-DD format.",
          inputSchema: {
            type: "object",
            properties: { date: { type: "string", description: "Booking date in YYYY-MM-DD format" } },
            required: ["date"],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true, untrustedContentHint: false },
          async execute(input) {
            const requestedDate = String(input.date ?? "");
            const booked = await refreshAvailability(requestedDate);
            const bookedKeys = new Set(booked.map((slot) => `${slot.courtId}-${slot.startTime}`));
            return {
              date: requestedDate,
              available: COURTS.flatMap((court) =>
                TIME_SLOTS.filter((time) => !bookedKeys.has(`${court.id}-${time}`)).map((time) => ({
                  courtId: court.id,
                  courtName: court.name,
                  startTime: time,
                })),
              ),
            };
          },
        },
        { signal: lifecycle.signal },
      );
      await context.registerTool(
        {
          name: "create_court_reservation_request",
          title: "Request a court reservation",
          description: "Request one available pickleball court for one hour. The owner must approve the request.",
          inputSchema: {
            type: "object",
            properties: {
              courtId: { type: "string", enum: COURTS.map((court) => court.id) },
              bookingDate: { type: "string" },
              startTime: { type: "string", enum: TIME_SLOTS },
              guestName: { type: "string" },
              email: { type: "string" },
              phone: { type: "string" },
              playerCount: { type: "integer", minimum: 1, maximum: 8 },
            },
            required: ["courtId", "bookingDate", "startTime", "guestName", "email", "phone", "playerCount"],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false, untrustedContentHint: false },
          async execute(input) {
            const booking = await createReservation(input as BookingDetails);
            return {
              status: booking.status,
              confirmationCode: booking.confirmationCode,
              court: courtName(booking.courtId),
              date: booking.bookingDate,
              startTime: booking.startTime,
            };
          },
        },
        { signal: lifecycle.signal },
      );
    };
    void register().catch(() => {});
    return () => lifecycle.abort();
  }, [createReservation, refreshAvailability]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    try {
      await createReservation({
        courtId: selected.courtId,
        bookingDate: date,
        startTime: selected.startTime,
        guestName: guest.guestName,
        email: guest.email,
        phone: guest.phone,
        playerCount: Number(guest.playerCount),
      });
      toast.success("Your reservation request was submitted.");
      setGuest({ guestName: "", email: "", phone: "", playerCount: "4" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Reservation failed.");
      await refreshAvailability(date);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f4f1ed] text-[#2b111d]">
      <header className="border-b border-[#e7dfe0] bg-white">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <img src="/paddle-bay-logo.png" alt={`${BUSINESS.name} logo`} width={52} height={52} className="size-12 rounded-full border border-[#e5dfe0] object-contain" />
            <div><p className="text-base font-bold tracking-tight">{BUSINESS.name}</p><p className="text-xs text-[#7d5a68]">Pickleball reservations</p></div>
          </div>
          <div className="hidden items-center gap-4 text-sm text-[#6c4a58] sm:flex">
            <span className="flex items-center gap-2"><Clock3 className="size-4 text-[#006d70]" />{BUSINESS.hours}</span>
            <a href="/admin" className="flex items-center gap-2 rounded-lg border border-[#dfd2d5] px-3 py-2 hover:bg-[#f8f4f3]"><Settings className="size-4" />Admin</a>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1480px] px-3 py-4 sm:px-6 sm:py-7">
        <section className="overflow-hidden rounded-[28px] border border-[#e4dcdd] bg-white shadow-[0_20px_70px_rgba(72,37,49,0.08)]">
          <div className="flex flex-col gap-5 border-b border-[#eadfe0] px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="flex items-center gap-3">
              <button type="button" aria-label="Previous dates" onClick={() => setCalendarStart((value) => addDays(value, -7))} className="grid size-12 place-items-center rounded-2xl border border-[#e6dcde] text-[#7e5261] hover:bg-[#f8f3f2]"><ChevronLeft className="size-5" /></button>
              <div><p className="text-2xl font-bold tracking-tight">{date === todayIso() ? "Today" : "Selected day"}</p><p className="mt-1 text-sm text-[#6c4a58]">{formatBookingDate(date)}</p></div>
            </div>
            <div className="flex items-center gap-3">
              <Label htmlFor="booking-date" className="sr-only">Jump to date</Label>
              <Input id="booking-date" type="date" min={todayIso()} value={date} onChange={(event) => { setDate(event.target.value); setCalendarStart(event.target.value); setSelected(null); }} className="h-12 w-40 border-[#9bc5c9] bg-[#e4f1f2] font-semibold text-[#164d58]" />
              <button type="button" aria-label="Next dates" onClick={() => setCalendarStart((value) => addDays(value, 7))} className="grid size-12 place-items-center rounded-2xl border border-[#e6dcde] text-[#7e5261] hover:bg-[#f8f3f2]"><ChevronRight className="size-5" /></button>
            </div>
          </div>

          <div className="border-b border-[#eadfe0] px-5 py-5 sm:px-8">
            <p className="mb-4 text-sm font-bold tracking-[0.18em] text-[#6f4352]">{monthRange}</p>
            <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
              {calendarDates.map((calendarDate) => {
                const isSelected = calendarDate === date;
                return <button key={calendarDate} type="button" onClick={() => { setDate(calendarDate); setSelected(null); }} className={`rounded-2xl border px-1 py-2 text-center transition ${isSelected ? "border-[#006d70] bg-[#006d70] text-white shadow-[0_8px_18px_rgba(0,109,112,0.2)]" : "border-[#e4d9db] bg-white text-[#6f4352] hover:border-[#9bc5c9] hover:bg-[#f2f8f8]"}`}><span className="block text-[10px] font-semibold tracking-wide">{formatDayName(calendarDate)}</span><span className="mt-1 block text-lg font-bold">{new Date(`${calendarDate}T00:00:00Z`).getUTCDate()}</span></button>;
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[#eadfe0] px-5 py-4 text-xs text-[#6f4352] sm:px-8">
            <span className="font-medium text-[#4e2d3a]">Tap an open slot below to book</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#a9cda9] bg-[#cde2c9]" />Open</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#d8d9df] bg-[#e6e7eb]" />Booked</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#006d70] bg-[#006d70]" />Selected</span>
          </div>

          <div className="grid lg:grid-cols-[minmax(0,1fr)_370px]">
            <section aria-labelledby="availability-heading" className="min-w-0 px-5 py-6 sm:px-8">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div><p className="mb-1 text-sm font-medium text-[#8b5d6b]">{COURTS.length} courts · {TIME_SLOTS.length} hours each day</p><h1 id="availability-heading" className="text-2xl font-bold tracking-tight">Available hours</h1></div>
                <p className="text-sm text-[#8b5d6b]">Open {BUSINESS.hours.toLowerCase()}</p>
              </div>

              {loadError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert"><p>{loadError}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void refreshAvailability(date)}><RefreshCw />Try again</Button></div>
              ) : (
                <div className="overflow-x-auto" aria-busy={loading}>
                  <div className="min-w-[760px] space-y-2">
                    <div className="grid grid-cols-[112px_repeat(3,minmax(0,1fr))] gap-2 px-1 text-center text-sm font-bold text-[#4e2d3a]"><div /><div>Court 1</div><div>Court 2</div><div>Court 3</div></div>
                    {TIME_SLOTS.map((time) => (
                      <div key={time} className="grid grid-cols-[112px_repeat(3,minmax(0,1fr))] items-center gap-2">
                        <div className="pr-2 text-right text-xs font-semibold leading-4 text-[#7d5261]">{formatTimeRange(time)}</div>
                        {COURTS.map((court) => {
                          const key = `${court.id}-${time}`;
                          const isReserved = reservedKeys.has(key);
                          const isSelected = selected?.courtId === court.id && selected.startTime === time;
                          return <button key={court.id} type="button" disabled={isReserved || loading} aria-pressed={isSelected} aria-label={`${court.name}, ${formatTimeRange(time)}, ${isReserved ? "booked" : isSelected ? "selected" : "open"}`} onClick={() => setSelected({ courtId: court.id, startTime: time })} className={`min-h-12 rounded-xl border px-2 py-2 text-xs font-bold tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006d70] focus-visible:ring-offset-2 ${isSelected ? "border-[#006d70] bg-[#006d70] text-white shadow-[0_8px_18px_rgba(0,109,112,0.18)]" : isReserved ? "cursor-not-allowed border-[#d8d9df] bg-[#e6e7eb] text-[#9a9297]" : "border-[#b6d0b2] bg-[#cde2c9] text-[#236052] hover:border-[#006d70] hover:bg-[#b9d9c1]"}`}>{isSelected ? "SELECTED" : isReserved ? "BOOKED" : "OPEN"}</button>;
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <aside className="border-t border-[#eadfe0] bg-[#fffdfc] p-5 sm:p-7 lg:border-l lg:border-t-0">
              <form onSubmit={submit}>
                <p className="mb-1 text-sm font-medium text-[#8b5d6b]">Reservation details</p><h2 className="text-2xl font-bold tracking-tight">Your booking</h2>
                {selected ? <div className="my-5 rounded-2xl border border-[#a9d5d3] bg-[#edf8f7] p-4 text-[#164d58]"><div className="flex items-start justify-between gap-3"><div><p className="font-bold">{courtName(selected.courtId)}</p><p className="mt-1 text-sm">{formatBookingDate(date)}</p></div><Check className="size-5 text-[#006d70]" /></div><div className="mt-3 border-t border-[#c5e3e1] pt-3 text-sm font-semibold"><Clock3 className="mr-2 inline size-4" />{formatTimeRange(selected.startTime)}</div></div> : <div className="my-5 rounded-2xl border border-dashed border-[#d5c6ca] bg-[#faf7f6] p-5 text-center text-sm text-[#8b6a75]">Select an open court time to continue.</div>}
                <fieldset disabled={!selected || submitting} className="space-y-4 disabled:opacity-55">
                  <div><Label htmlFor="guest-name" className="mb-2">Full name</Label><Input id="guest-name" required autoComplete="name" value={guest.guestName} onChange={(event) => setGuest({ ...guest, guestName: event.target.value })} placeholder="Juan Dela Cruz" className="h-11" /></div>
                  <div><Label htmlFor="email" className="mb-2">Email</Label><Input id="email" type="email" required autoComplete="email" value={guest.email} onChange={(event) => setGuest({ ...guest, email: event.target.value })} placeholder="juan@example.com" className="h-11" /></div>
                  <div><Label htmlFor="phone" className="mb-2">Mobile number</Label><Input id="phone" type="tel" required autoComplete="tel" value={guest.phone} onChange={(event) => setGuest({ ...guest, phone: event.target.value })} placeholder="09XX XXX XXXX" className="h-11" /></div>
                  <div><Label htmlFor="players" className="mb-2">Number of players</Label><Select value={guest.playerCount} onValueChange={(value) => setGuest({ ...guest, playerCount: value })}><SelectTrigger id="players" className="h-11 w-full"><SelectValue /></SelectTrigger><SelectContent>{[1,2,3,4,5,6,7,8].map((count) => <SelectItem key={count} value={String(count)}>{count} player{count === 1 ? "" : "s"}</SelectItem>)}</SelectContent></Select></div>
                  <Button type="submit" size="lg" className="mt-2 h-12 w-full bg-[#006d70] text-white hover:bg-[#00585b]">{submitting ? "Submitting…" : <>Request reservation <ChevronRight /></>}</Button>
                </fieldset>
                <div className="mt-5 flex items-start gap-3 border-t border-[#eadfe0] pt-5 text-xs leading-5 text-[#8b6a75]"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#006d70]" /><p>Your contact details are used only for this reservation and court updates.</p></div>
              </form>
            </aside>
          </div>
        </section>

        <section className="grid gap-5 px-2 py-6 text-sm text-[#6d4b58] sm:grid-cols-2 sm:px-4 lg:grid-cols-4">
          <p className="flex items-start gap-2"><Clock3 className="mt-0.5 size-4 shrink-0 text-[#006d70]" /><span><span className="block font-semibold text-[#4e2d3a]">Court hours</span>{BUSINESS.hours}</span></p>
          <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-[#006d70]" /><span><span className="block font-semibold text-[#4e2d3a]">Location</span>{BUSINESS.location}</span></p>
          <p className="flex items-start gap-2"><Phone className="mt-0.5 size-4 shrink-0 text-[#006d70]" /><span><span className="block font-semibold text-[#4e2d3a]">Contact</span><a href={`tel:${BUSINESS.contactNo}`} className="hover:underline">{BUSINESS.contactNo}</a></span></p>
          <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-[#006d70]" /><span><span className="block font-semibold text-[#4e2d3a]">Booking</span>One-hour reservations with owner approval</span></p>
        </section>
      </div>

      <Dialog open={Boolean(confirmation)} onOpenChange={(open) => !open && setConfirmation(null)}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-md">
          <div className="bg-[#0b356b] px-6 py-7 text-white"><span className="mb-4 grid size-11 place-items-center rounded-full bg-[#86c51a] text-[#0b356b]"><Clock3 className="size-6" /></span><DialogHeader><DialogTitle className="text-2xl">Request received</DialogTitle><DialogDescription className="text-white/65">Your selected court is being held while the owner reviews your request.</DialogDescription></DialogHeader></div>
          {confirmation ? <div className="space-y-4 px-6 py-6"><div className="rounded-xl bg-[#f0f8df] p-4"><p className="text-xs font-medium uppercase tracking-[0.12em] text-[#5f8e10]">Request code</p><p className="mt-1 text-xl font-semibold tracking-wide">{confirmation.confirmationCode}</p></div><dl className="grid grid-cols-[100px_1fr] gap-y-3 text-sm"><dt className="text-muted-foreground">Status</dt><dd className="font-medium text-amber-700">Awaiting admin approval</dd><dt className="text-muted-foreground">Court</dt><dd className="font-medium">{courtName(confirmation.courtId)}</dd><dt className="text-muted-foreground">Date</dt><dd className="font-medium">{formatBookingDate(confirmation.bookingDate)}</dd><dt className="text-muted-foreground">Time</dt><dd className="font-medium">{formatTime(confirmation.startTime)}</dd><dt className="text-muted-foreground">Players</dt><dd className="font-medium">{confirmation.playerCount}</dd></dl><p className="text-xs leading-5 text-muted-foreground">Keep this request code for your records. The reservation is not confirmed until the owner approves it.</p></div> : null}
          <DialogFooter className="px-6 pb-6"><Button className="w-full bg-[#0b356b] text-white" onClick={() => setConfirmation(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Toaster position="top-center" richColors />
    </main>
  );
}
