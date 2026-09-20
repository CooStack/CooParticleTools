export const EDITOR_PAGE_LOADERS = Object.freeze({
  composition: () => import('../pages/CompositionBuilderPage.vue'),
  pointsbuilder: () => import('../pages/PointsBuilderPage.vue'),
  generator: () => import('../pages/GeneratorPage.vue')
});
