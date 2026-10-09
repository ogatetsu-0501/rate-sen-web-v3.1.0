import { forwardRef, type CSSProperties } from "react";
import { OPENING_CROP_LAYOUT } from "./openingCropLayout";

const LAYER_PATHS = {
  "letter-b": "/brand/opening-v4-trimmed/letter-b.png",
  "letter-e-left": "/brand/opening-v4-trimmed/letter-e-left.png",
  "y-placeholder": "/brand/opening-v4-trimmed/y-placeholder.png",
  "letter-r": "/brand/opening-v4-trimmed/letter-r.png",
  "letter-a": "/brand/opening-v4-trimmed/letter-a.png",
  "letter-t": "/brand/opening-v4-trimmed/letter-t.png",
  "letter-e-right": "/brand/opening-v4-trimmed/letter-e-right.png",
  "y-split": "/brand/opening-v4-trimmed/y-split.png",
  hood: "/brand/opening-v4-trimmed/hood.png",
  eyes: "/brand/opening-v4-trimmed/eyes.png",
  frame: "/brand/opening-v4-trimmed/frame.png",
  "decoration-under-y": "/brand/opening-v4-trimmed/decoration-under-y.png",
  "letter-l-accent": "/brand/opening-v4-trimmed/letter-l-accent.png",
  "right-accent": "/brand/opening-v4-trimmed/right-accent.png",
  "center-accent": "/brand/opening-v4-trimmed/center-accent.png",
  "lightning-big": "/brand/opening-v4-trimmed/lightning-big.png",
} as const;

export type OpeningLayerKey = keyof typeof LAYER_PATHS;

interface OpeningLayerProps {
  layerKey: OpeningLayerKey;
  className: string;
  style?: CSSProperties;
}

export const OpeningLayer = forwardRef<HTMLDivElement, OpeningLayerProps>(
  function OpeningLayer({ layerKey, className, style }, ref) {
    const crop = OPENING_CROP_LAYOUT[layerKey];
    return (
      <div
        ref={ref}
        className={className}
        data-opening-layer={layerKey}
        style={{
          ...style,
          left: `${crop.left}%`,
          top: `${crop.top}%`,
          width: `${crop.width}%`,
          height: `${crop.height}%`,
          transformOrigin: `${crop.originX}% ${crop.originY}%`,
        }}
      >
        <img
          className="top-opening__crop-image"
          src={LAYER_PATHS[layerKey]}
          alt=""
          decoding="async"
          draggable={false}
        />
      </div>
    );
  },
);

export const OPENING_LAYER_PATHS = Object.values(LAYER_PATHS);
