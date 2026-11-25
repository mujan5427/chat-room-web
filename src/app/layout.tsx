import type { Metadata } from "next";
import { Providers } from "@/app/providers";
import "@/lib/env";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chat Room",
  description: "每一段連結，從一句話開始。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" className="h-full antialiased">
      <body className="min-h-full"><Providers>{children}</Providers></body>
    </html>
  );
}
