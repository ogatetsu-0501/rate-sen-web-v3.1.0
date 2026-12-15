import { useEffect, useRef } from "react";
import type { ChartType } from "chart.js";
import type { ChartJsCanvasProps } from "../types";
import "./chart-js.css";

export function ChartJsCanvas<TType extends ChartType>({
  ariaLabel,
  config,
  height = 320,
}: ChartJsCanvasProps<TType>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }

    let isDisposed = false;
    let chart: { destroy: () => void } | null = null;

    void import("chart.js/auto").then(({ default: Chart }) => {
      if (isDisposed || !canvasRef.current) {
        return;
      }

      let context: CanvasRenderingContext2D | null = null;
      try {
        context = canvasRef.current.getContext("2d");
      } catch {
        return;
      }
      if (!context) {
        return;
      }

      const styles = getComputedStyle(document.documentElement);
      Chart.defaults.color = styles.getPropertyValue("--gray").trim() || "#aab0b8";
      Chart.defaults.borderColor = styles.getPropertyValue("--line").trim() || "rgba(255,255,255,0.12)";
      chart = new Chart(context, config);
    }).catch(() => undefined);

    return () => {
      isDisposed = true;
      chart?.destroy();
    };
  }, [config]);

  return (
    <div className="chart-js-frame" style={{ height }}>
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} />
    </div>
  );
}
