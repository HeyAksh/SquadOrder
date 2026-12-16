import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { HostBadgeSpacer } from "@/components/HostBadgeSpacer";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SquadOrder — order together, split fair",
  description: "One shared cart for your hostel floor. One delivery fee. A fair split for everyone.",
};

export const viewport: Viewport = { themeColor: "#ff5a1f", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${jakarta.variable} font-sans antialiased`}>
        <HostBadgeSpacer />
        {children}
      </body>
    </html>
  );
}
