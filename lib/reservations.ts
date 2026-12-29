export const COURTS = [
  { id: "court-1", name: "Court 1", surface: "Championship blue" },
  { id: "court-2", name: "Court 2", surface: "Championship blue" },
  { id: "court-3", name: "Court 3", surface: "Championship blue" },
] as const;

// The booking screen uses the hourly rate shown in the supplied design reference.
export const HOURLY_RATE = 150;

const OPENING_HOUR = 8;
const CLOSING_HOUR = 2;
const SLOT_COUNT = (CLOSING_HOUR - OPENING_HOUR + 24) % 24;

export const TIME_SLOTS = Array.from({ length: SLOT_COUNT }, (_, index) => {
  const hour = (OPENING_HOUR + index) % 24;
  return `${String(hour).padStart(2, "0")}:00`;
});

export type CourtId = (typeof COURTS)[number]["id"];

export type ReservedSlot = {
  courtId: CourtId;
  startTime: string;
  status: "pending" | "confirmed";
};

export type ReservationSelection = Omit<ReservedSlot, "status">;

export type BookingDetails = {
  courtId: CourtId;
  bookingDate: string;
  startTime: string;
  guestName: string;
  email: string;
  phone: string;
  playerCount: number;
};

export type BatchBookingDetails = Omit<BookingDetails, "courtId" | "startTime"> & {
  selections: ReservationSelection[];
};

export type BookingRequestReceipt = BookingDetails & {
  confirmationCode: string;
  status: "pending";
  selections: ReservationSelection[];
};

export function todayIso() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function formatBookingDate(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function formatTime(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return new Intl.DateTimeFormat("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(2026, 0, 1, hour, minute));
}

export function formatTimeRange(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  const nextHour = `${String((hour + 1) % 24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return `${formatTime(value)} – ${formatTime(nextHour)}`;
}

export function courtName(courtId: CourtId) {
  return COURTS.find((court) => court.id === courtId)?.name ?? courtId;
}
