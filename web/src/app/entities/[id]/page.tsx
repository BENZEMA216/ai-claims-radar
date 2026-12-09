import React from "react";
import { notFound } from "next/navigation";
import { EntityProfileView } from "@/components/EntityProfileView";
import {
  getEnrichedClaimsForEntity,
  getEntities,
  getEntityById,
  getMetadata,
  getScorecardForEntity,
} from "@/lib/data";

export function generateStaticParams() {
  return getEntities().map((e) => ({ id: e.id }));
}

export default async function EntityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const entity = getEntityById(id);
  if (!entity) notFound();

  const scorecard = getScorecardForEntity(entity.id);
  const claims = getEnrichedClaimsForEntity(entity.id);
  const metadata = getMetadata();

  return (
    <EntityProfileView
      entity={entity}
      scorecard={scorecard}
      claims={claims}
      minSampleThreshold={metadata.min_sample_threshold}
      totalEntities={metadata.total_entities}
    />
  );
}
