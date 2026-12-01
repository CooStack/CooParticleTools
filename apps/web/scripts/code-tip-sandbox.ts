import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { normalizePath, transformWithEsbuild, type Plugin } from "vite";

const moduleId = "virtual:code-tip-sandbox-source";
const resolvedId = `\0${moduleId}`;
const runtimeFile = fileURLToPath(new URL("../src/modules/code-tip/sandbox-runtime.ts", import.meta.url));
const runtimePath = normalizePath(runtimeFile);

/** Compile the iframe runtime as classic JS, never execute it in the parent realm. */
export async function compileSandboxSource(): Promise<string> {
  const source = await readFile(runtimeFile, "utf8");
  const result = await transformWithEsbuild(source, runtimeFile, {
    loader: "ts", format: "iife", target: "es2020", sourcemap: false,
  });
  return result.code;
}

export function codeTipSandboxPlugin(): Plugin {
  return {
    name: "code-tip-sandbox-source",
    enforce: "pre",
    resolveId(id) { return id === moduleId ? resolvedId : undefined; },
    async load(id) {
      if (id !== resolvedId) return;
      this.addWatchFile(runtimeFile);
      const code = await compileSandboxSource();
      return `export default ${JSON.stringify(code)};`;
    },
    handleHotUpdate(context) {
      if (normalizePath(context.file) !== runtimePath) return;
      const module = context.server.moduleGraph.getModuleById(resolvedId);
      if (module) {
        context.server.moduleGraph.invalidateModule(module);
        return [module];
      }
    },
  };
}
