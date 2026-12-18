import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router';
import { deploymentProfile } from '../config/deployment.js';
import { getElectronShell } from '../services/shell/electron-shell.js';
import WorkbenchPage from '../pages/WorkbenchPage.vue';
import CompositionPointsBuilderPage from '../pages/CompositionPointsBuilderPage.vue';
import ShaderBuilderPage from '../pages/ShaderBuilderPage.vue';
import GeneratorPointsBuilderPage from '../pages/GeneratorPointsBuilderPage.vue';
import BezierToolPage from '../pages/BezierToolPage.vue';
import PluginsPage from '../pages/PluginsPage.vue';
import { EDITOR_PAGE_LOADERS } from './page-loaders.js';

const routes = [
  { path: '/', redirect: '/workbench' },
  { path: '/workbench', name: 'workbench', component: WorkbenchPage, meta: { title: 'CooParticlesAPI Tools', fullBleed: true } },
  {
    path: '/project-workspace', name: 'project-workspace', component: { render: () => null },
    beforeEnter: () => getElectronShell()?.listParticleWorkspace ? true : { name: 'workbench' },
    meta: { title: '项目工作区', fullBleed: true }
  },
  { path: '/home', redirect: '/workbench' },
  { path: '/animation', name: 'animation', component: () => import('../pages/AnimationPage.vue'), meta: { title: 'Animation', fullBleed: true } },
  { path: '/display', name: 'display', component: () => import('../pages/DisplayPage.vue'), meta: { title: 'DisplayEntity', fullBleed: true } },
  { path: '/pointsbuilder', name: 'pointsbuilder', component: EDITOR_PAGE_LOADERS.pointsbuilder, meta: { title: 'Points Builder', fullBleed: true } },
  { path: '/composition', name: 'composition', component: EDITOR_PAGE_LOADERS.composition, meta: { title: 'Composition Builder', fullBleed: true } },
  { path: '/composition-pointsbuilder', name: 'composition-pointsbuilder', component: CompositionPointsBuilderPage, meta: { title: 'Composition Points Builder', fullBleed: true } },
  { path: '/shader-builder', name: 'shader-builder', component: ShaderBuilderPage, meta: { title: 'RendererAPI Shader Builder', fullBleed: true } },
  { path: '/generator', name: 'generator', component: EDITOR_PAGE_LOADERS.generator, meta: { title: 'Emitter Generator', fullBleed: true } },
  { path: '/generator-pointsbuilder', name: 'generator-pointsbuilder', component: GeneratorPointsBuilderPage, meta: { title: 'Emitter Points Builder', fullBleed: true } },
  { path: '/bezier', name: 'bezier', component: BezierToolPage, meta: { title: 'Bezier Tool', fullBleed: true } },
  { path: '/plugins', name: 'plugins', component: PluginsPage, meta: { title: 'Plugins', fullBleed: true } }
];

const history = deploymentProfile.usesHashRouter
  ? createWebHashHistory(deploymentProfile.appBase)
  : createWebHistory(deploymentProfile.appBase);

const router = createRouter({
  history,
  routes
});

router.afterEach((to) => {
  if (typeof document !== 'undefined') {
    document.title = to.meta?.title || 'CooParticlesAPI Tools';
  }
});

export default router;
