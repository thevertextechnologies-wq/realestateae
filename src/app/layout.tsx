import type { Metadata } from "next";
import localFont from "next/font/local";
import { APP_NAME } from "@/lib/config";
import "./globals.css";

const vinSans = localFont({
  variable: "--font-vinsans",
  src: [
    { path: "../fonts/VinSansPro-Light.woff2", weight: "300" },
    { path: "../fonts/VinSansPro-Regular.woff2", weight: "400" },
    { path: "../fonts/VinSansPro-Medium.woff2", weight: "500" },
    { path: "../fonts/VinSansPro-SemiBold.woff2", weight: "600" },
    { path: "../fonts/VinSansPro-Bold.woff2", weight: "700" },
    { path: "../fonts/VinSansPro-ExtraBold.woff2", weight: "800" },
  ],
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: "CRM for Dubai real estate brokerages",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={vinSans.variable}>
      <body>{children}</body>
    </html>
  );
}
