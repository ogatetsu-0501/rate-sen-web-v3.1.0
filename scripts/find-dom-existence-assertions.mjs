import ts from "typescript";

const existenceMatchers = new Set(["toBeNull", "toBeUndefined", "toBeDefined", "toBeFalsy", "toBeTruthy"]);
const isSingleElementQuery = /^(?:get|query|find)By[A-Z]/;

function unwrap(node) {
  while (node && (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)
    || ts.isNonNullExpression(node) || ts.isAsExpression(node))) node = node.expression;
  return node;
}

/** Testing Libraryの単一DOM直接検索を対象とし、値・件数・配列の検証には介入しません。 */
export function findDomExistenceAssertions(file, text) {
  const unit = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const screens = new Set(), scopes = new Set(), found = [];
  for (const statement of unit.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)
      || !/^@testing-library\/(?:react|dom)$/.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const specifier of bindings.elements) {
      const original = (specifier.propertyName ?? specifier.name).text;
      if (original === "screen") screens.add(specifier.name.text);
      if (original === "within") scopes.add(specifier.name.text);
    }
  }

  function check(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const matcher = node.expression.name.text;
      const target = node.arguments[0];
      const comparesNullish = matcher === "toBe" && !!target
        && (target.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(target) && target.text === "undefined"));
      if (existenceMatchers.has(matcher) || comparesNullish) {
        let parent = node.expression.expression;
        if (ts.isPropertyAccessExpression(parent) && parent.name.text === "not") parent = parent.expression;
        if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === "expect") {
          const query = unwrap(parent.arguments[0]);
          if (query && ts.isCallExpression(query) && ts.isPropertyAccessExpression(query.expression)
            && isSingleElementQuery.test(query.expression.name.text)) {
            const receiver = query.expression.expression;
            const fromScreen = ts.isIdentifier(receiver) && screens.has(receiver.text);
            const fromWithin = ts.isCallExpression(receiver) && ts.isIdentifier(receiver.expression)
              && scopes.has(receiver.expression.text);
            if (fromScreen || fromWithin) {
              const { line, character } = unit.getLineAndCharacterOfPosition(node.expression.name.getStart(unit));
              found.push(`${file}:${line + 1}:${character + 1}: use toBeInTheDocument() for DOM presence (found ${matcher})`);
            }
          }
        }
      }
    }
    ts.forEachChild(node, check);
  }
  check(unit);
  return found;
}
