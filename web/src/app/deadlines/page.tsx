import React from "react";
import { DeadlinesRadarView } from "@/components/DeadlinesRadarView";
import { getEnrichedClaims, getMetadata } from "@/lib/data";

export default function DeadlinesPage() {
  const enrichedClaims = getEnrichedClaims();
  const metadata = getMetadata();

  return (
    <DeadlinesRadarView
      enrichedClaims={enrichedClaims}
      asOfDate={metadata.as_of_date}
    />
  );
}
