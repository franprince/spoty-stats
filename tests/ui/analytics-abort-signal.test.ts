// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { analyticalPaths } from '../../src/shared/analytics-cache';

const ANALYTICAL_PATH_SET = new Set<string>(analyticalPaths);

function collectClientSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (path === 'src/server') return [];
      return collectClientSourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(path) ? [path] : [];
  });
}

function extractLeadingString(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return node.head.text;
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    return extractLeadingString(node.left);
  }
  if (ts.isParenthesizedExpression(node)) {
    return extractLeadingString(node.expression);
  }
  return null;
}

function propertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

function isNonGetMutationInit(init: ts.Expression | undefined): boolean {
  if (!init || !ts.isObjectLiteralExpression(init)) return false;
  for (const prop of init.properties) {
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'method') {
      return true;
    }
    if (
      ts.isPropertyAssignment(prop) &&
      propertyNameText(prop.name) === 'method'
    ) {
      const value = prop.initializer;
      if (ts.isStringLiteral(value) && value.text.toUpperCase() === 'GET') {
        return false;
      }
      return true;
    }
  }
  return false;
}

function extractSignalIdentifier(
  init: ts.Expression | undefined,
): string | null {
  if (!init || !ts.isObjectLiteralExpression(init)) return null;
  for (const prop of init.properties) {
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'signal') {
      return prop.name.text;
    }
    if (
      ts.isPropertyAssignment(prop) &&
      propertyNameText(prop.name) === 'signal' &&
      ts.isIdentifier(prop.initializer) &&
      prop.initializer.text !== 'undefined'
    ) {
      return prop.initializer.text;
    }
  }
  return null;
}

function bindingContainsIdentifier(
  name: ts.BindingName,
  target: string,
): boolean {
  if (ts.isIdentifier(name)) return name.text === target;
  if (ts.isObjectBindingPattern(name)) {
    return name.elements.some((el) =>
      bindingContainsIdentifier(el.name, target),
    );
  }
  if (ts.isArrayBindingPattern(name)) {
    return name.elements.some(
      (el) =>
        ts.isBindingElement(el) && bindingContainsIdentifier(el.name, target),
    );
  }
  return false;
}

function isBoundToEnclosingFunctionParam(
  node: ts.Node,
  identifier: string,
): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionLike(current)) {
      const bound = current.parameters.some((param) =>
        bindingContainsIdentifier(param.name, identifier),
      );
      if (bound) return true;
    }
  }
  return false;
}

interface AuditedCall {
  file: string;
  line: number;
  pathname: string;
  signalName: string | null;
  signalBoundToParam: boolean;
}

function auditAnalyticsGetCalls(): AuditedCall[] {
  const results: AuditedCall[] = [];
  for (const file of collectClientSourceFiles('src')) {
    const source = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'api'
      ) {
        const arg0 = node.arguments[0];
        const arg1 = node.arguments[1];
        const leading = arg0 ? extractLeadingString(arg0) : null;
        const pathname = leading ? leading.split('?')[0] : null;
        if (
          pathname &&
          ANALYTICAL_PATH_SET.has(pathname) &&
          !isNonGetMutationInit(arg1)
        ) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          const signalName = extractSignalIdentifier(arg1);
          const signalBoundToParam =
            signalName !== null &&
            isBoundToEnclosingFunctionParam(node, signalName);
          results.push({
            file,
            line: line + 1,
            pathname,
            signalName,
            signalBoundToParam,
          });
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sf);
  }
  return results;
}

describe('analytics AbortSignal forwarding contract', () => {
  it('forwards a queryFn AbortSignal on every client analytics GET api() call, including prefetches', () => {
    const audited = auditAnalyticsGetCalls();

    const violations = audited
      .filter((call) => !call.signalName || !call.signalBoundToParam)
      .map((call) => {
        const detail = !call.signalName
          ? 'missing { signal } option'
          : `signal "${call.signalName}" is not bound to an enclosing function parameter`;
        return `${call.file}:${call.line} (${call.pathname}): ${detail}`;
      });

    expect(violations).toEqual([]);

    // Ensure every analytics caller modified for AbortSignal forwarding (including prefetches) is covered.
    const requiredCalls: Array<[string, string]> = [
      ['src/App.tsx', '/api/report'],
      ['src/App.tsx', '/api/home-timeline'],
      ['src/App.tsx', '/api/listening-stories'],
      ['src/components/EntityDetails.tsx', '/api/entity'],
      ['src/components/ListeningStories.tsx', '/api/listening-stories'],
      ['src/components/SoundtrackStudio.tsx', '/api/soundtrack'],
      ['src/components/SoundtrackStudio.tsx', '/api/soundtrack/choices'],
      ['src/components/archive/ImportSummary.tsx', '/api/milestones'],
      ['src/components/details/DetailsEras.tsx', '/api/listening-stories/eras'],
      ['src/components/explore/CompareEras.tsx', '/api/explore/compare'],
      ['src/components/explore/ListeningContext.tsx', '/api/explore/context'],
      [
        'src/components/explore/RediscoveryQueue.tsx',
        '/api/explore/rediscovery',
      ],
      ['src/components/explore/Sessions.tsx', '/api/explore/sessions'],
      [
        'src/components/explore/context/PlacesDevices.tsx',
        '/api/explore/context',
      ],
      ['src/components/explore/context/PlayStarts.tsx', '/api/explore/context'],
      ['src/components/explore/useCoverageYears.ts', '/api/explore/coverage'],
      ['src/components/favorites/SpokenContent.tsx', '/api/spoken'],
      ['src/components/home/Home.tsx', '/api/home-timeline'],
      ['src/components/home/RecordWall.tsx', '/api/home-timeline'],
      [
        'src/components/listening-stories/Favorites.tsx',
        '/api/listening-stories/favorites',
      ],
      ['src/components/moments/Milestones.tsx', '/api/milestones'],
    ];

    for (const [file, pathname] of requiredCalls) {
      expect(
        audited.some(
          (call) => call.file === file && call.pathname === pathname,
        ),
        `Expected ${file} to call api('${pathname}...')`,
      ).toBe(true);
    }

    // useCoverageYears.ts issues both the compact summary and per-year coverage queries.
    expect(
      audited.filter(
        (call) =>
          call.file === 'src/components/explore/useCoverageYears.ts' &&
          call.pathname === '/api/explore/coverage',
      ),
    ).toHaveLength(2);
  });

  it('forwards TanStack Query AbortSignal inside useRetainedQuery', () => {
    const file = 'src/retained-query.ts';
    const source = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

    const retainedCalls: Array<{
      signalName: string | null;
      bound: boolean;
    }> = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'api'
      ) {
        const signalName = extractSignalIdentifier(node.arguments[1]);
        retainedCalls.push({
          signalName,
          bound:
            signalName !== null &&
            isBoundToEnclosingFunctionParam(node, signalName),
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    expect(retainedCalls).toHaveLength(1);
    expect(retainedCalls[0]).toEqual({ signalName: 'signal', bound: true });
  });
});
