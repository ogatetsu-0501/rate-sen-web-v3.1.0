import { waitForOpeningImages } from "./waitForOpeningImages";
import { useEffect, useRef, useState } from "react";
import {
  easeOutCubic,
  timelineProgress,
} from "./openingPhysics";
import { createOpeningParticles } from "./openingParticles";
import { createOpeningCanvas } from "./openingCanvas";
import { updateOpeningFinale } from "./openingFinale";
import { createOpeningLetterMotion } from "./openingLetterMotion";
import { OPENING_CROP_LAYOUT } from "./openingCropLayout";
import {
  LIGHTNING_DROP_START_MS,
  LIGHTNING_IMPACT_POINT,
  LIGHTNING_LAND_MS,
  OPENING_DURATION_MS,
} from "./openingTimeline";
import type { PinnedLetterKey } from "./openingTimeline";

const OPENING_LOAD_TIMEOUT_MS = 4_000;

type OpeningState =
  | { status: "loading"; progress: number }
  | { status: "ready" | "hidden" };

export function useTopOpeningAnimation() {
  const [opening, setOpening] = useState<OpeningState>({ status: "loading", progress: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const baseDropRef = useRef<HTMLDivElement>(null);
  const effectsCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightImpactFlashRef = useRef<HTMLDivElement>(null);
  const splitYMotionRef = useRef<HTMLDivElement>(null);
  const splitYFaceRef = useRef<HTMLDivElement>(null);
  const splitYThicknessRef = useRef<HTMLDivElement>(null);
  const placeholderYRef = useRef<HTMLDivElement>(null);
  const hoodRef = useRef<HTMLDivElement>(null);
  const eyesRef = useRef<HTMLDivElement>(null);
  const lightningBigRef = useRef<HTMLDivElement>(null);
  const accessoryRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pinnedLetterRefs = useRef<Record<PinnedLetterKey, HTMLDivElement | null>>({
    "letter-b": null,
    "letter-e-left": null,
    "letter-r": null,
    "letter-a": null,
    "letter-t": null,
    "letter-e-right": null,
  });

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      setOpening({ status: "hidden" });
      return undefined;
    }

    const stageElement = stageRef.current;
    const visualElement = visualRef.current;
    const baseDropElement = baseDropRef.current;
    const effectsCanvas = effectsCanvasRef.current;
    const rightImpactFlashElement = rightImpactFlashRef.current;

    const hasOpeningElements = !!stageElement && !!visualElement
      && !!baseDropElement && !!effectsCanvas && !!rightImpactFlashElement;
    if (!hasOpeningElements) {
      return undefined;
    }

    const activeStageElement: HTMLDivElement = stageElement;
    const activeVisualElement: HTMLDivElement = visualElement;
    const activeBaseDropElement: HTMLDivElement = baseDropElement;
    const activeEffectsCanvas: HTMLCanvasElement = effectsCanvas;
    const activeRightImpactFlashElement: HTMLDivElement = rightImpactFlashElement;

    document.body.classList.add("top-opening-active");

    const { spawnSparkBurst, spawnTravelSparks, spawnSmoke, updateAndDrawParticles } =
      createOpeningParticles(activeStageElement);
    const updateLetterMotion = createOpeningLetterMotion({
      activeStageElement, activeVisualElement, activeBaseDropElement, activeRightImpactFlashElement,
      pinnedLetterRefs, splitYMotionRef, splitYFaceRef, splitYThicknessRef, placeholderYRef, spawnSparkBurst, spawnTravelSparks,
    });
    const { resizeCanvas, drawFrameEffects } =
      createOpeningCanvas(activeStageElement, activeEffectsCanvas, updateAndDrawParticles);
    let animationFrameId = 0;
    let isCancelled = false;
    const imageWait = new AbortController();
    let loadingTimeoutId = 0;
    let startTimestamp = 0;
    let previousTimestamp = 0;
    let hasSpawnedLightningSmoke = false;

    function updateLightning(elapsedMs: number): void {
      const element = lightningBigRef.current;
      if (!element) {
        return;
      }

      if (elapsedMs < LIGHTNING_DROP_START_MS) {
        element.style.opacity = "0";
        element.style.transform = `translateY(${-132 * OPENING_CROP_LAYOUT["lightning-big"].translatePercentMultiplierY}%) scaleY(1.12)`;
        element.style.filter = "none";
        return;
      }

      if (elapsedMs <= LIGHTNING_LAND_MS) {
        const progress = easeOutCubic(timelineProgress(elapsedMs, LIGHTNING_DROP_START_MS, LIGHTNING_LAND_MS));
        const fadeProgress = Math.min(1, progress * 2.25);
        const stretch = 1.12 - progress * 0.12;
        element.style.opacity = `${fadeProgress}`;
        element.style.transform = `translateY(${-132 * OPENING_CROP_LAYOUT["lightning-big"].translatePercentMultiplierY * (1 - progress)}%) scaleY(${stretch})`;
        element.style.filter = "none";
        return;
      }

      const settleProgress = easeOutCubic(timelineProgress(elapsedMs, LIGHTNING_LAND_MS, LIGHTNING_LAND_MS + 150));
      const impactSquash = Math.sin(settleProgress * Math.PI) * 0.055;
      element.style.opacity = "1";
      element.style.transform = `translateY(0) scaleY(${1 + impactSquash}) scaleX(${1 - impactSquash * 0.35})`;
      element.style.filter = "none";

      if (!hasSpawnedLightningSmoke) {
        hasSpawnedLightningSmoke = true;
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI / 2, 42);
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI * 0.12, 20);
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI * 0.88, 20);
        spawnSmoke();
      }
    }

    function updateHoodAndEyes(elapsedMs: number): void {
      const hoodProgress = easeOutCubic(timelineProgress(elapsedMs, 2800, 3050));
      const eyesProgress = easeOutCubic(timelineProgress(elapsedMs, 2860, 3100));
      if (hoodRef.current) {
        hoodRef.current.style.opacity = `${hoodProgress}`;
        hoodRef.current.style.transform = `translateY(${6 * OPENING_CROP_LAYOUT.hood.translatePercentMultiplierY * (1 - hoodProgress)}%)`;
      }
      if (eyesRef.current) {
        eyesRef.current.style.opacity = `${eyesProgress}`;
        eyesRef.current.style.transform = `translateY(${5 * OPENING_CROP_LAYOUT.eyes.translatePercentMultiplierY * (1 - eyesProgress)}%)`;
      }
    }

    function renderFrame(timestamp: number): void {
      if (!startTimestamp) {
        startTimestamp = timestamp;
        previousTimestamp = timestamp;
      }

      const elapsedMs = timestamp - startTimestamp;
      const deltaSeconds = Math.min(0.033, Math.max(0.001, (timestamp - previousTimestamp) / 1000));
      previousTimestamp = timestamp;
      const context = resizeCanvas();

      updateLetterMotion(elapsedMs, deltaSeconds);
      updateLightning(elapsedMs);
      updateHoodAndEyes(elapsedMs);
      const blackMaskOpacity = updateOpeningFinale(
        elapsedMs, pinnedLetterRefs.current, splitYMotionRef.current, accessoryRefs.current, lightningBigRef.current,
      );

      if (context) {
        drawFrameEffects(
          context,
          deltaSeconds,
          blackMaskOpacity,
          elapsedMs,
        );
      }

      if (elapsedMs >= OPENING_DURATION_MS) {
        finishOpening();
        return;
      }

      animationFrameId = window.requestAnimationFrame(renderFrame);
    }

    /**
     * 画像のデコード完了後にNOW LOADING表示を閉じ、次の描画フレームから
     * タイムラインを0msとして開始します。読み込み時間はOPの尺に含めません。
     */
    async function prepareAndStartOpening(): Promise<void> {
      await waitForOpeningImages(activeStageElement, imageWait.signal, (progress) => {
        setOpening(current => current.status === "loading" && current.progress !== progress
          ? { status: "loading", progress }
          : current);
      });
      if (isCancelled) {
        return;
      }

      window.clearTimeout(loadingTimeoutId);
      setOpening({ status: "ready" });

      animationFrameId = window.requestAnimationFrame(() => {
        if (isCancelled) {
          return;
        }
        startTimestamp = 0;
        previousTimestamp = 0;
        animationFrameId = window.requestAnimationFrame(renderFrame);
      });
    }

    function releaseOpening() {
      isCancelled = true;
      imageWait.abort();
      window.clearTimeout(loadingTimeoutId);
      window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener("keydown", skipOnEscape);
      document.body.classList.remove("top-opening-active");
    }

    function finishOpening() {
      releaseOpening();
      setOpening({ status: "hidden" });
    }

    function skipOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") finishOpening();
    }

    window.addEventListener("keydown", skipOnEscape);
    loadingTimeoutId = window.setTimeout(finishOpening, OPENING_LOAD_TIMEOUT_MS);
    void prepareAndStartOpening();

    return releaseOpening;
  }, []);

  return {
    isVisible: opening.status !== "hidden",
    isOpeningReady: opening.status === "ready",
    loadingProgress: opening.status === "loading" ? opening.progress : 100,
    stageRef,
    visualRef,
    baseDropRef,
    effectsCanvasRef,
    rightImpactFlashRef,
    splitYMotionRef,
    splitYFaceRef,
    splitYThicknessRef,
    placeholderYRef,
    hoodRef,
    eyesRef,
    lightningBigRef,
    accessoryRefs,
    pinnedLetterRefs,
  };
}
