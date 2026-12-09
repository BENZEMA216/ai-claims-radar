import React from "react";
import { HomeDashboard } from "@/components/HomeDashboard";
import {
  getEnrichedClaims,
  getEntities,
  getMetadata,
  getScorecards,
} from "@/lib/data";

export default function HomePage() {
  const metadata = getMetadata();
  const entities = getEntities();
  const scorecards = getScorecards();
  const enrichedClaims = getEnrichedClaims();

  return (
    <HomeDashboard
      metadata={metadata}
      entities={entities}
      scorecards={scorecards}
      enrichedClaims={enrichedClaims}
    />
  );
}
