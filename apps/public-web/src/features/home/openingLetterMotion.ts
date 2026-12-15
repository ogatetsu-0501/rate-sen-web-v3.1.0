import {
  SETTLE_PINNED_ROTATION_OPTIONS,
  advancePinnedRotation,
  applyAngularImpulse,
  getHorizontalImpactShakeX,
  getSmashMotion,
  radiansToDegrees,
  timelineProgress,
} from "./openingPhysics";
import {
  BASE_DROP_END_MS,
  COLLISION_X,
  PINNED_LETTER_PIVOTS,
  RIGHT_IMPACT_SHAKE_END_MS,
  SOURCE_CANVAS_SIZE,
  SPLIT_Y_FINAL_CENTER_X,
  SPLIT_Y_RETURN_START_MS,
  SPLIT_Y_RIGHT_IMPACT_MS,
  SPLIT_Y_STOP_MS,
  createPinnedLetterBodies,
} from "./openingTimeline";
import { getSplitYMotion } from "./openingSplitYMotion";
import type { createOpeningParticles } from "./openingParticles";
import type { PinnedLetterKey, PinnedLetters } from "./types";

type OpeningParticleActions = ReturnType<typeof createOpeningParticles>;
type OpeningLayerRef<T> = { readonly current: T };

interface OpeningLetterMotionOptions {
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

/** 着地・文字の衝突・回転を1フレームずつ進め、終了や描画処理には依存しません。 */
export function createOpeningLetterMotion({
  activeStageElement, activeVisualElement, activeBaseDropElement, activeRightImpactFlashElement,
  pinnedLetterRefs, splitYMotionRef, splitYFaceRef, splitYThicknessRef, placeholderYRef, spawnSparkBurst, spawnTravelSparks,
}: OpeningLetterMotionOptions) {
  const letterBodies = createPinnedLetterBodies();
  const collided = new Set<string>();
  let hasAppliedLandingImpulse = false;
  let placeholderCollisionElapsedMs = -1;

  function triggerPinnedCollision(key: PinnedLetterKey, impulse: number): void {
    applyAngularImpulse(letterBodies[key], impulse);
    spawnSparkBurst(PINNED_LETTER_PIVOTS[key], 0, 20);
  }

  function updatePinnedLetters(deltaSeconds: number, elapsedMs: number): void {
    const isSettling = elapsedMs >= 2700;
    const options = isSettling ? SETTLE_PINNED_ROTATION_OPTIONS : undefined;

    for (const key of Object.keys(letterBodies) as PinnedLetterKey[]) {
      advancePinnedRotation(letterBodies[key], deltaSeconds, options);
      const element = pinnedLetterRefs.current[key];
      if (element) {
        element.style.transform = `rotate(${radiansToDegrees(letterBodies[key].angleRadians)}deg)`;
      }
    }
  }

  function updateBaseDrop(elapsedMs: number): void {
    if (elapsedMs < BASE_DROP_END_MS) {
      const progress = timelineProgress(elapsedMs, 0, BASE_DROP_END_MS);
      const acceleratedProgress = progress ** 2.25;
      const translateViewportHeight = -92 * (1 - acceleratedProgress);
      activeBaseDropElement.style.transform = `translateY(${translateViewportHeight}vh)`;
      return;
    }

    const bounceProgress = timelineProgress(elapsedMs, BASE_DROP_END_MS, 610);
    const bouncePixels = Math.sin(bounceProgress * Math.PI * 3) * 11 * (1 - bounceProgress);
    activeBaseDropElement.style.transform = `translateY(${bouncePixels}px)`;

    if (!hasAppliedLandingImpulse) {
      hasAppliedLandingImpulse = true;
      applyAngularImpulse(letterBodies["letter-b"], 2.6);
      applyAngularImpulse(letterBodies["letter-e-left"], -2.2);
      applyAngularImpulse(letterBodies["letter-r"], 2.4);
      applyAngularImpulse(letterBodies["letter-a"], -1.9);
      applyAngularImpulse(letterBodies["letter-t"], 2.1);
      applyAngularImpulse(letterBodies["letter-e-right"], -2.0);
    }
  }

  function updateSplitY(elapsedMs: number): number {
    const motion = getSplitYMotion(elapsedMs);
    const motionElement = splitYMotionRef.current;
    const faceElement = splitYFaceRef.current;
    const thicknessElement = splitYThicknessRef.current;
    const rect = activeStageElement.getBoundingClientRect();

    if (!motionElement || !faceElement || !thicknessElement) {
      return motion.centerX;
    }

    const translateX = (motion.centerX - SPLIT_Y_FINAL_CENTER_X) * rect.width;
    motionElement.style.opacity = motion.isVisible ? "1" : "0";
    motionElement.style.transform = `translateX(${translateX}px) rotateZ(${motion.tiltDegrees}deg)`;
    faceElement.style.transform = `perspective(900px) rotateY(${motion.spinDegrees}deg)`;

    const angleRadians = motion.spinDegrees * Math.PI / 180;
    const edgeVisibility = 1 - Math.abs(Math.cos(angleRadians));
    thicknessElement.style.opacity = `${edgeVisibility * 0.96}`;
    thicknessElement.style.transform = `translateX(-50%) scaleX(${0.45 + edgeVisibility * 0.72})`;

    if (motion.direction) {
      spawnTravelSparks(motion.centerX, motion.direction, elapsedMs);
    }

    return motion.centerX;
  }

  function updateCollisions(splitYCenterX: number, elapsedMs: number): void {
    if (elapsedMs < SPLIT_Y_RIGHT_IMPACT_MS) {
      if (splitYCenterX >= COLLISION_X["letter-b"] && !collided.has("letter-b")) {
        collided.add("letter-b");
        triggerPinnedCollision("letter-b", 39);
      }
      if (splitYCenterX >= COLLISION_X["letter-e-left"] && !collided.has("letter-e-left")) {
        collided.add("letter-e-left");
        triggerPinnedCollision("letter-e-left", 43);
      }
      if (splitYCenterX >= COLLISION_X["y-placeholder"] && !collided.has("y-placeholder")) {
        collided.add("y-placeholder");
        placeholderCollisionElapsedMs = elapsedMs;
        spawnSparkBurst({ x: 681 / SOURCE_CANVAS_SIZE, y: 730 / SOURCE_CANVAS_SIZE }, 0, 26);
      }
      if (splitYCenterX >= COLLISION_X["letter-r"] && !collided.has("letter-r")) {
        collided.add("letter-r");
        triggerPinnedCollision("letter-r", 41);
      }
      return;
    }

    const isReturning = elapsedMs >= SPLIT_Y_RETURN_START_MS && elapsedMs <= SPLIT_Y_STOP_MS;
    if (isReturning && splitYCenterX <= COLLISION_X["letter-r-return"] && !collided.has("letter-r-return")) {
      collided.add("letter-r-return");
      triggerPinnedCollision("letter-r", 32);
    }
  }

  function updatePlaceholderY(elapsedMs: number): void {
    const element = placeholderYRef.current;
    if (!element) {
      return;
    }

    if (!collided.has("y-placeholder")) {
      element.style.opacity = "1";
      element.style.visibility = "visible";
      element.style.transform = "translate(0, 0) rotate(0deg) scale(1)";
      return;
    }

    const collisionStartMs = placeholderCollisionElapsedMs;
    if (collisionStartMs < 0) {
      return;
    }
    const smashProgress = timelineProgress(elapsedMs, collisionStartMs, collisionStartMs + 600);
    const motion = getSmashMotion(smashProgress);
    element.style.opacity = `${motion.opacity}`;
    element.style.transform = `translate(${motion.translateXViewportWidth}vw, ${motion.translateYViewportHeight}vh) rotate(${motion.rotationDegrees}deg) scale(${motion.scale})`;
    if (smashProgress >= 1) {
      element.style.visibility = "hidden";
    }
  }

  function updateRightImpact(elapsedMs: number): void {
    const isImpactActive =
      elapsedMs >= SPLIT_Y_RIGHT_IMPACT_MS &&
      elapsedMs <= RIGHT_IMPACT_SHAKE_END_MS;

    if (!isImpactActive) {
      activeVisualElement.style.transform = "translateX(0)";
      activeRightImpactFlashElement.style.opacity = "0";
      return;
    }

    const impactProgress = timelineProgress(
      elapsedMs,
      SPLIT_Y_RIGHT_IMPACT_MS,
      RIGHT_IMPACT_SHAKE_END_MS,
    );

    const maxShakeAmplitude = Math.min(
      30,
      activeStageElement.getBoundingClientRect().width * 0.03,
    );

    const shakeX = getHorizontalImpactShakeX(
      impactProgress,
      maxShakeAmplitude,
    );

    activeVisualElement.style.transform = `translateX(${shakeX}px)`;

    // 衝突直後に一気に白くなり、短時間で消える全画面フラッシュです。
    const flashOpacity = Math.sin(impactProgress * Math.PI) * 0.68;
    activeRightImpactFlashElement.style.opacity = `${flashOpacity}`;
  }

  return (elapsedMs: number, deltaSeconds: number): void => {
    updateBaseDrop(elapsedMs);
    const splitYCenterX = updateSplitY(elapsedMs);
    updateCollisions(splitYCenterX, elapsedMs);
    updatePlaceholderY(elapsedMs);
    updatePinnedLetters(deltaSeconds, elapsedMs);
    updateRightImpact(elapsedMs);
  };
}
