import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from 'vue/compiler-sfc';
import { editorDocuments } from '../src/modules/editor-host/documents.ts';
import { renderEditorShell } from '../scripts/editor-documents.ts';

export const EDITOR_DOCUMENT_COMPONENTS = {
  'pointsbuilder.html': 'pointsbuilder/PointsBuilderEditor.vue',
  'composition_pointsbuilder.html': 'pointsbuilder/PointsBuilderEditor.vue',
  'composition_builder.html': 'composition/CompositionEditor.vue',
  'generator.html': 'generator/EmitterEditor.vue',
  'shader_builder.html': 'shaderbuilder/ShaderEditor.vue',
  'bezier.html': 'bezier/BezierEditor.vue',
  'assets/composition_builder/bezier_tool.html': 'composition/CompositionBezierEditor.vue',
  'assets/code_tip/index.html': 'code-tip/CodeTipPage.vue'
};

export function documentDefinition(page) {
  const definition = Object.values(editorDocuments).find(value => value.path === `editors/${page}`);
  assert.ok(definition, `missing document manifest entry: ${page}`);
  return definition;
}

export function documentShell(page, base = '/') {
  const entry = Object.entries(editorDocuments).find(([, value]) => value.path === `editors/${page}`);
  assert.ok(entry, `missing document manifest entry: ${page}`);
  return renderEditorShell(entry[0], base);
}

export async function readDocumentTemplate(page) {
  const component = EDITOR_DOCUMENT_COMPONENTS[page];
  assert.ok(component, `unknown editor document: ${page}`);
  const filename = new URL(`../src/pages/${component}`, import.meta.url);
  const source = await readFile(filename, 'utf8');
  const { descriptor, errors } = parse(source, { filename: filename.pathname });
  assert.deepEqual(errors, [], `${component} must be a valid Vue SFC`);
  assert.ok(descriptor.template, `${component} must own its document template`);
  return descriptor.template.content;
}
