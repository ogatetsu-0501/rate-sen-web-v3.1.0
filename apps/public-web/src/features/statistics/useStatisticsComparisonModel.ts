import { useMemo } from "react";
import type { PartsData } from "@shared/types";
import type { BeyFeatureType } from "@public/lib/beyFeatures";
import type { DecryptedTournamentData } from "@public/lib/privateTournamentData";
import {
  buildFeatureOptions, buildRatingRange, buildStatisticsPerspectiveMatches, filterMatchesByFeature,
  filterReferenceMatches, summarizeComparisonMatches,
} from "./authenticatedStatistics";
import { scoreComparisonChart, winRateComparisonChart } from "./statisticsComparisonCharts";

interface StatisticsComparisonModelOptions {
  decryptedTournaments: DecryptedTournamentData[];
  selectedPlayerId: string;
  parts: PartsData;
  rangeMin: string;
  rangeMax: string;
  featureType: BeyFeatureType;
  requestedFeatureKey: string;
}

function optionalNumber(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** 受け取った戦績から比較表示用の値だけを計算する。データ取得や画面更新は行わない。 */
export function useStatisticsComparisonModel({
  decryptedTournaments, selectedPlayerId, parts, rangeMin, rangeMax, featureType, requestedFeatureKey,
}: StatisticsComparisonModelOptions) {
  const range = useMemo(
    () => buildRatingRange(optionalNumber(rangeMin), optionalNumber(rangeMax)),
    [rangeMax, rangeMin],
  );

  const allMatches = useMemo(
    () => buildStatisticsPerspectiveMatches(decryptedTournaments),
    [decryptedTournaments],
  );
  const ownMatches = useMemo(
    () => allMatches.filter((match) => match.actorId === selectedPlayerId),
    [allMatches, selectedPlayerId],
  );
  const referenceMatches = useMemo(
    () => filterReferenceMatches(allMatches, selectedPlayerId, range),
    [allMatches, range, selectedPlayerId],
  );
  const allReferenceMatches = useMemo(
    () => allMatches.filter((match) => match.actorId !== selectedPlayerId),
    [allMatches, selectedPlayerId],
  );

  const ownSummary = useMemo(() => summarizeComparisonMatches(ownMatches), [ownMatches]);
  const referenceSummary = useMemo(
    () => summarizeComparisonMatches(referenceMatches),
    [referenceMatches],
  );
  const allSummary = useMemo(
    () => summarizeComparisonMatches(allReferenceMatches),
    [allReferenceMatches],
  );

  const featureOptions = useMemo(
    () => buildFeatureOptions(ownMatches, parts, featureType),
    [featureType, ownMatches, parts],
  );

  const selectedFeature = featureOptions.find((feature) => feature.key === requestedFeatureKey)
    ?? featureOptions.at(0)
    ?? null;
  const featureKey = selectedFeature?.key ?? "";
  const ownFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(ownMatches, parts, featureType, featureKey)),
    [featureKey, featureType, ownMatches, parts],
  );
  const referenceFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(referenceMatches, parts, featureType, featureKey)),
    [featureKey, featureType, parts, referenceMatches],
  );
  const allFeatureSummary = useMemo(
    () => summarizeComparisonMatches(filterMatchesByFeature(allReferenceMatches, parts, featureType, featureKey)),
    [allReferenceMatches, featureKey, featureType, parts],
  );

  const overallChart = useMemo(
    () => winRateComparisonChart(ownSummary, referenceSummary, allSummary, range.label),
    [allSummary, ownSummary, range.label, referenceSummary],
  );
  const scoreChart = useMemo(
    () => scoreComparisonChart(ownSummary, referenceSummary, allSummary, range.label),
    [allSummary, ownSummary, range.label, referenceSummary],
  );
  const featureChart = useMemo(
    () => winRateComparisonChart(
      ownFeatureSummary,
      referenceFeatureSummary,
      allFeatureSummary,
      range.label,
    ),
    [allFeatureSummary, ownFeatureSummary, range.label, referenceFeatureSummary],
  );

  return {
    range, featureOptions, selectedFeature, featureKey, ownSummary, referenceSummary, allSummary,
    ownFeatureSummary, referenceFeatureSummary, allFeatureSummary, overallChart, scoreChart, featureChart,
  };
}
