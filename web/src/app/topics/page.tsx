import React from "react";
import { TopicsMatrixView } from "@/components/TopicsMatrixView";
import { getEnrichedClaims } from "@/lib/data";

export default function TopicsPage() {
  const enrichedClaims = getEnrichedClaims();
  return <TopicsMatrixView enrichedClaims={enrichedClaims} />;
}
