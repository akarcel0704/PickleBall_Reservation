import type { Metadata, Viewport } from "next";
import { BUSINESS } from "@/lib/business";
import { COURTS } from "@/lib/reservations";
import "./globals.css";

export const metadata: Metadata = {
  title: `${BUSINESS.name} | Pickleball Court Reservations`,
  description: `Reserve one of ${BUSINESS.name}'s ${COURTS.length} pickleball courts online.`,
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-PH">
      <body className="antialiased">{children}</body>
    </html>
  );
}
