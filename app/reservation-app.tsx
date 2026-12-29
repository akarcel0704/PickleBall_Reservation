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
  X,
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
  HOURLY_RATE,
  TIME_SLOTS,
  type BatchBookingDetails,
  courtName,
  formatBookingDate,
  formatTimeRange,
  isPastBookingSlot,
  todayIso,
  type BookingDetails,
  type BookingRequestReceipt,
  type ReservedSlot,
  type ReservationSelection,
} from "@/lib/reservations";
import { BUSINESS } from "@/lib/business";

type SelectedSlot = ReservationSelection;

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

function formatPeso(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
  }).format(value);
}

function selectionKey(selection: SelectedSlot) {
  return `${selection.courtId}-${selection.startTime}`;
}

export function ReservationApp() {
  const [date, setDate] = useState(todayIso);
  const [calendarStart, setCalendarStart] = useState(todayIso);
  const [reserved, setReserved] = useState<ReservedSlot[]>([]);
  const [selected, setSelected] = useState<SelectedSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clock, setClock] = useState(() => new Date());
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

  useEffect(() => {
    const interval = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const reservedKeys = useMemo(
    () => new Set(reserved.map((slot) => `${slot.courtId}-${slot.startTime}`)),
    [reserved],
  );
  const reservationStatuses = useMemo(
    () => new Map(reserved.map((slot) => [`${slot.courtId}-${slot.startTime}`, slot.status])),
    [reserved],
  );

  const calendarDates = useMemo(
    () => Array.from({ length: 14 }, (_, index) => addDays(calendarStart, index)),
    [calendarStart],
  );
  const monthRange = formatMonthRange(calendarDates[0], calendarDates[calendarDates.length - 1]);
  const activeSelected = useMemo(
    () => selected.filter((selection) => !isPastBookingSlot(date, selection.startTime, clock)),
    [clock, date, selected],
  );
  const selectedKeys = useMemo(() => new Set(activeSelected.map(selectionKey)), [activeSelected]);
  const selectedCount = activeSelected.length;
  const totalAmount = selectedCount * HOURLY_RATE;
  const selectedByCourt = useMemo(
    () =>
      COURTS.map((court) => ({
        court,
        slots: activeSelected
          .filter((selection) => selection.courtId === court.id)
          .sort(
            (a, b) => TIME_SLOTS.indexOf(a.startTime) - TIME_SLOTS.indexOf(b.startTime),
          ),
      })).filter(({ slots }) => slots.length > 0),
    [activeSelected],
  );

  const createReservation = useCallback(
    async (details: BookingDetails | BatchBookingDetails) => {
      const data = await readResponse<{ reservation: BookingRequestReceipt }>(
        await fetch("/api/reservations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(details),
        }),
      );
      setConfirmation(data.reservation);
      setSelected([]);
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
                TIME_SLOTS.filter((time) => !bookedKeys.has(`${court.id}-${time}`) && !isPastBookingSlot(requestedDate, time)).map((time) => ({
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
    if (activeSelected.length === 0) return;
    setSubmitting(true);
    try {
      await createReservation({
        bookingDate: date,
        selections: activeSelected,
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
    <main className="min-h-screen bg-[#eef5fc] text-[#0b356b]">
      <header className="border-b border-[#174a82] bg-[#0b356b] text-white">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <img src="/paddle-bay-logo.png" alt={`${BUSINESS.name} logo`} width={52} height={52} className="size-12 rounded-full border border-white/30 bg-white object-contain" />
            <div><p className="text-base font-bold tracking-tight">{BUSINESS.name}</p><p className="text-xs text-white/65">Pickleball reservations</p></div>
          </div>
          <div className="hidden items-center gap-4 text-sm text-white/80 sm:flex">
            <span className="flex items-center gap-2"><Clock3 className="size-4 text-[#9dc4e7]" />{BUSINESS.hours}</span>
            <a href="/admin/login" className="flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 hover:bg-white/10"><Settings className="size-4" />Admin</a>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1480px] px-3 py-4 sm:px-6 sm:py-7">
        <section className="overflow-hidden rounded-[28px] border border-[#cbddec] bg-white shadow-[0_20px_70px_rgba(11,53,107,0.12)]">
          <div className="flex flex-col gap-5 border-b border-[#d9e6f2] px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="flex items-center gap-3">
              <button type="button" aria-label="Previous dates" onClick={() => setCalendarStart((value) => addDays(value, -7))} className="grid size-12 place-items-center rounded-2xl border border-[#cbddec] text-[#365b80] hover:bg-[#edf5fc]"><ChevronLeft className="size-5" /></button>
              <div><p className="text-2xl font-bold tracking-tight">{date === todayIso() ? "Today" : "Selected day"}</p><p className="mt-1 text-sm text-[#4f6d8d]">{formatBookingDate(date)}</p></div>
            </div>
            <div className="flex items-center gap-3">
              <Label htmlFor="booking-date" className="sr-only">Jump to date</Label>
              <Input id="booking-date" type="date" min={todayIso()} value={date} onChange={(event) => { setDate(event.target.value); setCalendarStart(event.target.value); setSelected([]); }} className="h-12 w-40 border-[#9bc5c9] bg-[#e4f1f2] font-semibold text-[#164d58]" />
              <button type="button" aria-label="Next dates" onClick={() => setCalendarStart((value) => addDays(value, 7))} className="grid size-12 place-items-center rounded-2xl border border-[#cbddec] text-[#365b80] hover:bg-[#edf5fc]"><ChevronRight className="size-5" /></button>
            </div>
          </div>

          <div className="border-b border-[#d9e6f2] px-5 py-5 sm:px-8">
            <p className="mb-4 text-sm font-bold tracking-[0.18em] text-[#365b80]">{monthRange}</p>
            <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
              {calendarDates.map((calendarDate) => {
                const isSelected = calendarDate === date;
                return <button key={calendarDate} type="button" onClick={() => { setDate(calendarDate); setSelected([]); }} className={`rounded-2xl border px-1 py-2 text-center transition ${isSelected ? "border-[#0b356b] bg-[#0b356b] text-white shadow-[0_8px_18px_rgba(11,53,107,0.2)]" : "border-[#cddded] bg-white text-[#365b80] hover:border-[#76a8d7] hover:bg-[#edf5fc]"}`}><span className="block text-[10px] font-semibold tracking-wide">{formatDayName(calendarDate)}</span><span className="mt-1 block text-lg font-bold">{new Date(`${calendarDate}T00:00:00Z`).getUTCDate()}</span></button>;
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[#d9e6f2] px-5 py-4 text-xs text-[#4f6d8d] sm:px-8">
            <span className="font-medium text-[#1b3b60]">Select one or more open slots</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#9dc4e7] bg-[#d6e8fa]" />Open</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-amber-300 bg-amber-100" />Pending</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#d8d9df] bg-[#e6e7eb]" />Booked</span>
            <span className="flex items-center gap-2"><span className="size-3 rounded border border-[#0b356b] bg-[#0b356b]" />Selected</span>
          </div>

          <div className="grid lg:grid-cols-[minmax(0,1fr)_370px]">
            <section aria-labelledby="availability-heading" className="min-w-0 px-5 py-6 sm:px-8">
              <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div><p className="mb-1 text-sm font-medium text-[#5d7895]">{COURTS.length} courts · {TIME_SLOTS.length} hours each day</p><h1 id="availability-heading" className="text-2xl font-bold tracking-tight">Available hours</h1></div>
                <p className="text-sm text-[#5d7895]">Open {BUSINESS.hours.toLowerCase()}</p>
              </div>

              {loadError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800" role="alert"><p>{loadError}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void refreshAvailability(date)}><RefreshCw />Try again</Button></div>
              ) : (
                <div className="overflow-x-auto" aria-busy={loading}>
                  <div className="min-w-[760px] space-y-2">
                    <div className="grid grid-cols-[112px_repeat(3,minmax(0,1fr))] gap-2 px-1 text-center text-sm font-bold text-[#1b3b60]"><div /><div>Court 1</div><div>Court 2</div><div>Court 3</div></div>
                    {TIME_SLOTS.map((time) => (
                      <div key={time} className="grid grid-cols-[112px_repeat(3,minmax(0,1fr))] items-center gap-2">
                        <div className="pr-2 text-right text-xs font-semibold leading-4 text-[#5d7895]">{formatTimeRange(time)}</div>
                        {COURTS.map((court) => {
                          const key = `${court.id}-${time}`;
                          const isReserved = reservedKeys.has(key);
                          const reservationStatus = reservationStatuses.get(key);
                          const isPast = isPastBookingSlot(date, time, clock);
                          const isSelected = selectedKeys.has(key);
                          return <button key={court.id} type="button" disabled={isReserved || isPast || loading} aria-pressed={isSelected} aria-label={`${court.name}, ${formatTimeRange(time)}, ${reservationStatus ?? (isPast ? "unavailable, time passed" : isSelected ? "selected" : "open")}`} onClick={() => setSelected((current) => current.some((selection) => selectionKey(selection) === key) ? current.filter((selection) => selectionKey(selection) !== key) : [...current, { courtId: court.id, startTime: time }])} className={`min-h-12 rounded-xl border px-2 py-2 text-xs font-bold tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2463a6] focus-visible:ring-offset-2 ${isSelected ? "border-[#0b356b] bg-[#0b356b] text-white shadow-[0_8px_18px_rgba(11,53,107,0.18)]" : isPast ? "cursor-not-allowed border-[#d8d9df] bg-[#e6e7eb] text-[#8a99a8]" : reservationStatus === "pending" ? "cursor-not-allowed border-amber-200 bg-amber-50 text-amber-700" : isReserved ? "cursor-not-allowed border-[#d8dfe8] bg-[#e6edf5] text-[#8a99a8]" : "border-[#9dc4e7] bg-[#d6e8fa] text-[#164f86] hover:border-[#2463a6] hover:bg-[#bedcf6]"}`}>{isSelected ? "SELECTED" : isPast ? "UNAVAILABLE" : reservationStatus === "pending" ? "PENDING" : isReserved ? "BOOKED" : "OPEN"}</button>;
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <aside className="border-t border-[#d9e6f2] bg-[#f7fbff] p-5 sm:p-7 lg:border-l lg:border-t-0">
              <form onSubmit={submit}>
                <p className="mb-1 text-sm font-medium text-[#5d7895]">Reservation details</p><h2 className="text-2xl font-bold tracking-tight">Your booking</h2>
                {selectedCount > 0 ? (
                  <div className="my-5 space-y-3 rounded-2xl border border-[#a9c9e7] bg-[#edf5fc] p-4 text-[#0b356b]">
                    <div className="flex items-start justify-between gap-3 border-b border-[#c9def2] pb-3">
                      <div><p className="font-bold">{selectedCount} hour{selectedCount === 1 ? "" : "s"} selected</p><p className="mt-1 text-sm text-[#365b80]">{formatBookingDate(date)} · {formatPeso(HOURLY_RATE)}/hour</p></div>
                      <Check className="size-5 text-[#2463a6]" />
                    </div>
                    {selectedByCourt.map(({ court, slots }) => (
                      <div key={court.id} className="rounded-xl border border-[#b9d5ee] bg-white p-3">
                        <div className="mb-2 flex items-center justify-between"><p className="font-bold">{court.name}</p><span className="text-sm font-semibold text-[#2463a6]">{formatPeso(slots.length * HOURLY_RATE)}</span></div>
                        <div className="space-y-2">
                          {slots.map((slot) => <div key={selectionKey(slot)} className="flex items-center justify-between gap-3 rounded-lg bg-[#e8f2fb] px-3 py-2 text-sm"><span>{formatTimeRange(slot.startTime)}</span><button type="button" aria-label={`Remove ${court.name} at ${formatTimeRange(slot.startTime)}`} onClick={() => setSelected((current) => current.filter((selection) => selectionKey(selection) !== selectionKey(slot)))} className="rounded-md p-1 text-[#2463a6] hover:bg-[#cfe4f8]"><X className="size-4" /></button></div>)}
                        </div>
                      </div>
                    ))}
                    <div className="flex items-end justify-between border-t border-[#b9d5ee] pt-3"><span className="text-sm font-semibold text-[#365b80]">Total payment</span><span className="text-2xl font-bold text-[#0b356b]">{formatPeso(totalAmount)}</span></div>
                  </div>
                ) : <div className="my-5 rounded-2xl border border-dashed border-[#b9cde2] bg-[#f7fbff] p-5 text-center text-sm text-[#5d7895]">Select one or more open court times to continue.</div>}
                <fieldset disabled={selectedCount === 0 || submitting} className="space-y-4 disabled:opacity-55">
                  <div><Label htmlFor="guest-name" className="mb-2">Full name</Label><Input id="guest-name" required autoComplete="name" value={guest.guestName} onChange={(event) => setGuest({ ...guest, guestName: event.target.value })} placeholder="Juan Dela Cruz" className="h-11" /></div>
                  <div><Label htmlFor="email" className="mb-2">Email</Label><Input id="email" type="email" required autoComplete="email" value={guest.email} onChange={(event) => setGuest({ ...guest, email: event.target.value })} placeholder="juan@example.com" className="h-11" /></div>
                  <div><Label htmlFor="phone" className="mb-2">Mobile number</Label><Input id="phone" type="tel" required inputMode="numeric" minLength={11} maxLength={11} pattern="[0-9]{11}" title="Enter exactly 11 digits." autoComplete="tel" value={guest.phone} onChange={(event) => setGuest({ ...guest, phone: event.target.value.replace(/\D/g, "").slice(0, 11) })} placeholder="09XXXXXXXXX" className="h-11" /></div>
                  <div><Label htmlFor="players" className="mb-2">Number of players</Label><Select value={guest.playerCount} onValueChange={(value) => setGuest({ ...guest, playerCount: value })}><SelectTrigger id="players" className="h-11 w-full"><SelectValue /></SelectTrigger><SelectContent>{[1,2,3,4,5,6,7,8].map((count) => <SelectItem key={count} value={String(count)}>{count} player{count === 1 ? "" : "s"}</SelectItem>)}</SelectContent></Select></div>
                  <Button type="submit" size="lg" className="mt-2 h-12 w-full bg-[#0b356b] text-white hover:bg-[#08284f]">{submitting ? "Submitting…" : <>Request reservation · {formatPeso(totalAmount)} <ChevronRight /></>}</Button>
                </fieldset>
                <div className="mt-5 flex items-start gap-3 border-t border-[#d9e6f2] pt-5 text-xs leading-5 text-[#6b87a3]"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#2463a6]" /><p>Your contact details are used only for this reservation and court updates.</p></div>
              </form>
            </aside>
          </div>
        </section>

        <section className="grid gap-5 px-2 py-6 text-sm text-[#4f6d8d] sm:grid-cols-2 sm:px-4 lg:grid-cols-4">
          <p className="flex items-start gap-2"><Clock3 className="mt-0.5 size-4 shrink-0 text-[#2463a6]" /><span><span className="block font-semibold text-[#1b3b60]">Court hours</span>{BUSINESS.hours}</span></p>
          <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-[#2463a6]" /><span><span className="block font-semibold text-[#1b3b60]">Location</span>{BUSINESS.location}</span></p>
          <p className="flex items-start gap-2"><Phone className="mt-0.5 size-4 shrink-0 text-[#2463a6]" /><span><span className="block font-semibold text-[#1b3b60]">Contact</span><a href={`tel:${BUSINESS.contactNo}`} className="hover:underline">{BUSINESS.contactNo}</a></span></p>
          <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-[#2463a6]" /><span><span className="block font-semibold text-[#1b3b60]">Booking</span>One-hour reservations with owner approval</span></p>
        </section>
      </div>

      <Dialog open={Boolean(confirmation)} onOpenChange={(open) => !open && setConfirmation(null)}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-md">
          <div className="bg-[#0b356b] px-6 py-7 text-white"><span className="mb-4 grid size-11 place-items-center rounded-full bg-[#9dc4e7] text-[#0b356b]"><Clock3 className="size-6" /></span><DialogHeader><DialogTitle className="text-2xl">Request received</DialogTitle><DialogDescription className="text-white/65">Your selected court times are being held while the owner reviews your request.</DialogDescription></DialogHeader></div>
          {confirmation ? <div className="space-y-4 px-6 py-6"><div className="rounded-xl bg-[#e8f2fb] p-4"><p className="text-xs font-medium uppercase tracking-[0.12em] text-[#2463a6]">Request code</p><p className="mt-1 text-xl font-semibold tracking-wide">{confirmation.confirmationCode}</p></div><dl className="grid grid-cols-[100px_1fr] gap-y-3 text-sm"><dt className="text-muted-foreground">Status</dt><dd className="font-medium text-amber-700">Awaiting payment review</dd><dt className="text-muted-foreground">Courts</dt><dd className="font-medium">{new Set(confirmation.selections.map((selection) => selection.courtId)).size}</dd><dt className="text-muted-foreground">Time slots</dt><dd className="font-medium">{confirmation.selections.length} hour{confirmation.selections.length === 1 ? "" : "s"} · {formatPeso(confirmation.selections.length * HOURLY_RATE)}</dd><dt className="text-muted-foreground">Date</dt><dd className="font-medium">{formatBookingDate(confirmation.bookingDate)}</dd><dt className="text-muted-foreground">Players</dt><dd className="font-medium">{confirmation.playerCount}</dd></dl><div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><p className="font-semibold">Payment proof required within 1 hour</p><p className="mt-1">Upload your payment screenshot so the owner can review your request.</p><a href={confirmation.paymentUrl} className="mt-3 inline-flex rounded-lg bg-[#0b356b] px-4 py-2 font-medium text-white hover:bg-[#082a57]">Upload payment proof</a></div><p className="text-xs leading-5 text-muted-foreground">Keep this request code for your records. The reservation is not confirmed until the owner approves your payment proof.</p></div> : null}
          <DialogFooter className="px-6 pb-6"><Button className="w-full bg-[#0b356b] text-white" onClick={() => setConfirmation(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Toaster position="top-center" richColors />
    </main>
  );
}
