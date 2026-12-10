import { withBase } from "@/lib/base-path";
import type { Metadata, Viewport } from "next";
import { Montserrat, Nunito, Nunito_Sans } from "next/font/google";
import { ThemeProvider } from "@/components/theme/theme-provider";

import "./globals.css";

/**
 * Brand typography fallbacks (official faces not licensed in-repo):
 * - Display ← Louis George Cafe Negrita → Nunito Sans
 * - Body    ← Avenir LT Std 35 Light   → Montserrat
 * See public/brand/README.md
 */
const displayFont = Nunito_Sans({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const logoFont = Nunito({
  variable: "--font-logo",
  subsets: ["latin"],
  weight: ["600", "900"],
  display: "swap",
});

const bodyFont = Montserrat({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  ),
  title: {
    default: "Opciones de Salud CRM",
    template: "%s | Opciones de Salud CRM",
  },
  description: "CRM de Opciones de Salud para la venta de planes de medicina prepaga.",
  icons: { icon: withBase("/brand/icon.svg") },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${displayFont.variable} ${logoFont.variable} ${bodyFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans font-normal">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
