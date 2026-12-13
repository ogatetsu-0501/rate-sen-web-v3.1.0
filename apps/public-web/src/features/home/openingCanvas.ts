import { timelineProgress } from "./openingPhysics";
import { LIGHTNING_IMPACT_POINT, LIGHTNING_LAND_MS } from "./openingTimeline";

type DrawOpeningParticles = (context: CanvasRenderingContext2D, deltaSeconds: number) => void;

function drawLightningImpact(context: CanvasRenderingContext2D, rect: DOMRect, elapsedMs: number): void {
  if (elapsedMs < LIGHTNING_LAND_MS || elapsedMs > LIGHTNING_LAND_MS + 430) {
    return;
  }

  const progress = timelineProgress(elapsedMs, LIGHTNING_LAND_MS, LIGHTNING_LAND_MS + 430);
  const impactX = LIGHTNING_IMPACT_POINT.x * rect.width;
  const impactY = LIGHTNING_IMPACT_POINT.y * rect.height;
  const flashOpacity = (1 - progress) ** 2;
  const radius = rect.width * (0.018 + progress * 0.15);
  const gradient = context.createRadialGradient(impactX, impactY, 0, impactX, impactY, radius);
  gradient.addColorStop(0, `rgba(255,255,255,${0.95 * flashOpacity})`);
  gradient.addColorStop(0.16, `rgba(255,221,150,${0.92 * flashOpacity})`);
  gradient.addColorStop(0.45, `rgba(255,157,0,${0.48 * flashOpacity})`);
  gradient.addColorStop(1, "rgba(255,157,0,0)");

  context.save();
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(impactX, impactY, radius, 0, Math.PI * 2);
  context.fill();

  // 二重の衝撃波で地面へ電気が叩きつけられた感触を出します。
  const ringOpacity = (1 - progress) * 0.78;
  context.strokeStyle = `rgba(255,196,82,${ringOpacity})`;
  context.shadowColor = "rgba(255,157,0,0.8)";
  context.shadowBlur = 18;
  context.lineWidth = Math.max(1, 5 * (1 - progress));
  context.beginPath();
  context.ellipse(impactX, impactY, radius * 0.92, radius * 0.28, 0, 0, Math.PI * 2);
  context.stroke();
  context.globalAlpha = 0.52;
  context.beginPath();
  context.ellipse(impactX, impactY, radius * 1.28, radius * 0.38, 0, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

/** Canvas の解像度と重ね順だけを管理し、フレームの進行とは分離します。 */
export function createOpeningCanvas(
  stage: HTMLDivElement, canvas: HTMLCanvasElement, updateAndDrawParticles: DrawOpeningParticles,
) {
  function resizeCanvas(): CanvasRenderingContext2D | null {
    const rect = stage.getBoundingClientRect();
    const devicePixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * devicePixelRatio));
    const height = Math.max(1, Math.round(rect.height * devicePixelRatio));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }

    const context = canvas.getContext("2d");
    if (!context) {
      return null;
    }
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    return context;
  }

  function drawFrameEffects(
    context: CanvasRenderingContext2D,
    deltaSeconds: number,
    blackMaskOpacity: number,
    elapsedMs: number,
  ): void {
    const rect = stage.getBoundingClientRect();
    context.clearRect(0, 0, rect.width, rect.height);
    updateAndDrawParticles(context, deltaSeconds);

    // 稲妻画像そのものだけを使い、追加の蛇行・分岐電撃は描画しません。

    drawLightningImpact(context, rect, elapsedMs);

    if (blackMaskOpacity > 0) {
      context.save();
      context.fillStyle = `rgba(0,0,0,${blackMaskOpacity})`;
      context.fillRect(0, 0, rect.width, rect.height);
      context.restore();
    }
  }

  return { resizeCanvas, drawFrameEffects };
}
