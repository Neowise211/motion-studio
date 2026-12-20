import { parse } from '@babel/parser';
import { err, ok, type Result, SCENE_LIMITS } from '@motion-studio/core';
import { transform } from 'sucrase';

export type Diagnostic = { message: string; line?: number; column?: number };
function failure(message: string, pos?: { line: number; column: number } | null) {
  return err({
    code: 'COMPILE_ERROR',
    message,
    diagnostics: [{ message, line: pos?.line ?? 1, column: (pos?.column ?? 0) + 1 }],
  });
}

// Sucrase erases unused imports and accepts some invalid syntax. Inspect the
// original syntax tree first, including type-only and nested dynamic imports.
export function compileDefinition(source: string): Result<{ compiled: string }> {
  if (new TextEncoder().encode(source).length > SCENE_LIMITS.maxSourceBytes)
    return failure('Scene source exceeds 32 KiB.');
  try {
    const { program } = parse(source, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript'],
      createImportExpressions: true,
    });
    let hasDefault = false;
    for (const node of program.body) {
      if (node.type === 'ExportDefaultDeclaration') {
        const kind = node.declaration.type;
        if (
          !['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'Identifier'].includes(
            kind,
          )
        )
          return failure('Export a scene function by default.', node.loc?.start);
        hasDefault = true;
      }
      if (node.type === 'ExportNamedDeclaration' && node.exportKind !== 'type') {
        for (const spec of node.specifiers) {
          if (
            spec.type === 'ExportSpecifier' &&
            spec.exportKind !== 'type' &&
            spec.exported.type === 'Identifier' &&
            spec.exported.name === 'default'
          )
            hasDefault = true;
        }
      }
      if (
        (node.type === 'ExportAllDeclaration' ||
          node.type === 'ExportNamedDeclaration' ||
          node.type === 'ImportDeclaration') &&
        node.source &&
        node.source.value !== 'remotion'
      )
        return failure('Only imports from remotion are supported.', node.source.loc?.start);
    }
    if (!hasDefault) return failure('Export a scene function by default.');
    const pending: unknown[] = [program];
    while (pending.length) {
      const item = pending.pop();
      if (!item || typeof item !== 'object') continue;
      if (!('type' in item)) {
        if (Array.isArray(item)) pending.push(...item);
        continue;
      }
      const node = item as { loc?: { start: { line: number; column: number } } };
      if (item.type === 'CallExpression' || item.type === 'OptionalCallExpression') {
        const { callee, arguments: args } = item as {
          callee?: { type: string; name?: string };
          arguments?: Array<{ type: string; value?: string }>;
        };
        if (
          callee?.type === 'Identifier' &&
          callee.name === 'require' &&
          (args?.length !== 1 || args[0]?.type !== 'StringLiteral' || args[0].value !== 'remotion')
        ) {
          return failure('Only require("remotion") is supported.', node.loc?.start);
        }
      }
      if (
        item.type === 'ImportExpression' ||
        item.type === 'TSImportEqualsDeclaration' ||
        item.type === 'TSImportType' ||
        item.type === 'MetaProperty' ||
        ('async' in item && item.async) ||
        item.type === 'AwaitExpression'
      ) {
        return failure('Use synchronous scenes and static imports only.', node.loc?.start);
      }
      pending.push(...Object.values(item));
    }
    const { code } = transform(source, {
      transforms: ['typescript', 'jsx', 'imports'],
      // Keep JSX helpers out of the short names agents commonly use for
      // component parameters. The guest still exposes h and Fragment for
      // definitions compiled before this pragma changed.
      jsxPragma: '__msJsx',
      jsxFragmentPragma: '__msFragment',
      production: true,
    });
    return ok({ compiled: code });
  } catch (error) {
    const loc = (error as { loc?: { line: number; column: number } }).loc;
    return failure('Invalid scene syntax. Check the TSX at the reported location.', loc);
  }
}
