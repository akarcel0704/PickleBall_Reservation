import { env } from "cloudflare:workers";
import {
  courtName,
  formatBookingDate,
  formatTimeRange,
  type CourtId,
  type ReservationSelection,
} from "@/lib/reservations";

export type ReservationEmailDetails = {
  confirmationCode: string;
  courtId: CourtId;
  bookingDate: string;
  startTime: string;
  guestName: string;
  email: string;
  phone: string;
  playerCount: number;
  selections: ReservationSelection[];
  paymentDeadline?: number;
  paymentUrl?: string;
};

type ReservationStatus = "pending" | "confirmed" | "declined" | "cancelled";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const SENDER_NAME = "Paddle Bay";

function escapeHtml(value: string) {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        character
      ] ?? character,
  );
}

function reservationSummary(reservation: ReservationEmailDetails) {
  const slots = reservation.selections.map(
    (selection) => `${courtName(selection.courtId)} · ${formatTimeRange(selection.startTime)}`,
  );
  return { date: formatBookingDate(reservation.bookingDate), slots };
}

function textSlots(slots: string[]) {
  return slots.map((slot) => `- ${slot}`).join("\n");
}

function htmlSlots(slots: string[]) {
  return `<ul>${slots.map((slot) => `<li>${escapeHtml(slot)}</li>`).join("")}</ul>`;
}

function parseSender(from: string) {
  const match = from.match(/^(.+?)\s*<([^>]+)>$/);
  return {
    name: SENDER_NAME,
    email: match ? match[2].trim() : from.trim(),
  };
}

async function sendEmail(to: string, subject: string, text: string, html: string) {
  const apiKey = env.BREVO_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!to.trim() || !apiKey || !from) {
    console.warn("Reservation email skipped because the recipient or email configuration is missing.");
    return;
  }

  try {
    const response = await fetch(BREVO_URL, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: parseSender(from),
        to: [{ email: to.trim() }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
    });

    if (!response.ok) {
      console.error("Reservation email provider rejected the message.", response.status);
    }
  } catch (error) {
    console.error("Reservation email could not be sent.", error);
  }
}

export async function notifyNewReservation(reservation: ReservationEmailDetails) {
  const summary = reservationSummary(reservation);
  const safeName = escapeHtml(reservation.guestName);
  const safeCode = escapeHtml(reservation.confirmationCode);
  const safeDate = escapeHtml(summary.date);
  const slotsText = textSlots(summary.slots);
  const slotsHtml = htmlSlots(summary.slots);
  const paymentText = reservation.paymentUrl
    ? `Upload your payment screenshot within 1 hour here: ${reservation.paymentUrl}`
    : "Upload your payment screenshot within 1 hour from the booking confirmation page.";
  const paymentHtml = reservation.paymentUrl
    ? `<p><strong>Payment required:</strong> Upload your payment screenshot within 1 hour using <a href="${escapeHtml(reservation.paymentUrl)}">this payment upload page</a>.</p>`
    : "<p><strong>Payment required:</strong> Upload your payment screenshot within 1 hour from the booking confirmation page.</p>";

  await Promise.all([
    sendEmail(
      reservation.email,
      `Reservation request received · ${reservation.confirmationCode}`,
      `Hi ${reservation.guestName},\n\nWe received your Paddle Bay reservation request. It is pending owner approval.\n\nRequest code: ${reservation.confirmationCode}\nDate: ${summary.date}\nSlots:\n${slotsText}\nPlayers: ${reservation.playerCount}\n\n${paymentText}\nIf payment proof is not uploaded within 1 hour, the request will be declined automatically.`,
      `<p>Hi ${safeName},</p><p>We received your Paddle Bay reservation request. It is <strong>pending owner approval</strong>.</p><p><strong>Request code:</strong> ${safeCode}<br><strong>Date:</strong> ${safeDate}<br><strong>Slots:</strong></p>${slotsHtml}<p><strong>Players:</strong> ${reservation.playerCount}</p>${paymentHtml}<p>If payment proof is not uploaded within 1 hour, the request will be declined automatically.</p>`,
    ),
    sendEmail(
      env.OWNER_EMAIL?.trim() || env.ADMIN_EMAIL?.trim() || "",
      `New reservation request · ${reservation.confirmationCode}`,
      `A new Paddle Bay reservation request is pending approval.\n\nGuest: ${reservation.guestName}\nEmail: ${reservation.email}\nPhone: ${reservation.phone}\nRequest code: ${reservation.confirmationCode}\nDate: ${summary.date}\nSlots:\n${slotsText}\nPlayers: ${reservation.playerCount}\n\nReview it in the admin dashboard: /admin`,
      `<p>A new Paddle Bay reservation request is <strong>pending approval</strong>.</p><p><strong>Guest:</strong> ${safeName}<br><strong>Email:</strong> ${escapeHtml(reservation.email)}<br><strong>Phone:</strong> ${escapeHtml(reservation.phone)}<br><strong>Request code:</strong> ${safeCode}<br><strong>Date:</strong> ${safeDate}<br><strong>Slots:</strong></p>${slotsHtml}<p><strong>Players:</strong> ${reservation.playerCount}</p><p>Review it in the admin dashboard at <a href="/admin">/admin</a>.</p>`,
    ),
  ]);
}

export async function notifyReservationStatus(
  reservation: ReservationEmailDetails,
  status: ReservationStatus,
) {
  const summary = reservationSummary(reservation);
  const safeName = escapeHtml(reservation.guestName);
  const safeCode = escapeHtml(reservation.confirmationCode);
  const safeDate = escapeHtml(summary.date);
  const slotsText = textSlots(summary.slots);
  const slotsHtml = htmlSlots(summary.slots);
  const statusCopy = {
    pending: {
      label: "pending owner approval",
      subject: "Reservation is pending review",
      nextStep: "The owner will review your request and you will receive another email when it is approved or declined.",
    },
    confirmed: {
      label: "confirmed",
      subject: "Reservation confirmed",
      nextStep: "Your court is booked. Please keep your request code for your records.",
    },
    declined: {
      label: "declined",
      subject: "Reservation request declined",
      nextStep: "The court time has been released. You may submit a new request for another available time.",
    },
    cancelled: {
      label: "cancelled",
      subject: "Reservation cancelled",
      nextStep: "The court time has been released. You may submit a new request for another available time.",
    },
  }[status];

  const customerEmail = sendEmail(
    reservation.email,
    `${statusCopy.subject} · ${reservation.confirmationCode}`,
    `Hi ${reservation.guestName},\n\nYour Paddle Bay reservation request is now ${statusCopy.label}.\n\nRequest code: ${reservation.confirmationCode}\nDate: ${summary.date}\nSlots:\n${slotsText}\n\n${statusCopy.nextStep}`,
    `<p>Hi ${safeName},</p><p>Your Paddle Bay reservation request is now <strong>${statusCopy.label}</strong>.</p><p><strong>Request code:</strong> ${safeCode}<br><strong>Date:</strong> ${safeDate}<br><strong>Slots:</strong></p>${slotsHtml}<p>${escapeHtml(statusCopy.nextStep)}</p>`,
  );

  const adminConfirmationEmail =
    status === "confirmed"
      ? sendEmail(
          env.ADMIN_EMAIL?.trim() || "",
          `Confirmed reservation · ${reservation.confirmationCode}`,
          `A reservation has been confirmed.\n\nGuest: ${reservation.guestName}\nEmail: ${reservation.email}\nPhone: ${reservation.phone}\nRequest code: ${reservation.confirmationCode}\nDate: ${summary.date}\nSlots:\n${slotsText}\nPlayers: ${reservation.playerCount}`,
          `<p>A reservation has been <strong>confirmed</strong>.</p><p><strong>Guest:</strong> ${safeName}<br><strong>Email:</strong> ${escapeHtml(reservation.email)}<br><strong>Phone:</strong> ${escapeHtml(reservation.phone)}<br><strong>Request code:</strong> ${safeCode}<br><strong>Date:</strong> ${safeDate}<br><strong>Slots:</strong></p>${slotsHtml}<p><strong>Players:</strong> ${reservation.playerCount}</p>`,
        )
      : Promise.resolve();

  await Promise.all([customerEmail, adminConfirmationEmail]);
}
