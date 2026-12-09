import React from "react";
import { DirectoryView } from "@/components/DirectoryView";
import {
  getEntities,
  getScorecards,
  getEnrichedClaims,
  getMetadata,
} from "@/lib/data";

const _dirMeta = getMetadata();

export const metadata = {
  title: "Directory & Claims Archive — AI Claims Radar",
  description: `Browse all ${_dirMeta.total_persons} US & China AI leaders, ${_dirMeta.total_official_labs} official frontier labs, and all ${_dirMeta.total_claims} verbatim-verified 4-layer claims (2022–2026).`,
};

export default function DirectoryPage() {
  const meta = getMetadata();
  const entities = getEntities();
  const scorecards = getScorecards();
  const enrichedClaims = getEnrichedClaims();

  return (
    <DirectoryView
      metadata={meta}
      entities={entities}
      scorecards={scorecards}
      enrichedClaims={enrichedClaims}
    />
  );
}
