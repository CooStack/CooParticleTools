import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import { editorDocumentsPlugin } from './scripts/editor-documents.ts';
import { codeTipSandboxPlugin } from './scripts/code-tip-sandbox.ts';

function normalizeBase(rawBase = '/') {
  const text = String(rawBase || '/').trim();
  if (!text || text === '/') return '/';
  const withLeading = text.startsWith('/') ? text : `/${text}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function resolveGithubPagesBase(repository) {
  const repo = String(repository || '').trim();
  if (!repo) return '/';
  const repoName = repo.split('/')[1] || '';
  if (!repoName || repoName.endsWith('.github.io')) {
    return '/';
  }
  return `/${repoName}/`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const deployTarget = String(env.VITE_DEPLOY_TARGET || 'local').trim();
  const defaultBase = deployTarget === 'github-pages'
    ? resolveGithubPagesBase(env.GITHUB_REPOSITORY)
    : '/';

  return {
    base: normalizeBase(env.VITE_APP_BASE || defaultBase),
    plugins: [vue(), editorDocumentsPlugin(), codeTipSandboxPlugin()],
    server: {
      host: '0.0.0.0',
      port: 5173
    }
  };
});
