import React from "react";
import { notFound } from "next/navigation";
import { ClaimAnatomyView } from "@/components/ClaimAnatomyView";
import {
  getClaimById,
  getClaims,
  getEnrichedClaimsForEntity,
  getEntityById,
  getLatestVerificationForClaim,
} from "@/lib/data";

export function generateStaticParams() {
  return getClaims().map((c) => ({ id: c.id }));
}

export default async function ClaimPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const claim = getClaimById(id);
  if (!claim) notFound();

  const entity = getEntityById(claim.entity_id) ?? null;
  const verification = getLatestVerificationForClaim(claim.id);
  const relatedClaims = getEnrichedClaimsForEntity(claim.entity_id).filter(
    (item) => item.claim.id !== claim.id
  );
  const supersededClaim = claim.supersedes_claim_id
    ? getClaimById(claim.supersedes_claim_id) ?? null
    : null;

  return (
    <ClaimAnatomyView
      claim={claim}
      entity={entity}
      verification={verification}
      relatedClaims={relatedClaims}
      supersededClaim={supersededClaim}
    />
  );
}
