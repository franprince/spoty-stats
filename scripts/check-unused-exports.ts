import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * Entry points whose exports are consumed by external runtimes or bundlers
 * (Vite, SSR server, Remotion bundler, CLI/server entry).
 */
const ENTRY_POINT_EXPORTS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['src/main.tsx', new Set(['*'])],
  ['src/public.tsx', new Set(['*'])],
  ['src/entry-server.tsx', new Set(['renderHome', 'renderPublicHome'])],
  ['src/server/index.ts', new Set(['*'])],
  ['src/video/index.tsx', new Set(['Root'])],
  ['src/video/build.ts', new Set(['*'])],
]);

/**
 * Exports consumed dynamically via import.meta.glob or dynamic import() patterns
 * that are explicitly documented and allowlisted.
 */
const DYNAMIC_EXPORT_ALLOWLIST: ReadonlyArray<{
  match: (relPath: string) => boolean;
  exports: ReadonlySet<string>;
}> = [
  {
    // Loaded via import.meta.glob('./sections/*.tsx', { eager: true }) in
    // src/dev/kit-gallery/KitGallery.tsx.
    match: (relPath) =>
      relPath.startsWith('src/dev/kit-gallery/sections/') &&
      relPath.endsWith('.tsx'),
    exports: new Set(['order', 'title', 'Section']),
  },
  {
    // Loaded via dynamic import('./TimelineNames') in
    // src/components/home/timeline-names.ts.
    match: (relPath) => relPath === 'src/components/home/TimelineNames.tsx',
    exports: new Set(['TimelineNamesLoader']),
  },
];

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  'dist-video',
  '.git',
]);

interface ExportRecord {
  file: string;
  relPath: string;
  name: string;
  line: number;
  kind: 'top-level' | 're-export';
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (
      /\.(ts|tsx|mts|cts|js|jsx)$/.test(entry.name) &&
      !entry.name.endsWith('.d.ts')
    ) {
      out.push(full);
    }
  }
  return out;
}

function resolveRelativeModule(
  fromFile: string,
  specifier: string,
): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    base.replace(/\.(js|jsx|mjs|cjs)$/, '.ts'),
    base.replace(/\.(js|jsx|mjs|cjs)$/, '.tsx'),
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.cts`,
    `${base}.js`,
    `${base}.jsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    path.join(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function collectBindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
  } else if (ts.isObjectBindingPattern(name)) {
    for (const el of name.elements) {
      if (el.propertyName && ts.isIdentifier(el.propertyName)) {
        out.push(el.propertyName.text);
      } else if (ts.isIdentifier(el.name)) {
        out.push(el.name.text);
      } else {
        collectBindingNames(el.name, out);
      }
    }
  } else if (ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) {
        collectBindingNames(el.name, out);
      }
    }
  }
}

function collectPropertyAccesses(
  root: ts.Node,
  identName: string,
  onProperty: (prop: string) => void,
): void {
  function visit(node: ts.Node): void {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === identName
    ) {
      onProperty(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(root);
}

function isAllowlisted(relPath: string, exportName: string): boolean {
  const entryAllowed = ENTRY_POINT_EXPORTS.get(relPath);
  if (entryAllowed && (entryAllowed.has('*') || entryAllowed.has(exportName))) {
    return true;
  }
  for (const rule of DYNAMIC_EXPORT_ALLOWLIST) {
    if (
      rule.match(relPath) &&
      (rule.exports.has('*') || rule.exports.has(exportName))
    ) {
      return true;
    }
  }
  return false;
}

function main(): void {
  const srcFiles = walkTsFiles(path.join(ROOT, 'src'));
  const srcFileSet = new Set(srcFiles);
  const consumerFiles = [
    ...srcFiles,
    ...walkTsFiles(path.join(ROOT, 'tests')),
    ...walkTsFiles(path.join(ROOT, 'scripts')),
    path.join(ROOT, 'vite.config.ts'),
    path.join(ROOT, 'vitest.config.ts'),
  ].filter((file) => fs.existsSync(file));

  const exportsByFile = new Map<string, ExportRecord[]>();
  const referencesByFile = new Map<string, Set<string>>();

  const addReference = (targetFile: string, name: string): void => {
    let refs = referencesByFile.get(targetFile);
    if (!refs) {
      refs = new Set();
      referencesByFile.set(targetFile, refs);
    }
    refs.add(name);
  };

  for (const file of consumerFiles) {
    const code = fs.readFileSync(file, 'utf8');
    const scriptKind =
      file.endsWith('.tsx') || file.endsWith('.jsx')
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(
      file,
      code,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );
    const relPath = path.relative(ROOT, file).split(path.sep).join('/');
    const getLine = (pos: number): number =>
      sf.getLineAndCharacterOfPosition(pos).line + 1;
    const fileExports: ExportRecord[] = [];
    const isSrcFile = srcFileSet.has(file);

    for (const stmt of sf.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const target = resolveRelativeModule(file, stmt.moduleSpecifier.text);
        if (target && stmt.importClause) {
          if (stmt.importClause.name) {
            addReference(target, 'default');
          }
          const nb = stmt.importClause.namedBindings;
          if (nb) {
            if (ts.isNamespaceImport(nb)) {
              addReference(target, '*');
            } else if (ts.isNamedImports(nb)) {
              for (const el of nb.elements) {
                const orig = el.propertyName
                  ? el.propertyName.text
                  : el.name.text;
                addReference(target, orig);
              }
            }
          }
        }
      } else if (ts.isExportDeclaration(stmt)) {
        if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
          const target = resolveRelativeModule(file, stmt.moduleSpecifier.text);
          if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
            for (const el of stmt.exportClause.elements) {
              const orig = el.propertyName
                ? el.propertyName.text
                : el.name.text;
              if (target) addReference(target, orig);
              if (isSrcFile) {
                fileExports.push({
                  file,
                  relPath,
                  name: el.name.text,
                  line: getLine(el.getStart(sf)),
                  kind: 're-export',
                });
              }
            }
          } else if (
            stmt.exportClause &&
            ts.isNamespaceExport(stmt.exportClause)
          ) {
            if (target) addReference(target, '*');
            if (isSrcFile) {
              fileExports.push({
                file,
                relPath,
                name: stmt.exportClause.name.text,
                line: getLine(stmt.exportClause.getStart(sf)),
                kind: 're-export',
              });
            }
          } else if (target) {
            addReference(target, '*');
          }
        } else if (
          isSrcFile &&
          stmt.exportClause &&
          ts.isNamedExports(stmt.exportClause)
        ) {
          for (const el of stmt.exportClause.elements) {
            fileExports.push({
              file,
              relPath,
              name: el.name.text,
              line: getLine(el.getStart(sf)),
              kind: 'top-level',
            });
          }
        }
      } else if (isSrcFile) {
        if (ts.isExportAssignment(stmt)) {
          fileExports.push({
            file,
            relPath,
            name: 'default',
            line: getLine(stmt.getStart(sf)),
            kind: 'top-level',
          });
          continue;
        }
        const modifiers = ts.canHaveModifiers(stmt)
          ? ts.getModifiers(stmt)
          : undefined;
        const hasExport = modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        );
        if (!hasExport) continue;
        const hasDefault = modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.DefaultKeyword,
        );
        if (hasDefault) {
          fileExports.push({
            file,
            relPath,
            name: 'default',
            line: getLine(stmt.getStart(sf)),
            kind: 'top-level',
          });
        } else if (
          ts.isFunctionDeclaration(stmt) ||
          ts.isClassDeclaration(stmt) ||
          ts.isInterfaceDeclaration(stmt) ||
          ts.isTypeAliasDeclaration(stmt) ||
          ts.isEnumDeclaration(stmt)
        ) {
          if (stmt.name) {
            fileExports.push({
              file,
              relPath,
              name: stmt.name.text,
              line: getLine(stmt.getStart(sf)),
              kind: 'top-level',
            });
          }
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            const names: string[] = [];
            collectBindingNames(decl.name, names);
            for (const name of names) {
              fileExports.push({
                file,
                relPath,
                name,
                line: getLine(decl.getStart(sf)),
                kind: 'top-level',
              });
            }
          }
        }
      }
    }

    // Visit AST for dynamic import() and TypeScript import('...').Type nodes.
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const target = resolveRelativeModule(file, node.arguments[0].text);
        if (target) {
          let matchedNamed = false;
          // Pattern 1: import('./mod').then((m) => ... m.Foo ...) or .then(({ Foo }) => ...)
          if (
            ts.isPropertyAccessExpression(node.parent) &&
            node.parent.name.text === 'then' &&
            ts.isCallExpression(node.parent.parent) &&
            node.parent.parent.arguments.length >= 1
          ) {
            const cb = node.parent.parent.arguments[0];
            if (
              (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) &&
              cb.parameters.length >= 1
            ) {
              const param = cb.parameters[0].name;
              if (ts.isObjectBindingPattern(param)) {
                const names: string[] = [];
                collectBindingNames(param, names);
                for (const name of names) {
                  addReference(target, name);
                  matchedNamed = true;
                }
              } else if (ts.isIdentifier(param)) {
                collectPropertyAccesses(cb.body, param.text, (prop) => {
                  addReference(target, prop);
                  matchedNamed = true;
                });
              }
            }
          }
          // Pattern 2: const { Foo } = await import('./mod') or const m = await import('./mod')
          if (ts.isAwaitExpression(node.parent)) {
            const awaitExpr = node.parent;
            if (ts.isVariableDeclaration(awaitExpr.parent)) {
              const varName = awaitExpr.parent.name;
              if (ts.isObjectBindingPattern(varName)) {
                const names: string[] = [];
                collectBindingNames(varName, names);
                for (const name of names) {
                  addReference(target, name);
                  matchedNamed = true;
                }
              } else if (ts.isIdentifier(varName)) {
                const scope = awaitExpr.parent.parent.parent.parent ?? sf;
                collectPropertyAccesses(scope, varName.text, (prop) => {
                  addReference(target, prop);
                  matchedNamed = true;
                });
              }
            }
          }
          // Fallback: lazy(() => import('./mod')) consumes default export.
          if (!matchedNamed) {
            addReference(target, 'default');
          }
        }
      }

      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        const target = resolveRelativeModule(file, node.argument.literal.text);
        if (target) {
          if (node.qualifier && ts.isIdentifier(node.qualifier)) {
            addReference(target, node.qualifier.text);
          } else {
            addReference(target, '*');
          }
        }
      }

      ts.forEachChild(node, visit);
    };
    visit(sf);

    if (fileExports.length > 0) {
      exportsByFile.set(file, fileExports);
    }
  }

  const unused: ExportRecord[] = [];
  for (const [file, exps] of exportsByFile) {
    const refs = referencesByFile.get(file);
    if (refs?.has('*')) continue;
    for (const exp of exps) {
      if (isAllowlisted(exp.relPath, exp.name)) continue;
      if (!refs?.has(exp.name)) {
        unused.push(exp);
      }
    }
  }

  unused.sort((a, b) => a.relPath.localeCompare(b.relPath) || a.line - b.line);

  if (unused.length > 0) {
    console.error(
      `Found ${unused.length} unreferenced export${unused.length === 1 ? '' : 's'}:`,
    );
    for (const exp of unused) {
      console.error(`  ${exp.relPath}:${exp.line} ${exp.name} (${exp.kind})`);
    }
    process.exit(1);
  }

  console.log(
    `Unused-export check passed (${srcFiles.length} source files scanned, 0 unreferenced exports).`,
  );
}

main();
