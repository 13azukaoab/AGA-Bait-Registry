import type { Metadata, Viewport } from "next";
import { Noto_Sans_Thai } from "next/font/google";
import "./globals.css";
import { Clarity } from "@/components/analytics/Clarity";
import { ServiceWorkerRegister } from "@/components/shell/ServiceWorkerRegister";
import { APP_ICONS, APP_THEME_COLOR } from "@/lib/pwa/appIcons";

// ฟอนต์ Noto Sans Thai (SPEC §3) — ผูกเป็น CSS variable ใช้ใน globals.css
const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  display: "swap",
  variable: "--font-noto-sans-thai",
});

export const metadata: Metadata = {
  title: "AGA Bait Registry",
  description: "ระบบทะเบียนบริการ Bait — Advance Group Asia (AGA)",
  manifest: "/manifest.webmanifest",
  // ไอคอนสร้างโดย scripts/build-app-icons.mjs (ชื่อไฟล์มี hash กัน cache เก่า) · favicon.ico อยู่ที่ public/favicon.ico
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: APP_ICONS.favicon32, sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: APP_ICONS.appleTouch, sizes: "180x180", type: "image/png" }],
  },
  applicationName: "AGA Bait Registry",
  appleWebApp: {
    capable: true,
    title: "AGA Bait",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: APP_THEME_COLOR,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: สคริปต์ธีม (components/shell/ThemeScript) ตั้ง data-theme บน <html>
    // ก่อน React hydrate เพื่อไม่ให้หน้ากะพริบ — React เลยเห็น attribute ที่ server ไม่ได้ render
    // (ไม่กระทบผู้ใช้ แค่กัน warning ใน dev · ผลเฉพาะ attribute ของ <html> ไม่ลามถึงลูก)
    <html lang="th" suppressHydrationWarning>
      <body className={notoSansThai.variable}>
        {children}
        <Clarity />
        {/* ลงทะเบียน service worker ทุกหน้า แบบจับ error เอง (next.config.ts register: false) */}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
