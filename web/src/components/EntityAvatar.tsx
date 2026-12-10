"use client";

import React, { useEffect, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import { getEntityAvatar, getLogoPlateColor } from "@/lib/avatarMap";
import { withBasePath } from "@/lib/basePath";
import { formatEntityDisplayName } from "@/lib/format";
import { getEntityMonogram } from "@/lib/powerIndex";
import type { Entity } from "@/lib/types";

interface EntityAvatarProps {
  entity: Entity;
  size?: number;
  ringColor?: string;
  ringStyle?: "solid" | "dashed" | "dotted";
  ringWidth?: number;
  className?: string;
}

/**
 * Lush editorial circular portrait/logo medallion on warm archival paper (v22):
 * crisp 2.5px pure-white halo ring + whisper-thin rim + soft ambient drop shadow (ZERO black/dashed borders!).
 */
export function EntityAvatar({
  entity,
  size = 36,
  className = "",
}: EntityAvatarProps) {
  const { lang } = useLanguage();
  const avatar = getEntityAvatar(entity.id);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatar?.src]);

  const monogram = getEntityMonogram(entity);
  const showImage = Boolean(avatar && !imgFailed);
  const isLogo = avatar?.kind === "logo";
  const fontSize = Math.max(
    8,
    Math.round(size * (monogram.length >= 3 ? 0.28 : 0.34))
  );
  const padPx = size >= 34 ? 2.5 : 2;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-white select-none ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        padding: `${padPx}px`,
        boxShadow:
          "0 2px 5px rgba(24, 20, 14, 0.11), 0 0 0 1px rgba(24, 20, 14, 0.08)",
      }}
    >
      {showImage && avatar ? (
        <span
          className="relative block h-full w-full overflow-hidden rounded-full"
          style={{
            backgroundColor: isLogo ? getLogoPlateColor(entity.id) : "#F3F0E9",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={withBasePath(avatar.src)}
            alt={formatEntityDisplayName(entity, lang)}
            width={size}
            height={size}
            loading="eager"
            decoding="async"
            onError={() => setImgFailed(true)}
            className={`h-full w-full rounded-full ${
              isLogo ? "object-cover" : "object-cover object-top"
            }`}
          />
        </span>
      ) : (
        <span
          className="flex h-full w-full items-center justify-center rounded-full bg-band font-sans font-semibold text-ink"
          style={{
            fontSize: `${fontSize}px`,
            lineHeight: 1,
          }}
        >
          {monogram}
        </span>
      )}
    </span>
  );
}
