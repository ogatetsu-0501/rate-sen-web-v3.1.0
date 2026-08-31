from __future__ import annotations

import argparse
import json
import re
import shutil
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path


"""
BEYRate TOP OP
トリミング済み画像 自動適用ツール

前提:
    先ほどの trim_opening_layers.py を実行済みで、

    apps/public-web/public/brand/opening-v4-trimmed/
        *.png
        opening-crop-manifest.json

    が存在すること。

実行:
    python apply_opening_trim.py

事前確認だけ:
    python apply_opening_trim.py --dry-run

処理内容:
    1. opening-crop-manifest.json を読み込む
    2. 16レイヤーすべての安全性を確認
    3. openingCropLayout.ts を自動生成
    4. TopOpeningAnimation.tsx をトリミング画像対応へ変更
    5. styles.css をトリミング画像対応へ変更
    6. アニメーションの元座標・回転中心を維持
    7. %指定の移動量もトリミング後サイズに合わせて補正
    8. ローディングのdecode対象も新しい画像へ変更
    9. 修正前ファイルを自動バックアップ

重要:
    元画像は削除しません。
    何か問題があれば .opening-trim-backup-* から戻せます。
"""


DEFAULT_MANIFEST = Path(
    "apps/public-web/public/brand/opening-v4-trimmed/"
    "opening-crop-manifest.json"
)

TOP_OPENING_PATH = Path(
    "apps/public-web/src/features/home/"
    "TopOpeningAnimation.tsx"
)

PUBLIC_CSS_PATH = Path(
    "apps/public-web/src/styles.css"
)

LAYOUT_TS_PATH = Path(
    "apps/public-web/src/features/home/"
    "openingCropLayout.ts"
)

TRIMMED_PUBLIC_PREFIX = (
    "/brand/opening-v4-trimmed/"
)

ORIGINAL_PUBLIC_PREFIX = (
    "/brand/opening-v4/"
)


@dataclass(frozen=True)
class LayerLayout:
    key: str

    left: float
    top: float
    width: float
    height: float

    origin_x: float
    origin_y: float

    translate_x_multiplier: float
    translate_y_multiplier: float


# ============================================================
# CLI
# ============================================================


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "opening-crop-manifest.json を使って、"
            "BEYRate TOP OP をトリミング画像向けへ"
            "自動修正します。"
        )
    )

    parser.add_argument(
        "--root",
        type=Path,
        default=Path.cwd(),
        help=(
            "rate-sen-web のプロジェクトルート。"
            "既定は現在ディレクトリ。"
        ),
    )

    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST,
        help=(
            "プロジェクトルートから見た"
            "manifestのパス。"
        ),
    )

    parser.add_argument(
        "--dry-run",
        action="store_true",
        help=(
            "ファイルを書き換えず、"
            "適用可能かだけ確認します。"
        ),
    )

    return parser.parse_args()


# ============================================================
# 基本I/O
# ============================================================


def read_text(path: Path) -> str:
    return path.read_text(
        encoding="utf-8",
    )


def write_text(
    path: Path,
    content: str,
) -> None:
    path.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

    path.write_text(
        content,
        encoding="utf-8",
        newline="\n",
    )


def backup_file(
    path: Path,
    backup_root: Path,
    project_root: Path,
) -> None:
    relative_path = path.relative_to(
        project_root
    )

    target_path = (
        backup_root
        / relative_path
    )

    target_path.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

    shutil.copy2(
        path,
        target_path,
    )


def format_number(
    value: float,
) -> str:
    rendered = (
        f"{value:.6f}"
        .rstrip("0")
        .rstrip(".")
    )

    return rendered if rendered else "0"


# ============================================================
# manifest読み込み
# ============================================================


def load_manifest(
    manifest_path: Path,
) -> tuple[
    dict,
    dict[str, LayerLayout],
]:
    manifest = json.loads(
        read_text(manifest_path)
    )

    if manifest.get("version") != 1:
        raise RuntimeError(
            "未対応manifest versionです: "
            f"{manifest.get('version')}"
        )

    summary = manifest.get(
        "summary",
        {},
    )

    if not summary.get(
        "all_reconstruction_checks_ok"
    ):
        raise RuntimeError(
            "manifestの再構成チェックが"
            "OKではありません。"
            "修正を中止します。"
        )

    raw_layers = manifest.get(
        "layers"
    )

    if (
        not isinstance(raw_layers, dict)
        or not raw_layers
    ):
        raise RuntimeError(
            "manifestにlayersがありません。"
        )

    layouts: dict[
        str,
        LayerLayout,
    ] = {}

    for key, raw_layer in raw_layers.items():
        crop_percent = raw_layer[
            "crop_percent"
        ]

        origin = raw_layer[
            "cropped_transform_origin_percent"
        ]

        multiplier = raw_layer[
            "translate_percent_multiplier"
        ]

        if not raw_layer.get(
            "visible_pixel_reconstruction_ok"
        ):
            raise RuntimeError(
                f"{key}: "
                "visible_pixel_reconstruction_ok "
                "がfalseです。"
            )

        layouts[key] = LayerLayout(
            key=key,

            left=float(
                crop_percent["left"]
            ),

            top=float(
                crop_percent["top"]
            ),

            width=float(
                crop_percent["width"]
            ),

            height=float(
                crop_percent["height"]
            ),

            origin_x=float(
                origin["x"]
            ),

            origin_y=float(
                origin["y"]
            ),

            translate_x_multiplier=float(
                multiplier["x"]
            ),

            translate_y_multiplier=float(
                multiplier["y"]
            ),
        )

    return (
        manifest,
        layouts,
    )


# ============================================================
# トリミング済み画像確認
# ============================================================


def validate_trimmed_images(
    project_root: Path,
    manifest: dict,
    layouts: dict[
        str,
        LayerLayout,
    ],
) -> None:
    for key in layouts:
        raw_layer = (
            manifest["layers"][key]
        )

        output_file = Path(
            raw_layer["output_file"]
        )

        output_path = (
            project_root
            / output_file
        )

        if not output_path.is_file():
            raise FileNotFoundError(
                "トリミング済み画像が"
                "ありません: "
                f"{output_path}"
            )


# ============================================================
# TypeScript座標定数生成
# ============================================================


def generate_layout_ts(
    layouts: dict[str, LayerLayout],
) -> str:
    lines = [
        "/**",
        " * trim_opening_layers.py のmanifestから",
        " * 自動生成された座標です。",
        " *",
        " * トリミング画像を元キャンバスと同じ位置・",
        " * 回転中心・移動量で扱うために使います。",
        " */",
        "export const OPENING_CROP_LAYOUT = {",
    ]

    for key in sorted(layouts):
        layout = layouts[key]

        lines.extend(
            [
                f'  "{key}": {{',
                f"    left: {format_number(layout.left)},",
                f"    top: {format_number(layout.top)},",
                f"    width: {format_number(layout.width)},",
                f"    height: {format_number(layout.height)},",
                f"    originX: {format_number(layout.origin_x)},",
                f"    originY: {format_number(layout.origin_y)},",
                (
                    "    translatePercentMultiplierX: "
                    f"{format_number(layout.translate_x_multiplier)},"
                ),
                (
                    "    translatePercentMultiplierY: "
                    f"{format_number(layout.translate_y_multiplier)},"
                ),
                "  },",
            ]
        )

    lines.extend(
        [
            "} as const;",
            "",
        ]
    )

    return "\n".join(lines)

# ============================================================
# React import修正
# ============================================================


def ensure_react_import(
    source: str,
) -> str:
    pattern = re.compile(
        r'import\s*\{'
        r'(?P<body>.*?)'
        r'\}\s*from\s*"react";',
        re.DOTALL,
    )

    match = pattern.search(
        source
    )

    if not match:
        raise RuntimeError(
            'React import (`from "react"`) '
            "が見つかりません。"
        )

    body = match.group(
        "body"
    )

    tokens = [
        token.strip()
        for token
        in body.split(",")
        if token.strip()
    ]

    required = [
        "forwardRef",
        "useEffect",
        "useRef",
        "useState",
        "type CSSProperties",
    ]

    existing = set(
        tokens
    )

    for token in required:
        if token not in existing:
            tokens.append(
                token
            )

    preferred_order = [
        "forwardRef",
        "useEffect",
        "useRef",
        "useState",
        "type CSSProperties",
    ]

    extras = [
        token
        for token
        in tokens
        if token
        not in preferred_order
    ]

    final_tokens = [
        token
        for token
        in preferred_order
        if token in tokens
    ] + extras

    replacement = (
        "import { "
        + ", ".join(final_tokens)
        + ' } from "react";'
    )

    return (
        source[:match.start()]
        + replacement
        + source[match.end():]
    )


# ============================================================
# openingCropLayout import追加
# ============================================================


def ensure_layout_import(
    source: str,
) -> str:
    import_line = (
        'import { OPENING_CROP_LAYOUT } '
        'from "./openingCropLayout";'
    )

    if import_line in source:
        return source

    physics_import_end = source.find(
        '} from "./openingPhysics";'
    )

    if physics_import_end < 0:
        raise RuntimeError(
            "openingPhysics import が"
            "見つかりません。"
        )

    insert_at = (
        physics_import_end
        + len(
            '} from "./openingPhysics";'
        )
    )

    return (
        source[:insert_at]
        + "\n"
        + import_line
        + source[insert_at:]
    )


# ============================================================
# 画像URL変更
# ============================================================


def replace_layer_paths(
    source: str,
    expected_layer_count: int,
) -> str:
    path_count = source.count(
        ORIGINAL_PUBLIC_PREFIX
    )

    # 既に適用済み
    if (
        path_count == 0
        and TRIMMED_PUBLIC_PREFIX
        in source
    ):
        return source

    if (
        path_count
        != expected_layer_count
    ):
        raise RuntimeError(
            "LAYER_PATHSの元画像パス数が"
            "manifestと一致しません。 "
            f"expected={expected_layer_count}, "
            f"actual={path_count}"
        )

    return source.replace(
        ORIGINAL_PUBLIC_PREFIX,
        TRIMMED_PUBLIC_PREFIX,
    )


# ============================================================
# CroppedOpeningLayer コンポーネント
# ============================================================


def layer_component_source() -> str:
    return r'''
type OpeningLayerKey = keyof typeof LAYER_PATHS;

interface CroppedOpeningLayerProps {
  layerKey: OpeningLayerKey;
  className: string;
  style?: CSSProperties;
}

/**
 * 透明余白を除去したPNGを、
 * 元キャンバス上と同じ位置・回転中心へ配置します。
 *
 * wrapper自体もcrop矩形まで小さくすることで、
 * 画像デコードメモリだけでなく、
 * transform時のGPU合成面積も削減します。
 */
const CroppedOpeningLayer = forwardRef<
  HTMLDivElement,
  CroppedOpeningLayerProps
>(
  function CroppedOpeningLayer(
    {
      layerKey,
      className,
      style,
    },
    ref,
  ) {
    const crop =
      OPENING_CROP_LAYOUT[layerKey];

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
          transformOrigin:
            `${crop.originX}% ${crop.originY}%`,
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
'''.strip("\n")


def ensure_layer_component(
    source: str,
) -> str:
    if (
        "const CroppedOpeningLayer "
        "= forwardRef"
        in source
    ):
        return source

    marker = (
        "} as const;\n\n"
        "type PinnedLetterKey"
    )

    if marker not in source:
        raise RuntimeError(
            "LAYER_PATHS直後の"
            "挿入位置を見つけられません。"
        )

    replacement = (
        "} as const;\n\n"
        + layer_component_source()
        + "\n\n"
        + "type PinnedLetterKey"
    )

    return source.replace(
        marker,
        replacement,
        1,
    )


# ============================================================
# ref型をimg -> divへ変更
# ============================================================


def replace_ref_types(
    source: str,
) -> str:
    replacements = {
        (
            "const splitYFaceRef = "
            "useRef<HTMLImageElement>(null);"
        ): (
            "const splitYFaceRef = "
            "useRef<HTMLDivElement>(null);"
        ),

        (
            "const placeholderYRef = "
            "useRef<HTMLImageElement>(null);"
        ): (
            "const placeholderYRef = "
            "useRef<HTMLDivElement>(null);"
        ),

        (
            "const hoodRef = "
            "useRef<HTMLImageElement>(null);"
        ): (
            "const hoodRef = "
            "useRef<HTMLDivElement>(null);"
        ),

        (
            "const eyesRef = "
            "useRef<HTMLImageElement>(null);"
        ): (
            "const eyesRef = "
            "useRef<HTMLDivElement>(null);"
        ),

        (
            "const lightningBigRef = "
            "useRef<HTMLImageElement>(null);"
        ): (
            "const lightningBigRef = "
            "useRef<HTMLDivElement>(null);"
        ),

        (
            "const accessoryRefs = "
            "useRef<Array<HTMLImageElement | null>>([]);"
        ): (
            "const accessoryRefs = "
            "useRef<Array<HTMLDivElement | null>>([]);"
        ),

        (
            "const pinnedLetterRefs = "
            "useRef<Record<PinnedLetterKey, "
            "HTMLImageElement | null>>({"
        ): (
            "const pinnedLetterRefs = "
            "useRef<Record<PinnedLetterKey, "
            "HTMLDivElement | null>>({"
        ),
    }

    for old, new in replacements.items():
        if old in source:
            source = source.replace(
                old,
                new,
                1,
            )

        elif new not in source:
            raise RuntimeError(
                "ref型の修正対象が"
                "見つかりません:\n"
                f"{old}"
            )

    return source


# ============================================================
# <img src={LAYER_PATHS...}> を
# CroppedOpeningLayerへ変換
# ============================================================


def parse_layer_key_from_img_attributes(
    attributes: str,
) -> str | None:
    bracket_match = re.search(
        r'src=\{'
        r'LAYER_PATHS\["'
        r'(?P<key>[^"]+)'
        r'"\]'
        r'\}',
        attributes,
    )

    if bracket_match:
        return bracket_match.group(
            "key"
        )

    dot_match = re.search(
        r"src=\{"
        r"LAYER_PATHS\."
        r"(?P<key>[A-Za-z0-9_-]+)"
        r"\}",
        attributes,
    )

    if dot_match:
        return dot_match.group(
            "key"
        )

    return None


def remove_layer_src_and_alt(
    attributes: str,
) -> str:
    attributes = re.sub(
        r'\s*src=\{'
        r'LAYER_PATHS\["[^"]+"\]'
        r'\}',
        "",
        attributes,
    )

    attributes = re.sub(
        r"\s*src=\{"
        r"LAYER_PATHS\."
        r"[A-Za-z0-9_-]+"
        r"\}",
        "",
        attributes,
    )

    attributes = re.sub(
        r'\s*alt=""',
        "",
        attributes,
    )

    return attributes


def replace_layer_images(
    source: str,
    expected_keys: set[str],
) -> str:
    pattern = re.compile(
        r"<img\b"
        r"(?P<attributes>.*?)"
        r"\s*/>",
        re.DOTALL,
    )

    replaced_keys: list[
        str
    ] = []

    def replacer(
        match: re.Match[str],
    ) -> str:
        attributes = match.group(
            "attributes"
        )

        key = (
            parse_layer_key_from_img_attributes(
                attributes
            )
        )

        # 通常のサイト画像には触らない
        if not key:
            return match.group(0)

        if key not in expected_keys:
            raise RuntimeError(
                "manifestにない"
                "LAYER_PATHSキーです: "
                f"{key}"
            )

        replaced_keys.append(
            key
        )

        clean_attributes = (
            remove_layer_src_and_alt(
                attributes
            )
        )

        return (
            "<CroppedOpeningLayer "
            f'layerKey="{key}"'
            f"{clean_attributes}"
            "\n          />"
        )

    updated = pattern.sub(
        replacer,
        source,
    )

    # 既に適用済みならそのまま
    if (
        not replaced_keys
        and "<CroppedOpeningLayer"
        in source
    ):
        return source

    replaced_set = set(
        replaced_keys
    )

    missing = (
        expected_keys
        - replaced_set
    )

    duplicates = {
        key
        for key
        in replaced_keys
        if replaced_keys.count(key) > 1
    }

    if (
        missing
        or duplicates
        or len(replaced_keys)
        != len(expected_keys)
    ):
        raise RuntimeError(
            "LAYER_PATHS画像の"
            "JSX変換数が一致しません。\n"
            f"replaced={len(replaced_keys)}\n"
            f"missing={sorted(missing)}\n"
            f"duplicates={sorted(duplicates)}"
        )

    return updated


# ============================================================
# loaderのdecode対象変更
# ============================================================


def replace_loader_selector(
    source: str,
) -> str:
    old = (
        'querySelectorAll<HTMLImageElement>'
        '(".top-opening__layer")'
    )

    new = (
        'querySelectorAll<HTMLImageElement>'
        '(".top-opening__crop-image")'
    )

    if old in source:
        return source.replace(
            old,
            new,
            1,
        )

    if new in source:
        return source

    raise RuntimeError(
        "OP画像デコード用"
        "querySelectorAllが"
        "見つかりません。"
    )


# ============================================================
# % translate補正
# ============================================================
#
# 元画像:
#   2000px高
#
# crop後:
#   たとえば lightning = 972px高
#
# 元画像で translateY(-132%) は
# 2000pxに対する132%。
#
# crop後に同じ -132% を使うと、
# 972pxに対する132%になってしまう。
#
# manifestの
# translatePercentMultiplierY
# を掛けることで元と同じ絶対移動距離へ戻します。
# ============================================================


def replace_percent_translation_code(
    source: str,
) -> str:
    replacements = {
        (
            'element.style.transform = '
            '"translateY(-132%) '
            'scaleY(1.12)";'
        ): (
            "element.style.transform = "
            "`translateY(${"
            "-132 * "
            'OPENING_CROP_LAYOUT["lightning-big"]'
            ".translatePercentMultiplierY"
            "}%) scaleY(1.12)`;"
        ),

        (
            "element.style.transform = "
            "`translateY(${-132 * "
            "(1 - progress)}%) "
            "scaleY(${stretch})`;"
        ): (
            "element.style.transform = "
            "`translateY(${"
            "-132 * "
            'OPENING_CROP_LAYOUT["lightning-big"]'
            ".translatePercentMultiplierY * "
            "(1 - progress)"
            "}%) scaleY(${stretch})`;"
        ),

        (
            "hoodRef.current.style.transform = "
            "`translateY(${"
            "6 * (1 - hoodProgress)"
            "}%)`;"
        ): (
            "hoodRef.current.style.transform = "
            "`translateY(${"
            "6 * "
            "OPENING_CROP_LAYOUT.hood"
            ".translatePercentMultiplierY * "
            "(1 - hoodProgress)"
            "}%)`;"
        ),

        (
            "eyesRef.current.style.transform = "
            "`translateY(${"
            "5 * (1 - eyesProgress)"
            "}%)`;"
        ): (
            "eyesRef.current.style.transform = "
            "`translateY(${"
            "5 * "
            "OPENING_CROP_LAYOUT.eyes"
            ".translatePercentMultiplierY * "
            "(1 - eyesProgress)"
            "}%)`;"
        ),
    }

    for old, new in replacements.items():
        if old in source:
            source = source.replace(
                old,
                new,
                1,
            )

        elif new not in source:
            raise RuntimeError(
                "percent translate補正対象が"
                "見つかりません:\n"
                f"{old}"
            )

    return source


# ============================================================
# TSX全体修正
# ============================================================


def patch_tsx(
    source: str,
    layouts: dict[
        str,
        LayerLayout,
    ],
) -> str:
    # 完全適用済み
    if (
        "data-opening-layer={layerKey}"
        in source
    ):
        print(
            "TopOpeningAnimation.tsx は"
            "既にcrop対応済みです。"
        )

        return source

    source = ensure_react_import(
        source
    )

    source = ensure_layout_import(
        source
    )

    source = replace_layer_paths(
        source,
        len(layouts),
    )

    source = ensure_layer_component(
        source
    )

    source = replace_ref_types(
        source
    )

    source = replace_layer_images(
        source,
        set(layouts),
    )

    source = replace_loader_selector(
        source
    )

    source = (
        replace_percent_translation_code(
            source
        )
    )

    return source


# ============================================================
# CSS rule探索
# ============================================================


def find_css_rule(
    source: str,
    selector: str,
) -> tuple[int, int]:
    selector_position = (
        source.find(selector)
    )

    if selector_position < 0:
        raise RuntimeError(
            "CSS selectorが"
            "見つかりません: "
            f"{selector}"
        )

    opening_brace = source.find(
        "{",
        selector_position,
    )

    if opening_brace < 0:
        raise RuntimeError(
            "CSS開始braceが"
            "見つかりません: "
            f"{selector}"
        )

    depth = 0

    for index in range(
        opening_brace,
        len(source),
    ):
        char = source[index]

        if char == "{":
            depth += 1

        elif char == "}":
            depth -= 1

            if depth == 0:
                return (
                    selector_position,
                    index + 1,
                )

    raise RuntimeError(
        "CSS終了braceが"
        "見つかりません: "
        f"{selector}"
    )


def replace_css_rule(
    source: str,
    selector: str,
    replacement: str,
) -> str:
    start, end = find_css_rule(
        source,
        selector,
    )

    return (
        source[:start]
        + replacement
        + source[end:]
    )


# ============================================================
# CSS修正
# ============================================================


def patch_css(
    source: str,
    layouts: dict[
        str,
        LayerLayout,
    ],
) -> str:
    # 適用済み
    if (
        ".top-opening__crop-image {"
        in source
    ):
        print(
            "styles.css は"
            "既にcrop対応済みです。"
        )

        return source

    layer_rule = """
.top-opening__layer {
  position: absolute;
  user-select: none;
  pointer-events: none;
  will-change: transform, opacity;
}

/*
 * PNG側の透明余白は物理的に削除済みです。
 * wrapperもcrop矩形そのもののサイズにし、
 * 不要なGPU合成面積を増やさないようにします。
 */
.top-opening__crop-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  max-width: none;
  object-fit: fill;
  user-select: none;
  pointer-events: none;
}
""".strip()

    source = replace_css_rule(
        source,
        ".top-opening__layer {",
        layer_rule,
    )

    # --------------------------------------------------------
    # lightningのCSS初期位置も、
    # crop後の高さに合わせて補正します。
    # --------------------------------------------------------

    lightning_multiplier = (
        layouts[
            "lightning-big"
        ].translate_y_multiplier
    )

    old_lightning = (
        "transform: "
        "translateY(-132%) "
        "scaleY(1.12);"
    )

    corrected_translation = (
        -132
        * lightning_multiplier
    )

    new_lightning = (
        "transform: "
        "translateY("
        f"{format_number(corrected_translation)}%"
        ") "
        "scaleY(1.12);"
    )

    if old_lightning not in source:
        raise RuntimeError(
            "lightning-bigの"
            "初期translateY CSSが"
            "見つかりません。"
        )

    source = source.replace(
        old_lightning,
        new_lightning,
        1,
    )

    return source


# ============================================================
# 最終検証
# ============================================================


def validate_patched_tsx(
    source: str,
    expected_keys: set[str],
) -> None:
    if (
        ORIGINAL_PUBLIC_PREFIX
        in source
    ):
        raise RuntimeError(
            "旧opening-v4画像パスが"
            "TopOpeningAnimation.tsxに"
            "残っています。"
        )

    selector = (
        'querySelectorAll<HTMLImageElement>'
        '(".top-opening__crop-image")'
    )

    if selector not in source:
        raise RuntimeError(
            "loaderがcrop画像を"
            "参照していません。"
        )

    for key in expected_keys:
        needle = (
            f'layerKey="{key}"'
        )

        if source.count(
            needle
        ) != 1:
            raise RuntimeError(
                f"{key}: "
                "JSX layerKeyが"
                "1件ではありません。"
            )


# ============================================================
# main
# ============================================================


def main() -> None:
    args = parse_args()

    project_root = (
        args.root.resolve()
    )

    manifest_path = (
        project_root
        / args.manifest
    ).resolve()

    tsx_path = (
        project_root
        / TOP_OPENING_PATH
    )

    css_path = (
        project_root
        / PUBLIC_CSS_PATH
    )

    layout_path = (
        project_root
        / LAYOUT_TS_PATH
    )

    # --------------------------------------------------------
    # 必須ファイル
    # --------------------------------------------------------

    for required_path in (
        manifest_path,
        tsx_path,
        css_path,
    ):
        if not required_path.is_file():
            raise FileNotFoundError(
                "必要ファイルがありません: "
                f"{required_path}"
            )

    # --------------------------------------------------------
    # manifest確認
    # --------------------------------------------------------

    (
        manifest,
        layouts,
    ) = load_manifest(
        manifest_path
    )

    validate_trimmed_images(
        project_root,
        manifest,
        layouts,
    )

    # --------------------------------------------------------
    # 現在コード取得
    # --------------------------------------------------------

    original_tsx = read_text(
        tsx_path
    )

    original_css = read_text(
        css_path
    )

    # --------------------------------------------------------
    # メモリ上で修正
    #
    # ここで失敗した場合は、
    # 実ファイルには一切書き込みません。
    # --------------------------------------------------------

    patched_tsx = patch_tsx(
        original_tsx,
        layouts,
    )

    patched_css = patch_css(
        original_css,
        layouts,
    )

    generated_layout = (
        generate_layout_ts(
            layouts
        )
    )

    validate_patched_tsx(
        patched_tsx,
        set(layouts),
    )

    # --------------------------------------------------------
    # dry-run
    # --------------------------------------------------------

    if args.dry_run:
        print()
        print(
            "=== DRY RUN OK ==="
        )

        print(
            f"Layers: {len(layouts)}"
        )

        print(
            "書き換えは行っていません。"
        )

        return

    # --------------------------------------------------------
    # バックアップ
    # --------------------------------------------------------

    timestamp = (
        datetime.now().strftime(
            "%Y%m%d-%H%M%S"
        )
    )

    backup_root = (
        project_root
        / (
            ".opening-trim-backup-"
            f"{timestamp}"
        )
    )

    backup_file(
        tsx_path,
        backup_root,
        project_root,
    )

    backup_file(
        css_path,
        backup_root,
        project_root,
    )

    if layout_path.exists():
        backup_file(
            layout_path,
            backup_root,
            project_root,
        )

    # --------------------------------------------------------
    # 書き込み
    # --------------------------------------------------------

    write_text(
        tsx_path,
        patched_tsx,
    )

    write_text(
        css_path,
        patched_css,
    )

    write_text(
        layout_path,
        generated_layout,
    )

    # --------------------------------------------------------
    # 結果
    # --------------------------------------------------------

    print()
    print(
        "=== BEYRate opening crop "
        "patch complete ==="
    )

    print(
        f"Layers: {len(layouts)}"
    )

    print(
        f"TSX:    {TOP_OPENING_PATH}"
    )

    print(
        f"CSS:    {PUBLIC_CSS_PATH}"
    )

    print(
        f"Layout: {LAYOUT_TS_PATH}"
    )

    print(
        "Backup: "
        f"{backup_root.relative_to(project_root)}"
    )

    print()
    print(
        "次に実行:"
    )

    print(
        "  npm run verify:source"
    )

    print(
        "  npm test"
    )

    print(
        "  npm run lint"
    )

    print(
        "  npm run build"
    )

    print(
        "  npm run dev:public"
    )


if __name__ == "__main__":
    main()
