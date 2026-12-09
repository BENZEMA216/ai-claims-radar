import type { Metadata } from "next";
import { AuditWorkbenchView } from "@/components/AuditWorkbenchView";
import {
  getAuditRound4Ids,
  getCalibrationV2,
  getCalibrationV3,
  getCalibrationV31,
  getCalibrationV4R7,
  getEnrichedClaims,
  getEntities,
  getMetadata,
  getRecallBenchmark,
} from "@/lib/data";
import type { EnrichedClaim } from "@/lib/types";

export const metadata: Metadata = {
  title:
    "Human Audit & Recall Workbench (Round 4 + Dual 100% Recall + v4 R7/v3/v2 Diff) — AI Claims Radar",
  description:
    "Keyboard-driven single-screen human audit workbench for Round 4 50-claim Waves 5–9 expansion audit, Dual 100% External Wiki & 10-Doc Recall Audit, Calibration v4 Rule R7 + v3.1/v3 Diff Ledger, and historical Calibration v2 Diff Ledger.",
};

export default function AuditPage() {
  const datasetMeta = getMetadata();
  const entities = getEntities();
  const calibrationV4R7 = getCalibrationV4R7();
  const calibrationV31 = getCalibrationV31();
  const calibrationV3 = getCalibrationV3();
  const calibrationV2 = getCalibrationV2();
  const recallBenchmark = getRecallBenchmark();
  const round4Ids = getAuditRound4Ids();
  const enrichedMap = new Map<string, EnrichedClaim>(
    getEnrichedClaims().map((item) => [item.claim.id, item])
  );

  const round4Items: EnrichedClaim[] = [];
  for (const id of round4Ids) {
    const match = enrichedMap.get(id);
    if (match) round4Items.push(match);
  }

  return (
    <AuditWorkbenchView
      round4Items={round4Items}
      calibrationV4R7={calibrationV4R7}
      calibrationV31={calibrationV31}
      calibrationV3={calibrationV3}
      calibrationV2={calibrationV2}
      recallBenchmark={recallBenchmark}
      entities={entities}
      asOfDate={datasetMeta.as_of_date}
    />
  );
}
