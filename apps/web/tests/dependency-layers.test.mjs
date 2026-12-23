import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { parse } from 'vue/compiler-sfc';

// 检查源码依赖（也包括类型、重导出和字面量 import()），不执行编辑器或初始化浏览器环境。
const root = new URL('../src/', import.meta.url);
const files = new Set(readdirSync(root, { recursive: true })
  .filter(name => /\.(?:ts|js|vue)$/.test(name) && !name.endsWith('.d.ts'))
  .map(name => name.replaceAll('\\', '/')));

function imports(file) {
  let source = readFileSync(new URL(file, root), 'utf8');
  if (file.endsWith('.vue')) {
    const { script, scriptSetup } = parse(source, { filename: file }).descriptor;
    source = [script?.content, scriptSetup?.content].join('\n');
  }
  const edges = [];
  function add(specifier, lazy = false) {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return;
    let target = specifier.text;
    if (target.startsWith('.')) {
      const base = path.join(path.dirname(file), target.split('?')[0]);
      const extensions = ['', '.ts', '.js', '.vue', '/index.ts', '/index.js'];
      target = extensions.map(ext => base + ext).find(name => files.has(name)) ?? base;
    }
    edges.push({ target, lazy });
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    if (ts.isImportTypeNode(node)) add(node.argument.literal);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], true);
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS));
  return edges;
}

const graph = new Map(Array.from(files, file => [file, imports(file)]));

function checkDependencies(entries, forbidden, { staticOnly = false } = {}) {
  const seen = new Set();
  function visit(file, chain) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const { target, lazy } of graph.get(file) ?? []) {
      if (staticOnly && lazy) continue;
      const next = [...chain, target];
      assert.ok(!forbidden.test(target), next.join(' → '));
      visit(target, next);
    }
  }
  for (const file of entries) {
    assert.ok(graph.has(file), file);
    visit(file, [file]);
  }
}

test('the Web source graph is acyclic, including type imports', () => {
  const done = new Set(), stack = new Set();
  function visit(file) {
    if (!graph.has(file) || done.has(file)) return;
    if (stack.has(file)) assert.fail([...stack, file].join(' → '));
    stack.add(file);
    for (const { target } of graph.get(file)) visit(target);
    stack.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
});

test('the application entry only reaches project factories and 3D editors via lazy imports', () => {
  checkDependencies(['main.js'], /^three(?:-editor)?(?:\/|$)|^modules\/(?:projects\/project-types|generator\/defaults)\.js$/, { staticOnly: true });
});

test('project discovery, shell navigation and preferences do not load editor factories', () => {
  checkDependencies([
    'modules/projects/particle-project-tree.js', 'modules/projects/workspace-items.js',
    'modules/projects/asset-catalog.ts', 'services/shell/electron-shell.js',
    'modules/preferences/auto-save.js', 'modules/theme/app-theme.js', 'modules/theme/motion.ts',
    'modules/theme/glass-surface.js', 'modules/theme/preview-colors.js'
  ], /^(?:components\/|pages\/|three(?:-editor)?(?:\/|$)|modules\/(?:projects\/project-types\.js|generator\/|composition\/|pointsbuilder\/|display\/|animation\/))/);
  checkDependencies(['services/shell/bridge.js'], /^modules\//);
});

test('domain helpers stay independent of UI, concrete services and editor implementations', () => {
  checkDependencies([
    'modules/projects/project-format.ts', 'modules/projects/asset-catalog.ts', 'modules/projects/workspace-files.ts',
    'modules/bezier/keyframe.ts', 'modules/pointsbuilder/kinds.js', 'modules/pointsbuilder/workspace-kotlin.ts',
    'modules/composition/tree/actions.ts', 'modules/composition/kotlin-mapping.ts',
    'modules/display/scene.ts', 'modules/animation/kotlin.js'
  ], /^(?:components|pages|services|vue|vue-router)(?:\/|$)|\/editor\/|\.vue$/);
  checkDependencies(['modules/pointsbuilder/affine-transform.ts'], /^three(?:-editor)?(?:\/|$)/);
  checkDependencies(['modules/code-tip/core-types.ts'], /^modules\/code-tip\/compiler\.ts$/);
  checkDependencies(['modules/display/project.ts'], /^modules\/display\/scene\.ts$/);
  checkDependencies(['modules/display/scene.ts'], /^modules\/animation\//);
  checkDependencies(['modules/pointsbuilder/editor/workspace-codegen.ts'], /^services\/shell\//);
});
