import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

function isSyncQueryByAbsence(statement) {
  if (statement.type !== 'ExpressionStatement') return false;
  const call = statement.expression;
  if (
    call.type !== 'CallExpression' ||
    call.callee.type !== 'MemberExpression' ||
    call.callee.computed ||
    call.callee.property.type !== 'Identifier' ||
    call.callee.property.name !== 'toBeInTheDocument'
  ) {
    return false;
  }
  const notMember = call.callee.object;
  if (
    notMember.type !== 'MemberExpression' ||
    notMember.computed ||
    notMember.property.type !== 'Identifier' ||
    notMember.property.name !== 'not'
  ) {
    return false;
  }
  const expectCall = notMember.object;
  if (
    expectCall.type !== 'CallExpression' ||
    expectCall.callee.type !== 'Identifier' ||
    expectCall.callee.name !== 'expect' ||
    expectCall.arguments.length === 0
  ) {
    return false;
  }
  const queryCall = expectCall.arguments[0];
  return (
    queryCall.type === 'CallExpression' &&
    queryCall.callee.type === 'MemberExpression' &&
    !queryCall.callee.computed &&
    queryCall.callee.property.type === 'Identifier' &&
    queryCall.callee.property.name.startsWith('queryBy')
  );
}

function awaitsFindAlert(node) {
  if (!node || typeof node !== 'object') return false;
  if (
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionDeclaration'
  ) {
    return false;
  }
  if (node.type === 'AwaitExpression') {
    const arg = node.argument;
    if (
      arg.type === 'CallExpression' &&
      arg.callee.type === 'MemberExpression' &&
      !arg.callee.computed &&
      arg.callee.property.type === 'Identifier' &&
      arg.callee.property.name === 'findByRole' &&
      arg.arguments.length > 0 &&
      arg.arguments[0].type === 'Literal' &&
      arg.arguments[0].value === 'alert'
    ) {
      return true;
    }
  }
  for (const key of Object.keys(node)) {
    if (key === 'parent') continue;
    const value = node[key];
    if (Array.isArray(value)) {
      if (value.some((child) => awaitsFindAlert(child))) return true;
    } else if (value && typeof value.type === 'string') {
      if (awaitsFindAlert(value)) return true;
    }
  }
  return false;
}

const uiTestRules = {
  rules: {
    'await-alert-before-sync-absence': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Require awaiting findByRole("alert") before synchronously asserting absence with queryBy*().not.toBeInTheDocument().',
        },
        schema: [],
      },
      create(context) {
        return {
          BlockStatement(node) {
            for (let i = 0; i < node.body.length - 1; i += 1) {
              if (
                isSyncQueryByAbsence(node.body[i]) &&
                awaitsFindAlert(node.body[i + 1])
              ) {
                context.report({
                  node: node.body[i],
                  message:
                    "Await findByRole('alert') before synchronously asserting absence with queryBy*().not.toBeInTheDocument().",
                });
              }
            }
          },
        };
      },
    },
  },
};

export default defineConfig([
  globalIgnores(['dist', 'dist-video', 'dist-ssr', 'data']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node, Bun: 'readonly' },
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/EntityDetailsDialog.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(?:^|/)EntityDetails(?:\\.tsx?)?$',
              message:
                'Import EntityDetailsDialog instead of EntityDetails to preserve the lazy modal boundary.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/ui/**/*.test.tsx'],
    plugins: { local: uiTestRules },
    rules: {
      'local/await-alert-before-sync-absence': 'error',
    },
  },
]);
