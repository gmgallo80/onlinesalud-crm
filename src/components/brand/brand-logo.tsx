import { withBase } from "@/lib/base-path";
import Image from "next/image";

import { cn } from "@/lib/utils";

export type BrandLogoVariant = "light" | "dark";

type BrandLogoProps = {
  /**
   * light = white wordmark for dark backgrounds
   * dark = dark wordmark for light backgrounds
   */
  variant?: BrandLogoVariant;
  className?: string;
  priority?: boolean;
};

const LOGO_SRC: Record<BrandLogoVariant, string> = {
  light: withBase("/brand/onbroker-logo-light.svg"),
  dark: withBase("/brand/onbroker-logo-dark.svg"),
};

/** Asset intrinsic size (220×40). Always preserve aspect-ratio. */
const LOGO_WIDTH = 220;
const LOGO_HEIGHT = 40;

export function BrandLogo({
  variant = "dark",
  className,
  priority,
}: BrandLogoProps) {
  const cls = cn("h-7 w-auto object-contain object-left sm:h-8", className);
  if (variant === "dark") {
    // On light surfaces; swaps to the white wordmark in dark mode.
    return (
      <>
        <Image src={LOGO_SRC.dark} alt="ON BROKER" unoptimized width={LOGO_WIDTH} height={LOGO_HEIGHT} priority={priority} className={cn(cls, "dark:hidden")} />
        <Image src={LOGO_SRC.light} alt="ON BROKER" unoptimized width={LOGO_WIDTH} height={LOGO_HEIGHT} priority={priority} className={cn(cls, "hidden dark:block")} />
      </>
    );
  }
  return (
    <Image
      src={LOGO_SRC[variant]}
      alt="ON BROKER"
      unoptimized
      width={LOGO_WIDTH}
      height={LOGO_HEIGHT}
      priority={priority}
      className={cn("h-7 w-auto object-contain object-left sm:h-8", className)}
    />
  );
}
