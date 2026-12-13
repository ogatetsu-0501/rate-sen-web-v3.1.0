import { expect, it, vi } from "vitest";
import { createOpeningParticles } from "../openingParticles";

function setup() {
  const stage = document.createElement("div");
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
  const color = { addColorStop: vi.fn() };
  const context = {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), fill: vi.fn(), arc: vi.fn(), createRadialGradient: vi.fn(() => color),
  };
  const paint = (renderer: ReturnType<typeof createOpeningParticles>, seconds: number) =>
    renderer.updateAndDrawParticles(context as unknown as CanvasRenderingContext2D, seconds);
  return { context, color, paint, stage };
}

it("移動火花は34msより短い間隔では増やさず、寿命が尽きたら描かない", () => {
  const { context, paint, stage } = setup();
  const effects = createOpeningParticles(stage);
  effects.spawnTravelSparks(0.5, 1, 33);
  paint(effects, 0);
  expect(context.stroke).not.toHaveBeenCalled();
  effects.spawnTravelSparks(0.5, 1, 34);
  effects.spawnTravelSparks(0.5, 1, 67);
  paint(effects, 0);
  expect(context.stroke).toHaveBeenCalledTimes(2);
  expect(context.moveTo.mock.calls.map(([x]) => x)).toEqual([200, 200]);
  effects.spawnTravelSparks(0.5, 1, 68);
  context.stroke.mockClear();
  paint(effects, 0);
  expect(context.stroke).toHaveBeenCalledTimes(4);
  context.stroke.mockClear();
  paint(effects, 1);
  expect(context.stroke).not.toHaveBeenCalled();
});

it("着弾の煙30個と火花を描き、次の演出へ状態を持ち越さない", () => {
  const { context, color, paint, stage } = setup();
  const effects = createOpeningParticles(stage);
  effects.spawnSparkBurst({ x: 0.5, y: 0.25 }, 0, 3);
  effects.spawnSmoke();
  paint(effects, 0);
  expect(context.stroke).toHaveBeenCalledTimes(3);
  expect(context.fill).toHaveBeenCalledTimes(30);
  expect(context.moveTo.mock.calls).toEqual([[200, 50], [200, 50], [200, 50]]);
  expect(color.addColorStop).toHaveBeenCalledTimes(120);
  const fresh = createOpeningParticles(stage);
  context.stroke.mockClear();
  context.fill.mockClear();
  paint(fresh, 0);
  expect(context.stroke).not.toHaveBeenCalled();
  expect(context.fill).not.toHaveBeenCalled();
});
