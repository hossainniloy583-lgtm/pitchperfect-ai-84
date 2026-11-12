import { globSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Static guard for disposable live-test organizations: every created org name must carry "fixture". */
function unmarkedOrgNames(sourceText: string, file: string) {
  const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declarations = new Map<string, ts.Expression>();
  const problems: string[] = [];
  let checked = 0;

  const visitDeclarations = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.set(node.name.text, node.initializer);
    ts.forEachChild(node, visitDeclarations);
  };
  visitDeclarations(source);

  const hasFixtureMarker = (node: ts.Node, seen = new Set<string>()): boolean => {
    if (node.getText(source).toLowerCase().includes("fixture")) return true;
    if (ts.isIdentifier(node)) {
      const initializer = declarations.get(node.text);
      if (initializer && !seen.has(node.text)) return hasFixtureMarker(initializer, new Set([...seen, node.text]));
    }
    let found = false;
    ts.forEachChild(node, child => { if (!found) found = hasFixtureMarker(child, seen); });
    return found;
  };

  const checkName = (node: ts.Expression | undefined, property: string) => {
    if (!node) return;
    checked++;
    if (!hasFixtureMarker(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      problems.push(`${file}:${line} ${property}=${node.getText(source)}`);
    }
  };

  const objectProperty = (node: ts.Node, property: string) => {
    if (!ts.isObjectLiteralExpression(node)) return;
    for (const item of node.properties) {
      if (ts.isPropertyAssignment(item) && (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) && item.name.text === property) checkName(item.initializer, property);
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression;
      if (method === "insert" && ts.isCallExpression(receiver) && ts.isPropertyAccessExpression(receiver.expression)
        && receiver.expression.name.text === "from" && receiver.arguments[0] && ts.isStringLiteral(receiver.arguments[0])
        && receiver.arguments[0].text === "orgs") {
        for (const argument of node.arguments) {
          if (ts.isArrayLiteralExpression(argument)) for (const item of argument.elements) objectProperty(item, "name");
          else objectProperty(argument, "name");
        }
      }
      if (method === "rpc" && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === "create_workspace_org") {
        for (const argument of node.arguments.slice(1)) objectProperty(argument, "_name");
      }
      if (["createAgencyWithClient", "createAgency"].includes(method)) {
        const inspectAgencyName = (child: ts.Node) => {
          objectProperty(child, "agencyName");
          ts.forEachChild(child, inspectAgencyName);
        };
        for (const argument of node.arguments) inspectAgencyName(argument);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { checked, problems };
}

function liveFiles() {
  const config = readFileSync("vitest.config.ts", "utf8");
  const entries = [...config.matchAll(/"(src\/[^"\n]+\.test\.ts)"/g)].map(match => match[1]!);
  return [...new Set(entries.flatMap(entry => entry.includes("*") ? globSync(entry) : [entry]))].sort();
}

describe("live fixture organization names", () => {
  it("rejects an organization name without the cleanup marker", () => {
    const result = unmarkedOrgNames('admin.from("orgs").insert({ name: `${tag} agency` }); const tag = `a4a${Date.now()}`;', "sample.ts");
    expect(result.problems).toHaveLength(1);
  });

  it("marks every organization created by every configured live test", () => {
    const files = liveFiles();
    expect(files.length).toBeGreaterThan(15);
    const results = files.map(file => ({ file, ...unmarkedOrgNames(readFileSync(file, "utf8"), file) }));
    expect(results.reduce((sum, result) => sum + result.checked, 0)).toBeGreaterThan(20);
    expect(results.flatMap(result => result.problems)).toEqual([]);
  });
});
