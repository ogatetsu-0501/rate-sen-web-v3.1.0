import { OpeningLayer } from "./OpeningLayer";
import { useTopOpeningAnimation } from "./useTopOpeningAnimation";

/** TOPページへ入った時だけ再生するフルスクリーンのロゴ演出です。 */
export function TopOpeningAnimation() {
  const {
    isVisible,
    isOpeningReady,
    loadingProgress,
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
  } = useTopOpeningAnimation();

  if (!isVisible) {
    return null;
  }

  return (
    <div
      className={`top-opening${isOpeningReady ? " top-opening--ready" : ""}`}
      role="presentation"
      aria-hidden="true"
    >
      <div className="top-opening__loading">
        <div className="top-opening__loading-spinner">
          <span className="top-opening__loading-core" />
        </div>
        <p className="top-opening__loading-label">NOW LOADING...</p>
        <p className="top-opening__loading-progress">{loadingProgress}%</p>
        <div className="top-opening__loading-meter">
          <span style={{ width: `${loadingProgress}%` }} />
        </div>
      </div>

      <div className="top-opening__stage" ref={stageRef}>
        <div className="top-opening__visual" ref={visualRef}>
          <OpeningLayer layerKey="lightning-big"
            ref={lightningBigRef}
            className="top-opening__layer top-opening__lightning-big"
          />
          <div className="top-opening__base-drop" ref={baseDropRef}>
            <OpeningLayer layerKey="letter-b"
              ref={(element) => { pinnedLetterRefs.current["letter-b"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "23.4375% 39.3229%" }}
          />
            <OpeningLayer layerKey="letter-e-left"
              ref={(element) => { pinnedLetterRefs.current["letter-e-left"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "36.7839% 39.3229%" }}
          />
            <OpeningLayer layerKey="y-placeholder"
              ref={placeholderYRef}
              className="top-opening__layer top-opening__placeholder-y"
          />
            <OpeningLayer layerKey="letter-r"
              ref={(element) => { pinnedLetterRefs.current["letter-r"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "67.1224% 39.388%" }}
          />
            <OpeningLayer layerKey="letter-a"
              ref={(element) => { pinnedLetterRefs.current["letter-a"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "67.1875% 44.0104%" }}
          />
            <OpeningLayer layerKey="letter-t"
              ref={(element) => { pinnedLetterRefs.current["letter-t"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "77.6693% 40.5599%" }}
          />
            <OpeningLayer layerKey="letter-e-right"
              ref={(element) => { pinnedLetterRefs.current["letter-e-right"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "83.9193% 43.75%" }}
          />
          </div>

          <div className="top-opening__split-y-motion" ref={splitYMotionRef}>
            <div className="top-opening__split-y-thickness" ref={splitYThicknessRef} />
            <OpeningLayer layerKey="y-split"
              ref={splitYFaceRef}
              className="top-opening__layer top-opening__split-y-face"
          />
          </div>

          <OpeningLayer layerKey="hood" ref={hoodRef} className="top-opening__layer top-opening__hood"
          />
          <OpeningLayer layerKey="eyes" ref={eyesRef} className="top-opening__layer top-opening__eyes"
          />

          <OpeningLayer layerKey="frame"
            ref={(element) => { accessoryRefs.current[0] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="decoration-under-y"
            ref={(element) => { accessoryRefs.current[1] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="letter-l-accent"
            ref={(element) => { accessoryRefs.current[2] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="right-accent"
            ref={(element) => { accessoryRefs.current[3] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="center-accent"
            ref={(element) => { accessoryRefs.current[4] = element; }}
            className="top-opening__layer top-opening__accessory"
          />

          <canvas
            className="top-opening__effects"
            ref={effectsCanvasRef}
          />
        </div>
      </div>

      <div
        ref={rightImpactFlashRef}
        className="top-opening__right-impact-flash"
      />
    </div>
  );
}
