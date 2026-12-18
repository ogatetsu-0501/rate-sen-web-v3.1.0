import type { ExportPrintKind } from "./types";

const EXPORT_PRINT_CLASSES = {
  league: "print-league-sheets",
  bracket: "print-tournament-bracket",
  roster: "print-participant-roster",
} as const satisfies Record<ExportPrintKind, string>;

/** 印刷中にだけ対象のCSSを有効にし、例外が起きても通常表示へ戻す。 */
export function printExportSheet(kind: ExportPrintKind) {
  const className = EXPORT_PRINT_CLASSES[kind];
  const pageStyle = kind === "roster" ? document.createElement("style") : null;
  if (pageStyle) {
    pageStyle.id = "participant-roster-page-style";
    pageStyle.textContent = "@page { size: A4 portrait; margin: 6mm; }";
    document.head.appendChild(pageStyle);
  }
  document.body.classList.add(className);
  try {
    window.print();
  } finally {
    document.body.classList.remove(className);
    pageStyle?.remove();
  }
}
