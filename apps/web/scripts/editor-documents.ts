import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import { editorDocuments } from '../src/modules/editor-host/documents.ts';

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

export function renderEditorShell(key: string, base: string): string {
  const definition = editorDocuments[key];
  const asset = (value: string) => escapeAttribute(/^https?:/.test(value) ? value : `${base}${value}`);
  const styles = definition.styles.map(href => `<link rel="stylesheet" href="${asset(href)}">`).join('\n');
  const scripts = (definition.scripts || []).map(src => `<script src="${asset(src)}"></script>`).join('\n');
  const attributes = Object.entries(definition.body).map(([name, value]) => `${name}="${escapeAttribute(value)}"`).join(' ');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeAttribute(definition.title)}</title>
${styles}
${scripts}
</head><body ${attributes} data-editor-document="${key}">
<script type="module" src="${base}src/modules/editor-host/bootstrap.ts"></script>
</body></html>`;
}

// HTML is build output only. Old URLs remain stable for Electron and embedded
// project/storage bridges, while every editor template lives in a Vue SFC.
export function editorDocumentsPlugin(): Plugin {
  let rootDirectory = process.cwd();
  let production = false;
  let appBase = '/';
  const preloadsId = '\0coo-editor-preloads';
  const preloadEntries = [
    'src/modules/composition/editor/main.ts',
    'src/modules/pointsbuilder/editor/main.ts'
  ];
  return {
    name: 'coo-editor-documents',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (source === 'virtual:coo-editor-preloads') return preloadsId;
      const owner = importer?.replaceAll('\\', '/') || '';
      if ((source === 'three' || source.startsWith('three/'))
        && (/\/src\/modules\/(?:composition\/editor|pointsbuilder\/editor|generator\/editor|shaderbuilder\/editor|preview\/editor|preview\/particles|preview\/distance-tool|code-tip)\//.test(owner)
          || owner.includes('/three@0.182.0/') || owner.includes('/three-editor/'))) {
        return this.resolve(source.replace(/^three/, 'three-editor'), importer, { skipSelf: true });
      }
    },
    configResolved(config) {
      rootDirectory = config.root;
      production = config.command === 'build';
      appBase = config.base;
    },
    load(id) {
      if (id !== preloadsId) return;
      if (!production) return `export default ${JSON.stringify(preloadEntries.map(entry => `${appBase}${entry}`))}`;
      const references = preloadEntries.map(entry => this.emitFile({ type: 'chunk', id: path.join(rootDirectory, entry) }));
      return `export default [${references.map(reference => `import.meta.ROLLUP_FILE_URL_${reference}`).join(',')}]`;
    },
    async config(config) {
      const root = path.resolve(config.root || process.cwd());
      const base = config.base || '/';
      const input: Record<string, string> = { app: path.join(root, 'index.html') };
      for (const [key, definition] of Object.entries(editorDocuments)) {
        const filename = path.join(root, definition.path);
        await mkdir(path.dirname(filename), { recursive: true });
        await writeFile(filename, renderEditorShell(key, base), 'utf8');
        input[key] = filename;
      }
      const index = path.join(root, 'editors/index.html');
      await writeFile(index, `<!doctype html><html><head><meta charset="utf-8"><title>CooParticlesAPI Tools</title></head><body><script type="module" src="${base}src/modules/editor-host/redirect.ts"></script></body></html>`, 'utf8');
      input.editorIndex = index;
      return {
        build: { target: 'esnext', rollupOptions: { input } },
        worker: {
          format: 'es',
          plugins: () => [{
            name: 'coo-editor-worker-three',
            enforce: 'pre',
            async resolveId(source, importer) {
              if (source === 'three' || source.startsWith('three/')) {
                return this.resolve(source.replace(/^three/, 'three-editor'), importer, { skipSelf: true });
              }
            }
          }]
        }
      };
    }
  };
}
