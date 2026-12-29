import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const reservations = sqliteTable(
  "reservations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    confirmationCode: text("confirmation_code").notNull().unique(),
    courtId: text("court_id").notNull(),
    bookingDate: text("booking_date").notNull(),
    startTime: text("start_time").notNull(),
    guestName: text("guest_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    playerCount: integer("player_count").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    requestGroupCode: text("request_group_code"),
    paymentDeadline: integer("payment_deadline"),
    paymentProofKey: text("payment_proof_key"),
    paymentProofMimeType: text("payment_proof_mime_type"),
    paymentProofUploadedAt: integer("payment_proof_uploaded_at"),
  },
  (table) => [
    uniqueIndex("idx_reservations_active_slot")
      .on(table.bookingDate, table.courtId, table.startTime)
      .where(sql`${table.status} IN ('pending', 'confirmed')`),
    index("idx_reservations_booking_date").on(table.bookingDate),
  ],
);
