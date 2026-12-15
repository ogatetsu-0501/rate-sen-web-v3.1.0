import ts from "typescript";

const keys = new Set(["VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "VITE_STATIC_PLAYER_AUTH_ENABLED"]);

// コメントや型宣言でなく、接続設定の直接参照のみを検出します。
export function readsConnectionKey(filePath, content) {
  if (filePath.endsWith(".d.ts") || !content.includes("VITE_")) return false;
  const source = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest);
  function visit(node) {
    if (ts.isTypeNode(node)) return false;
    if (ts.isPropertyAccessExpression(node) && keys.has(node.name.text)) return true;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && keys.has(node.argumentExpression.text)) return true;
    if (ts.isBindingElement(node) && keys.has((node.propertyName ?? node.name).text)) return true;
    return ts.forEachChild(node, visit);
  }
  return Boolean(visit(source));
}
