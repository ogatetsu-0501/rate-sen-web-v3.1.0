import { LIGHTNING_IMPACT_POINT, SPLIT_Y_FEET_Y } from "./openingTimeline";
import type { EffectParticle, NormalizedPoint } from "./openingTimeline";

/** 1回の演出だけが持つ火花・煙の状態と描画。時間の進行は呼び出し元が管理する。 */
export function createOpeningParticles(activeStageElement: HTMLElement) {
  const particles: EffectParticle[] = [];
  let lastTravelSparkTimestamp = 0;

  function spawnSparkBurst(point: NormalizedPoint, direction: number, count = 18): void {
    const rect = activeStageElement.getBoundingClientRect();
    for (let index = 0; index < count; index += 1) {
      const spread = (index / Math.max(1, count - 1) - 0.5) * Math.PI * 1.3;
      const speed = rect.width * (0.16 + (index % 5) * 0.014);
      particles.push({
        x: point.x * rect.width,
        y: point.y * rect.height,
        velocityX: Math.cos(direction + spread) * speed,
        velocityY: Math.sin(direction + spread) * speed,
        lifeSeconds: 0,
        maxLifeSeconds: 0.34 + (index % 4) * 0.035,
        size: 1.4 + (index % 3) * 0.8,
        kind: "spark",
      });
    }
  }

  function spawnTravelSparks(splitYCenterX: number, direction: number, elapsedMs: number): void {
    if (elapsedMs - lastTravelSparkTimestamp < 34) {
      return;
    }
    lastTravelSparkTimestamp = elapsedMs;
    const rect = activeStageElement.getBoundingClientRect();
    const originX = splitYCenterX * rect.width;
    const originY = SPLIT_Y_FEET_Y * rect.height;

    for (let index = 0; index < 2; index += 1) {
      const speed = rect.width * (0.11 + index * 0.035);
      particles.push({
        x: originX,
        y: originY + index * 3,
        velocityX: -direction * speed,
        velocityY: rect.height * (0.025 + index * 0.012),
        lifeSeconds: 0,
        maxLifeSeconds: 0.24 + index * 0.04,
        size: 1.5 + index,
        kind: "spark",
      });
    }
  }

  function spawnSmoke(): void {
    const rect = activeStageElement.getBoundingClientRect();
    const impactX = LIGHTNING_IMPACT_POINT.x * rect.width;
    const impactY = LIGHTNING_IMPACT_POINT.y * rect.height;

    // 着弾点から左右へ広がる濃い煙と、上へ昇る薄い煙を混ぜて立体感を出します。
    for (let index = 0; index < 30; index += 1) {
      const normalizedIndex = index / 29;
      const spread = (normalizedIndex - 0.5) * Math.PI * 0.92;
      const speed = rect.width * (0.018 + (index % 6) * 0.0045);
      const upwardBias = rect.height * (0.028 + (index % 5) * 0.008);
      particles.push({
        x: impactX + Math.sin(index * 2.17) * rect.width * 0.012,
        y: impactY + Math.cos(index * 1.73) * rect.height * 0.008,
        velocityX: Math.sin(spread) * speed,
        velocityY: -upwardBias - Math.cos(spread) * rect.height * 0.01,
        lifeSeconds: 0,
        maxLifeSeconds: 1.0 + (index % 7) * 0.085,
        size: 18 + (index % 8) * 5.5,
        kind: "smoke",
      });
    }
  }

  function updateAndDrawParticles(context: CanvasRenderingContext2D, deltaSeconds: number): void {
    const rect = activeStageElement.getBoundingClientRect();
    for (let index = particles.length - 1; index >= 0; index -= 1) {
      const particle = particles[index];
      particle.lifeSeconds += deltaSeconds;
      if (particle.lifeSeconds >= particle.maxLifeSeconds) {
        particles.splice(index, 1);
        continue;
      }

      const progress = particle.lifeSeconds / particle.maxLifeSeconds;
      if (particle.kind === "spark") {
        particle.velocityY += rect.height * 0.24 * deltaSeconds;
        particle.velocityX *= Math.exp(-2.6 * deltaSeconds);
        particle.velocityY *= Math.exp(-1.5 * deltaSeconds);
        particle.x += particle.velocityX * deltaSeconds;
        particle.y += particle.velocityY * deltaSeconds;

        context.save();
        context.globalAlpha = 1 - progress;
        context.strokeStyle = index % 3 === 0 ? "#ffffff" : "#ffad22";
        context.lineWidth = particle.size;
        context.beginPath();
        context.moveTo(particle.x, particle.y);
        context.lineTo(
          particle.x - particle.velocityX * 0.025,
          particle.y - particle.velocityY * 0.025,
        );
        context.stroke();
        context.restore();
        continue;
      }

      particle.velocityX *= Math.exp(-0.72 * deltaSeconds);
      particle.velocityY *= Math.exp(-0.34 * deltaSeconds);
      particle.x += particle.velocityX * deltaSeconds;
      particle.y += particle.velocityY * deltaSeconds;
      const smokeRadius = particle.size * (0.68 + progress * 1.9);
      const smokeGradient = context.createRadialGradient(
        particle.x - smokeRadius * 0.18,
        particle.y - smokeRadius * 0.2,
        smokeRadius * 0.08,
        particle.x,
        particle.y,
        smokeRadius,
      );
      const smokeOpacity = (1 - progress) * (0.44 - progress * 0.12);
      smokeGradient.addColorStop(0, `rgba(196,196,196,${smokeOpacity * 0.78})`);
      smokeGradient.addColorStop(0.38, `rgba(112,112,112,${smokeOpacity})`);
      smokeGradient.addColorStop(0.78, `rgba(46,46,46,${smokeOpacity * 0.64})`);
      smokeGradient.addColorStop(1, "rgba(0,0,0,0)");
      context.save();
      context.fillStyle = smokeGradient;
      context.beginPath();
      context.arc(particle.x, particle.y, smokeRadius, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }

  return { spawnSparkBurst, spawnTravelSparks, spawnSmoke, updateAndDrawParticles };
}
