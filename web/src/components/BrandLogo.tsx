import React from "react";

interface BrandLogoProps {
  variant?: "default" | "compact";
  className?: string;
}

/**
 * Refined modern sans-serif editorial wordmark (`ai claims radar.`) on warm paper.
 */
export function BrandLogo({
  variant = "default",
  className = "",
}: BrandLogoProps) {
  const isCompact = variant === "compact";

  return (
    <span
      className={`inline-flex items-baseline font-sans tracking-[-0.025em] select-none ${
        isCompact ? "text-xs" : "text-[14.5px]"
      } ${className}`}
    >
      <span className="font-normal text-inkDim">ai</span>
      <span className="mx-[3px] font-semibold text-ink">claims</span>
      <span className="font-normal text-inkDim">radar</span>
      <span className="font-bold text-ink" aria-hidden="true">
        .
      </span>
    </span>
  );
}
