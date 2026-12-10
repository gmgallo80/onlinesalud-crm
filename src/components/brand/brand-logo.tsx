import { cn } from "@/lib/utils";

export type BrandLogoVariant = "light" | "dark";

type BrandLogoProps = {
  /**
   * light = white wordmark for dark backgrounds
   * dark = dark wordmark for light backgrounds (switches to white in dark mode)
   */
  variant?: BrandLogoVariant;
  className?: string;
  /** Kept for compatibility with the old image logo; the inline SVG needs no preload. */
  priority?: boolean;
};

/**
 * Opciones de Salud: monogram "OS" in a round seal + wordmark (Nunito, var --font-logo).
 * Same artwork as public/brand/logo.svg and the public website.
 */
export function BrandLogo({ variant = "dark", className }: BrandLogoProps) {
  const ink = variant === "light" ? "text-white" : "text-[#10201f] dark:text-white";
  const tint = variant === "light" ? "text-[#8fe0d7]" : "text-[#0e7c7b] dark:text-[#8fe0d7]";
  return (
    <svg
      viewBox="0 0 400 64"
      role="img"
      aria-label="Opciones de Salud"
      className={cn("h-8 w-auto max-w-full", className)}
      style={{ aspectRatio: "400 / 64" }}
    >
      <circle cx="32" cy="32" r="32" fill="#0e7c7b" />
      <circle cx="24" cy="32" r="10" stroke="#e1f2f1" strokeWidth="5" fill="none" />
      <path
        d="M48 24 C46 20 38 20 38 26 C38 32 49 31 49 38 C49 44 40 45 37 40"
        stroke="#f2a33a"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
      />
      <text x="78" y="44" fontSize="34" style={{ fontFamily: "var(--font-logo), Nunito, Arial, sans-serif" }}>
        <tspan fontWeight="900" className={cn("fill-current", ink)}>
          Opciones
        </tspan>
        <tspan fontWeight="600" className={cn("fill-current", tint)}>
          {" "}de Salud
        </tspan>
      </text>
    </svg>
  );
}
