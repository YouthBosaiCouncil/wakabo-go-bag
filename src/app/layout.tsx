import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import "./globals.css";
import "@/modules/admin/results.css";

const display = localFont({
  src: "./rounded.woff2",
  display: "swap",
  variable: "--font-rounded",
  weight: "900",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: process.env.NEXT_PUBLIC_APP_NAME || "防災もちだしバッグ",
  description:
    process.env.NEXT_PUBLIC_APP_DESCRIPTION ||
    "避難するときに大切なものを選んで、みんなの持ち出し袋と比べてみよう。",
  robots: "index, follow",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="ja" className={display.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          enableSystem
          defaultTheme="system"
          enableColorScheme={false}
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
