import type { Metadata } from "next";
import { MethodologyView } from "@/components/MethodologyView";
import {
  getCalibrationV2,
  getCalibrationV3,
  getCalibrationV31,
  getCalibrationV4R7,
  getCoverageLedger,
  getEntities,
  getMetadata,
  getRecallBenchmark,
} from "@/lib/data";

export const metadata: Metadata = {
  title: "Methodology, Precision & Recall Certification — AI Claims Radar",
  description:
    "Dual Precision + Recall scientific quality certification, exhaustive 25-lab coverage ledger, anti-selection-bias scoring protocol, and open external audit schema.",
};

export default function MethodologyPage() {
  const datasetMeta = getMetadata();
  const ledger = getCoverageLedger();
  const calibrationV2 = getCalibrationV2();
  const calibrationV3 = getCalibrationV3();
  const calibrationV31 = getCalibrationV31();
  const calibrationV4R7 = getCalibrationV4R7();
  const recallBenchmark = getRecallBenchmark();
  const entities = getEntities();

  return (
    <MethodologyView
      metadata={datasetMeta}
      ledger={ledger}
      calibrationV2={calibrationV2}
      calibrationV3={calibrationV3}
      calibrationV31={calibrationV31}
      calibrationV4R7={calibrationV4R7}
      recallBenchmark={recallBenchmark}
      entities={entities}
    />
  );
}
