import { getD1 } from "@/db";
import { notifyNewReservation } from "@/lib/reservation-email";
import { expireUnpaidReservations, PAYMENT_WINDOW_MS } from "@/lib/reservation-expiration";
import {
  COURTS,
  TIME_SLOTS,
  type BatchBookingDetails,
  type BookingDetails,
  isPastBookingSlot,
  type ReservationSelection,
  type ReservedSlot,
  todayIso,
} from "@/lib/reservations";

const courtIds = new Set(COURTS.map((court) => court.id));
const validTimes = new Set(TIME_SLOTS);

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected error";
  if (message.includes("UNIQUE constraint failed")) {
    return "That court time was just reserved. Please choose another slot.";
  }
  if (message.includes("no such table")) {
    return "Reservations are temporarily unavailable while the booking calendar is being prepared.";
  }
  return "We could not save your reservation. Please try again.";
}

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date)) {
    return Response.json({ error: "A valid date is required." }, { status: 400 });
  }

  try {
    await expireUnpaidReservations();
    const result = await getD1()
      .prepare(
        `SELECT court_id AS courtId, start_time AS startTime, status
         FROM reservations
         WHERE booking_date = ? AND status IN ('pending', 'confirmed')
         ORDER BY start_time, court_id`,
      )
      .bind(date)
      .all<ReservedSlot>();

    return Response.json({ reservations: result.results });
  } catch (error) {
    return Response.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await expireUnpaidReservations();
    const payload = (await request.json()) as Partial<BookingDetails> &
      Partial<Pick<BatchBookingDetails, "selections">>;
    const guestName = payload.guestName?.trim() ?? "";
    const email = payload.email?.trim().toLowerCase() ?? "";
    const phone = payload.phone?.trim() ?? "";
    const playerCount = Number(payload.playerCount);
    const today = todayIso();
    const selections: ReservationSelection[] = Array.isArray(payload.selections)
      ? payload.selections.map((selection) => ({
          courtId: selection.courtId,
          startTime: selection.startTime,
        }))
      : payload.courtId && payload.startTime
        ? [{ courtId: payload.courtId, startTime: payload.startTime }]
        : [];
    const uniqueSelectionKeys = new Set(
      selections.map((selection) => `${selection.courtId}-${selection.startTime}`),
    );

    if (
      !payload.bookingDate ||
      !isIsoDate(payload.bookingDate) ||
      payload.bookingDate < today ||
      selections.length === 0 ||
      uniqueSelectionKeys.size !== selections.length ||
      selections.some(
        (selection) =>
          !courtIds.has(selection.courtId) ||
          !validTimes.has(selection.startTime) ||
          isPastBookingSlot(payload.bookingDate ?? "", selection.startTime),
      ) ||
      guestName.length < 2 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      !/^\d{11}$/.test(phone) ||
      !Number.isInteger(playerCount) ||
      playerCount < 1 ||
      playerCount > 8
    ) {
      return Response.json(
        { error: "Please complete all reservation details with valid information." },
        { status: 400 },
      );
    }

    const requestGroupCode = `PB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const createdAt = Date.now();
    const paymentDeadline = createdAt + PAYMENT_WINDOW_MS;
    // Each selected slot is stored as its own reservation row. The confirmation
    // code has a unique index, so suffix each row while keeping a shared prefix
    // that makes one multi-slot request easy to recognize in the admin view.
    const confirmationCodes = selections.map(
      (_, index) => `${requestGroupCode}-${String(index + 1).padStart(2, "0")}`,
    );
    const database = getD1();
    const statements = selections.map((selection, index) =>
      database
        .prepare(
          `INSERT INTO reservations
            (confirmation_code, court_id, booking_date, start_time, guest_name, email, phone, player_count, status, created_at, request_group_code, payment_deadline)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        )
        .bind(
          confirmationCodes[index],
          selection.courtId,
          payload.bookingDate,
          selection.startTime,
          guestName,
          email,
          phone,
          playerCount,
          createdAt,
          requestGroupCode,
          paymentDeadline,
        ),
    );
    await database.batch(statements);

    const firstSelection = selections[0];
    const reservation = {
      confirmationCode: confirmationCodes[0],
      courtId: firstSelection.courtId,
      bookingDate: payload.bookingDate,
      startTime: firstSelection.startTime,
      guestName,
      email,
      phone,
      playerCount,
      status: "pending" as const,
      selections,
      paymentDeadline,
      paymentUrl: new URL(`/payment?code=${encodeURIComponent(confirmationCodes[0])}`, request.url).toString(),
    };
    await notifyNewReservation(reservation);

    return Response.json({ reservation }, { status: 201 });
  } catch (error) {
    const message = errorMessage(error);
    return Response.json(
      { error: message },
      { status: message.startsWith("That court time") ? 409 : 500 },
    );
  }
}
