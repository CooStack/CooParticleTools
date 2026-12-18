import { DEFAULT_THEME_ID } from '../theme/options.js';

export interface EditorDocument {
  path: string;
  title: string;
  component: string;
  entry?: string;
  styles: string[];
  body: Record<string, string>;
  scripts?: string[];
  workspace?: boolean;
  router?: boolean;
  props?: Record<string, boolean>;
  componentStylesFirst?: boolean;
}

const shared = 'editors/assets/shared/css/';
const motion = `${shared}ui-motion.css`;
const themes = [`${shared}glass-theme.css`, `${shared}corporate-clean.css`];
const styleKitThemes = [`${shared}macos-vibrancy.css`, `${shared}japanese-fresh.css`];
const editorStyles = [
  ...themes,
  `${shared}custom-select.css`,
  `${shared}control-contrast.css`,
  `${shared}editor-islands.css`,
  `${shared}workspace-layout.css`,
  motion,
  ...styleKitThemes
];
const lightweightStyles = [...themes, `${shared}custom-select.css`, motion, ...styleKitThemes];
const islands = { 'data-theme': DEFAULT_THEME_ID, 'data-editor-layout': 'islands' };

export const editorDocuments: Record<string, EditorDocument> = {
  pointsbuilder: {
    path: 'editors/pointsbuilder.html',
    title: 'PointsBuilder 可视化构建器',
    component: 'pointsbuilder/PointsBuilderEditor',
    entry: 'pointsbuilder/editor/pointsbuilder.entry',
    styles: ['editors/assets/points_builder/css/style.css', ...editorStyles],
    body: islands,
    workspace: true,
    router: true
  },
  compositionPointsbuilder: {
    path: 'editors/composition_pointsbuilder.html',
    title: 'CompositionBuilder - PointsBuilder 编辑器',
    component: 'pointsbuilder/PointsBuilderEditor',
    entry: 'pointsbuilder/editor/composition.entry',
    styles: ['editors/assets/points_builder/css/style.css', ...editorStyles],
    body: { ...islands, class: 'composition-no-kotlin' },
    props: { composition: true },
    workspace: true,
    router: true
  },
  composition: {
    path: 'editors/composition_builder.html',
    title: 'Composition 构建器',
    component: 'composition/CompositionEditor',
    entry: 'composition/editor/composition.entry',
    styles: ['editors/assets/composition_builder/css/style.css', ...editorStyles, `${shared}vector-input.css`],
    body: islands,
    workspace: true,
    router: true
  },
  shader: {
    path: 'editors/shader_builder.html',
    title: 'RendererAPI 着色器构建器',
    component: 'shaderbuilder/ShaderEditor',
    entry: 'shaderbuilder/editor/shader.entry',
    styles: ['editors/assets/shader_builder/css/style.css', ...editorStyles],
    scripts: ['editors/assets/shader_builder/js/jszip.min.js'],
    body: { ...islands, 'data-editor-kind': 'shader' },
    workspace: true,
    router: true
  },
  generator: {
    path: 'editors/generator.html',
    title: '粒子发射器可视化',
    component: 'generator/EmitterEditor',
    entry: 'generator/editor/generator.entry',
    styles: ['editors/assets/emitter_generator/css/style.css', ...lightweightStyles],
    scripts: [
      'https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js',
      'https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js',
      'https://cdn.jsdelivr.net/npm/noisejs@2.1.0/index.min.js'
    ],
    body: { 'data-theme': DEFAULT_THEME_ID },
    router: true
  },
  bezier: {
    path: 'editors/bezier.html',
    title: '贝塞尔曲线生成工具',
    component: 'bezier/BezierEditor',
    styles: [`${shared}workbench-theme.css`, ...lightweightStyles],
    body: { 'data-theme': DEFAULT_THEME_ID },
    router: true,
    componentStylesFirst: true
  },
  compositionBezier: {
    path: 'editors/assets/composition_builder/bezier_tool.html',
    title: 'Bezier Scale 工具',
    component: 'composition/CompositionBezierEditor',
    styles: [`${shared}workbench-theme.css`, ...lightweightStyles],
    body: { 'data-theme': DEFAULT_THEME_ID },
    componentStylesFirst: true
  },
  codeTip: {
    path: 'editors/assets/code_tip/index.html',
    title: 'CodeTip 中文演示 - 纯静态 JS/TS 智能提示编辑器',
    component: 'code-tip/CodeTipPage',
    styles: ['editors/assets/code_tip/css/code_tip.css', ...lightweightStyles],
    body: { class: 'ct-demo-page', 'data-theme': DEFAULT_THEME_ID }
  }
};
