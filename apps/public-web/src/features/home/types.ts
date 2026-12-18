import type { Ref } from "react";
import type {
  NoticeEntry,
  PublicStatisticsData,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import type { PageKey } from "@public/features/navigation/types";

import type { createOpeningParticles } from "./openingParticles";

export interface HomeViewProps {
  animationKey: number;
  notices: NoticeEntry[];
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
  statistics: PublicStatisticsData;
  playerNames: Map<string, string>;
  onNavigate: (page: PageKey) => void;
  onOpenNews?: () => void;
  newsMoreButtonRef?: Ref<HTMLButtonElement>;
}

/** 固定点を持つ文字の回転状態です。角度と角速度だけを保持し、平行移動はさせません。 */
export interface PinnedRotationBody {
  angleRadians: number;
  angularVelocity: number;
}

export type PinnedLetterKey = "letter-b" | "letter-e-left" | "letter-r" | "letter-a" | "letter-t" | "letter-e-right";
export type PinnedLetters = Record<PinnedLetterKey, HTMLDivElement | null>;

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface EffectParticle {
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  lifeSeconds: number;
  maxLifeSeconds: number;
  size: number;
  kind: "spark" | "smoke";
}

export interface FlickerStep {
  untilMs: number;
  strength: number;
}

export interface PinnedRotationOptions {
  damping: number;
  returnStrength: number;
}

export interface ContinuousSpinOptions {
  startMs: number;
  stopMs: number;
  rotations: number;
}

export type DrawOpeningParticles = (context: CanvasRenderingContext2D, deltaSeconds: number) => void;

type OpeningParticleActions = ReturnType<typeof createOpeningParticles>;
type OpeningLayerRef<T> = { readonly current: T };

export interface OpeningLetterMotionOptions {
  activeStageElement: HTMLDivElement;
  activeVisualElement: HTMLDivElement;
  activeBaseDropElement: HTMLDivElement;
  activeRightImpactFlashElement: HTMLDivElement;
  pinnedLetterRefs: OpeningLayerRef<PinnedLetters>;
  splitYMotionRef: OpeningLayerRef<HTMLDivElement | null>;
  splitYFaceRef: OpeningLayerRef<HTMLDivElement | null>;
  splitYThicknessRef: OpeningLayerRef<HTMLDivElement | null>;
  placeholderYRef: OpeningLayerRef<HTMLDivElement | null>;
  spawnSparkBurst: OpeningParticleActions["spawnSparkBurst"];
  spawnTravelSparks: OpeningParticleActions["spawnTravelSparks"];
}
