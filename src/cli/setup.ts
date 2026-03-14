import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { NextQRCodePluginOptions } from '../types';

export type ConfigFormat = 'ts' | 'esm' | 'cjs';
export type PackageManager = 'bun' | 'pnpm' | 'yarn' | 'npm';

export interface NextProjectResolution {
  candidates: string[];
  projectRoot: string | null;
}

const MAX_PROJECT_SEARCH_DEPTH = 4;
const NEXT_CONFIG_CANDIDATES = [
  'next.config.ts',
  'next.config.mts',
  'next.config.js',
  'next.config.mjs',
  'next.config.cjs',
] as const;
const IGNORED_DIRS = new Set([
  '.git',
  '.next',
  '.turbo',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
]);

type ConfigTarget = {
  expression: ts.Expression;
  replaceNode: ts.Node;
  wrapWithExportDefault?: boolean;
  wrapWithExportEquals?: boolean;
};

type ExpressionBindings = Map<string, ts.Expression>;
type WithQRCodeBindings = Set<string>;
type NextQrNamespaceBindings = Set<string>;

function readPackageJson(packageJsonPath: string): {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  packageManager?: string;
  type?: string;
} | null {
  if (!fs.existsSync(packageJsonPath)) return null;

  try {
    return JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      packageManager?: string;
      type?: string;
    };
  } catch {
    return null;
  }
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath);

  if (ext === '.ts' || ext === '.mts') return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function createSourceFile(filePath: string, source: string): ts.SourceFile {
  return ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filePath)
  );
}

function isModuleExports(node: ts.Node): node is ts.PropertyAccessExpression {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'module' &&
    node.name.text === 'exports'
  );
}

function isExportsDefault(node: ts.Node): node is ts.PropertyAccessExpression {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'exports' &&
    node.name.text === 'default'
  );
}

function isModuleExportsDefault(node: ts.Node): node is ts.PropertyAccessExpression {
  return (
    ts.isPropertyAccessExpression(node) &&
    isModuleExports(node.expression) &&
    node.name.text === 'default'
  );
}

function isRequireVariableStatement(statement: ts.Statement): boolean {
  if (!ts.isVariableStatement(statement)) {
    return false;
  }

  return statement.declarationList.declarations.some((declaration) => {
    const initializer = declaration.initializer;

    return (
      initializer !== undefined &&
      ts.isCallExpression(initializer) &&
      ts.isIdentifier(initializer.expression) &&
      initializer.expression.text === 'require'
    );
  });
}

function isNextQrRequireCall(
  expression: ts.Expression | undefined
): expression is ts.CallExpression {
  return (
    expression !== undefined &&
    ts.isCallExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'require' &&
    expression.arguments.length === 1 &&
    ts.isStringLiteral(expression.arguments[0]) &&
    expression.arguments[0].text === 'next-qr'
  );
}

function getObjectBindingElementName(element: ts.BindingElement): string | null {
  return ts.isIdentifier(element.name) ? element.name.text : null;
}

function getObjectBindingPropertyName(element: ts.BindingElement): string | null {
  if (element.propertyName === undefined) {
    return getObjectBindingElementName(element);
  }

  if (ts.isIdentifier(element.propertyName) || ts.isStringLiteral(element.propertyName)) {
    return element.propertyName.text;
  }

  return null;
}

function getWithQRCodeBindings(sourceFile: ts.SourceFile): WithQRCodeBindings {
  const bindings = new Set<string>();

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      if (
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== 'next-qr'
      ) {
        continue;
      }

      const importClause = statement.importClause;
      if (importClause?.name) {
        bindings.add(importClause.name.text);
      }

      if (importClause?.namedBindings && ts.isNamedImports(importClause.namedBindings)) {
        for (const element of importClause.namedBindings.elements) {
          const importedName = element.propertyName?.text ?? element.name.text;
          if (importedName === 'withQRCode') {
            bindings.add(element.name.text);
          }
        }
      }

      continue;
    }

    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && isNextQrRequireCall(declaration.initializer)) {
        bindings.add(declaration.name.text);
      }

      if (
        ts.isObjectBindingPattern(declaration.name) &&
        isNextQrRequireCall(declaration.initializer)
      ) {
        for (const element of declaration.name.elements) {
          if (getObjectBindingPropertyName(element) === 'withQRCode') {
            const localName = getObjectBindingElementName(element);
            if (localName) {
              bindings.add(localName);
            }
          }
        }
      }
    }
  }

  return bindings;
}

function getNextQrNamespaceBindings(sourceFile: ts.SourceFile): NextQrNamespaceBindings {
  const bindings = new Set<string>();

  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      if (
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== 'next-qr'
      ) {
        continue;
      }

      const importClause = statement.importClause;
      if (importClause?.namedBindings && ts.isNamespaceImport(importClause.namedBindings)) {
        bindings.add(importClause.namedBindings.name.text);
      }

      continue;
    }

    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && isNextQrRequireCall(declaration.initializer)) {
        bindings.add(declaration.name.text);
      }
    }
  }

  return bindings;
}

function getExpressionBindings(sourceFile: ts.SourceFile): ExpressionBindings {
  const bindings = new Map<string, ts.Expression>();

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) {
        continue;
      }

      bindings.set(declaration.name.text, declaration.initializer);
    }
  }

  return bindings;
}

function resolveExpression(
  expression: ts.Expression,
  bindings: ExpressionBindings,
  visited = new Set<string>()
): ts.Expression {
  if (ts.isParenthesizedExpression(expression)) {
    return resolveExpression(expression.expression, bindings, visited);
  }

  if (!ts.isIdentifier(expression)) {
    return expression;
  }

  if (visited.has(expression.text)) {
    return expression;
  }

  const binding = bindings.get(expression.text);
  if (binding === undefined) {
    return expression;
  }

  visited.add(expression.text);
  return resolveExpression(binding, bindings, visited);
}

function findWithQRCodeCall(
  expression: ts.Expression,
  bindings: ExpressionBindings,
  withQRCodeBindings: WithQRCodeBindings,
  nextQrNamespaceBindings: NextQrNamespaceBindings,
  visitedBindings = new Set<string>()
): ts.CallExpression | null {
  if (ts.isParenthesizedExpression(expression)) {
    return findWithQRCodeCall(
      expression.expression,
      bindings,
      withQRCodeBindings,
      nextQrNamespaceBindings,
      visitedBindings
    );
  }

  if (isWithQRCodeCall(expression, withQRCodeBindings, nextQrNamespaceBindings)) {
    return expression;
  }

  if (ts.isIdentifier(expression)) {
    if (visitedBindings.has(expression.text)) {
      return null;
    }

    const binding = bindings.get(expression.text);
    if (binding === undefined) {
      return null;
    }

    visitedBindings.add(expression.text);
    return findWithQRCodeCall(
      binding,
      bindings,
      withQRCodeBindings,
      nextQrNamespaceBindings,
      visitedBindings
    );
  }

  let found: ts.CallExpression | null = null;

  ts.forEachChild(expression, (child) => {
    if (found !== null || !ts.isExpression(child)) {
      return;
    }

    found = findWithQRCodeCall(
      child,
      bindings,
      withQRCodeBindings,
      nextQrNamespaceBindings,
      new Set(visitedBindings)
    );
  });

  return found;
}

function hasWithQRCodeBinding(sourceFile: ts.SourceFile): boolean {
  return (
    getWithQRCodeBindings(sourceFile).size > 0 || getNextQrNamespaceBindings(sourceFile).size > 0
  );
}

function getWithQRCodeReference(
  withQRCodeBindings: WithQRCodeBindings,
  nextQrNamespaceBindings: NextQrNamespaceBindings
): string {
  if (withQRCodeBindings.has('withQRCode')) {
    return 'withQRCode';
  }

  const [existingBinding] = withQRCodeBindings;
  if (existingBinding) {
    return existingBinding;
  }

  const [namespaceBinding] = nextQrNamespaceBindings;
  return namespaceBinding ? `${namespaceBinding}.withQRCode` : 'withQRCode';
}

function getConfigTarget(sourceFile: ts.SourceFile): ConfigTarget | null {
  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement)) {
      if (!statement.isExportEquals) {
        return {
          expression: statement.expression,
          replaceNode: statement.expression,
        };
      }

      return {
        expression: statement.expression,
        replaceNode: statement,
        wrapWithExportEquals: true,
      };
    }

    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier === undefined &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      const defaultSpecifier = statement.exportClause.elements.find(
        (element) => element.name.text === 'default'
      );

      if (
        defaultSpecifier &&
        (defaultSpecifier.propertyName === undefined ||
          ts.isIdentifier(defaultSpecifier.propertyName))
      ) {
        const localExpression = defaultSpecifier.propertyName ?? defaultSpecifier.name;

        return {
          expression: localExpression,
          replaceNode: statement,
          wrapWithExportDefault: true,
        };
      }
    }

    if (!ts.isExpressionStatement(statement)) {
      continue;
    }

    const expression = statement.expression;
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (isModuleExports(expression.left) ||
        isExportsDefault(expression.left) ||
        isModuleExportsDefault(expression.left))
    ) {
      return {
        expression: expression.right,
        replaceNode: expression.right,
      };
    }
  }

  return null;
}

function isWithQRCodeCall(
  expression: ts.Expression,
  withQRCodeBindings: WithQRCodeBindings,
  nextQrNamespaceBindings: NextQrNamespaceBindings
): expression is ts.CallExpression {
  return (
    ts.isCallExpression(expression) &&
    ((ts.isIdentifier(expression.expression) &&
      (expression.expression.text === 'withQRCode' ||
        withQRCodeBindings.has(expression.expression.text))) ||
      (ts.isPropertyAccessExpression(expression.expression) &&
        expression.expression.name.text === 'withQRCode' &&
        ts.isIdentifier(expression.expression.expression) &&
        nextQrNamespaceBindings.has(expression.expression.expression.text)))
  );
}

function buildImportLine(format: ConfigFormat): string {
  if (format === 'cjs') return `const withQRCode = require('next-qr');`;
  return `import withQRCode from 'next-qr';`;
}

function buildOptionsSnippet(opts: NextQRCodePluginOptions): string {
  const entries: string[] = [];

  if (opts.port !== undefined) entries.push(`port: ${opts.port}`);
  if (opts.path && opts.path !== '/') entries.push(`path: ${JSON.stringify(opts.path)}`);
  if (opts.protocol && opts.protocol !== 'http') {
    entries.push(`protocol: ${JSON.stringify(opts.protocol)}`);
  }
  if (opts.hostFamily && opts.hostFamily !== 'ipv4') {
    entries.push(`hostFamily: ${JSON.stringify(opts.hostFamily)}`);
  }
  if (opts.preferInterface) {
    entries.push(`preferInterface: ${JSON.stringify(opts.preferInterface)}`);
  }
  if (opts.includeHosts?.length) {
    entries.push(`includeHosts: ${JSON.stringify(opts.includeHosts)}`);
  }
  if (opts.excludeHosts?.length) {
    entries.push(`excludeHosts: ${JSON.stringify(opts.excludeHosts)}`);
  }

  return entries.length === 0 ? '' : `, { ${entries.join(', ')} }`;
}

function countTypeReferences(sourceFile: ts.SourceFile, typeName: string): number {
  let count = 0;

  const visit = (node: ts.Node) => {
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === typeName) {
      count += 1;
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return count;
}

function removeStandaloneNextConfigImport(source: string, filePath: string): string {
  const sourceFile = createSourceFile(filePath, source);

  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== 'next'
    ) {
      continue;
    }

    const importClause = statement.importClause;
    if (
      !importClause?.isTypeOnly ||
      !importClause.namedBindings ||
      !ts.isNamedImports(importClause.namedBindings) ||
      importClause.namedBindings.elements.length !== 1
    ) {
      continue;
    }

    const [element] = importClause.namedBindings.elements;
    if ((element?.propertyName?.text ?? element?.name.text) !== 'NextConfig') {
      continue;
    }

    let end = statement.getEnd();
    while (source[end] === '\n' || source[end] === '\r') {
      end += 1;
    }

    return `${source.slice(0, statement.getFullStart())}${source.slice(end)}`;
  }

  return source;
}

function cleanupRedundantNextConfigTyping(
  source: string,
  filePath: string,
  configIdentifier: string | null
): string {
  if (configIdentifier === null) {
    return source;
  }

  const sourceFile = createSourceFile(filePath, source);
  if (countTypeReferences(sourceFile, 'NextConfig') !== 1) {
    return source;
  }

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        declaration.name.text !== configIdentifier ||
        declaration.initializer === undefined ||
        declaration.type === undefined ||
        !ts.isTypeReferenceNode(declaration.type) ||
        !ts.isIdentifier(declaration.type.typeName) ||
        declaration.type.typeName.text !== 'NextConfig'
      ) {
        continue;
      }

      const strippedSource = `${source.slice(0, declaration.name.getEnd())} =${source.slice(
        declaration.initializer.getFullStart()
      )}`;

      return removeStandaloneNextConfigImport(strippedSource, filePath);
    }
  }

  return source;
}

function prependImport(source: string, filePath: string, importLine: string): string {
  const sourceFile = createSourceFile(filePath, source);
  if (hasWithQRCodeBinding(sourceFile)) return source;

  let insertPos = 0;

  for (const statement of sourceFile.statements) {
    const isDirective =
      ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression);

    if (isDirective || ts.isImportDeclaration(statement) || isRequireVariableStatement(statement)) {
      insertPos = statement.end;
      continue;
    }

    break;
  }

  if (insertPos === 0) {
    return `${importLine}\n${source}`;
  }

  return `${source.slice(0, insertPos)}\n${importLine}${source.slice(insertPos)}`;
}

function hasNextDependencyInDir(dir: string): boolean {
  const pkg = readPackageJson(path.join(dir, 'package.json'));
  if (!pkg) return false;

  return !!(pkg.dependencies?.next ?? pkg.devDependencies?.next);
}

function findAncestorNextProject(startDir: string): string | null {
  let current = path.resolve(startDir);

  while (true) {
    if (hasNextDependencyInDir(current)) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }

    current = parent;
  }
}

function findDescendantNextProjects(
  startDir: string,
  maxDepth = MAX_PROJECT_SEARCH_DEPTH
): string[] {
  const results = new Set<string>();
  const visited = new Set<string>();
  const queue: Array<{ depth: number; dir: string }> = [{ depth: 0, dir: path.resolve(startDir) }];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    const dir = current.dir;
    if (visited.has(dir)) continue;
    visited.add(dir);

    if (current.depth > 0 && hasNextDependencyInDir(dir)) {
      results.add(dir);
      continue;
    }

    if (current.depth >= maxDepth) {
      continue;
    }

    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (IGNORED_DIRS.has(entry.name)) continue;
      queue.push({ depth: current.depth + 1, dir: path.join(dir, entry.name) });
    }
  }

  return Array.from(results).sort((left, right) => left.localeCompare(right));
}

export function resolveNextProject(cwd: string): NextProjectResolution {
  const projectRoot = findAncestorNextProject(cwd);
  if (projectRoot) {
    return {
      candidates: [projectRoot],
      projectRoot,
    };
  }

  const candidates = findDescendantNextProjects(cwd);
  if (candidates.length === 1) {
    return {
      candidates,
      projectRoot: candidates[0] ?? null,
    };
  }

  return {
    candidates,
    projectRoot: null,
  };
}

export function findNextConfigFile(cwd: string): string | null {
  for (const name of NEXT_CONFIG_CANDIDATES) {
    const full = path.join(cwd, name);
    if (fs.existsSync(full)) return full;
  }

  return null;
}

export function detectConfigFormat(filePath: string): ConfigFormat {
  const ext = path.extname(filePath);
  if (ext === '.ts' || ext === '.mts') return 'ts';
  if (ext === '.mjs') return 'esm';
  if (ext === '.cjs') return 'cjs';

  const dir = path.dirname(filePath);
  const pkgPath = findNearestPackageJson(dir);
  if (pkgPath) {
    const pkg = readPackageJson(pkgPath);
    if (pkg?.type === 'module') {
      return 'esm';
    }
  }

  return 'cjs';
}

export function findNearestPackageJson(dir: string): string | null {
  let current = path.resolve(dir);

  while (true) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) return candidate;

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return null;
}

export function detectPackageManager(cwd: string): PackageManager {
  let current = path.resolve(cwd);

  while (true) {
    const pkg = readPackageJson(path.join(current, 'package.json'));
    if (typeof pkg?.packageManager === 'string') {
      const name = pkg.packageManager.split('@')[0]?.trim();
      if (name === 'bun') return 'bun';
      if (name === 'pnpm') return 'pnpm';
      if (name === 'yarn') return 'yarn';
      if (name === 'npm') return 'npm';
    }

    if (fs.existsSync(path.join(current, 'bun.lock'))) return 'bun';
    if (fs.existsSync(path.join(current, 'bun.lockb'))) return 'bun';
    if (fs.existsSync(path.join(current, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(current, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(current, 'package-lock.json'))) return 'npm';

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return 'npm';
}

export function hasWithQRCodeSource(source: string, filePath: string): boolean {
  const sourceFile = createSourceFile(filePath, source);
  const target = getConfigTarget(sourceFile);
  if (target === null) {
    return false;
  }

  const bindings = getExpressionBindings(sourceFile);
  const withQRCodeBindings = getWithQRCodeBindings(sourceFile);
  const nextQrNamespaceBindings = getNextQrNamespaceBindings(sourceFile);
  return (
    findWithQRCodeCall(
      target.expression,
      bindings,
      withQRCodeBindings,
      nextQrNamespaceBindings
    ) !== null
  );
}

export function hasWithQRCode(filePath: string): boolean {
  try {
    return hasWithQRCodeSource(fs.readFileSync(filePath, 'utf-8'), filePath);
  } catch {
    return false;
  }
}

export function injectWithQRCode(
  source: string,
  filePath: string,
  opts: NextQRCodePluginOptions = {},
  force = false
): string | null {
  const sourceFile = createSourceFile(filePath, source);
  const target = getConfigTarget(sourceFile);
  if (!target) return null;

  const expression = target.expression;
  const bindings = getExpressionBindings(sourceFile);
  const withQRCodeBindings = getWithQRCodeBindings(sourceFile);
  const nextQrNamespaceBindings = getNextQrNamespaceBindings(sourceFile);
  const withQRCodeReference = getWithQRCodeReference(
    withQRCodeBindings,
    nextQrNamespaceBindings
  );
  const existingWithQRCodeCall = findWithQRCodeCall(
    expression,
    bindings,
    withQRCodeBindings,
    nextQrNamespaceBindings
  );
  const resolvedExpression = resolveExpression(expression, bindings);

  if (
    (existingWithQRCodeCall !== null ||
      (ts.isCallExpression(resolvedExpression) &&
        isWithQRCodeCall(
          resolvedExpression,
          withQRCodeBindings,
          nextQrNamespaceBindings
        ))) &&
    !force
  ) {
    return source;
  }

  const replacementTarget =
    force && existingWithQRCodeCall !== null
      ? existingWithQRCodeCall
      : force &&
          ts.isCallExpression(resolvedExpression) &&
          isWithQRCodeCall(resolvedExpression, withQRCodeBindings, nextQrNamespaceBindings)
        ? resolvedExpression
        : target.replaceNode;
  const baseExpression =
    force && existingWithQRCodeCall !== null && existingWithQRCodeCall.arguments.length > 0
      ? existingWithQRCodeCall.arguments[0]!
      : force &&
          ts.isCallExpression(resolvedExpression) &&
          isWithQRCodeCall(resolvedExpression, withQRCodeBindings, nextQrNamespaceBindings) &&
          resolvedExpression.arguments.length > 0
        ? resolvedExpression.arguments[0]!
        : expression;
  const calleeExpression =
    existingWithQRCodeCall?.expression ??
    (force &&
    ts.isCallExpression(resolvedExpression) &&
    isWithQRCodeCall(resolvedExpression, withQRCodeBindings, nextQrNamespaceBindings)
      ? resolvedExpression.expression
      : null);
  const calleeText =
    calleeExpression !== null
      ? source.slice(calleeExpression.getStart(sourceFile), calleeExpression.getEnd())
      : withQRCodeReference;
  const wrappedCall = `${calleeText}(${source.slice(
    baseExpression.getStart(sourceFile),
    baseExpression.getEnd()
  )}${buildOptionsSnippet(opts)})`;
  const wrappedExpression =
    target.wrapWithExportDefault && replacementTarget === target.replaceNode
      ? `export default ${wrappedCall};`
      : target.wrapWithExportEquals && replacementTarget === target.replaceNode
        ? `export = ${wrappedCall};`
      : wrappedCall;
  const updatedSource = `${source.slice(
    0,
    replacementTarget.getStart(sourceFile)
  )}${wrappedExpression}${source.slice(replacementTarget.getEnd())}`;
  const withImport = prependImport(updatedSource, filePath, buildImportLine(detectConfigFormat(filePath)));
  const configIdentifier = ts.isIdentifier(baseExpression) ? baseExpression.text : null;

  return cleanupRedundantNextConfigTyping(withImport, filePath, configIdentifier);
}

export function isNextProject(cwd: string): boolean {
  return hasNextDependencyInDir(cwd);
}
