import type { MonacoApi } from "./core-types.ts";

export const MONACO_VERSION = "0.55.1";
export const MONACO_BASE_URL = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min/vs`;

interface AmdRequire {
  config(options: { paths: { vs: string } }): void;
  (modules: string[], ready: () => void, failed: (error: unknown) => void): void;
}
interface MonacoWindow extends Window {
  require?: unknown;
  monaco?: MonacoApi;
  MonacoEnvironment?: { baseUrl?: string; getWorkerUrl?: (moduleId: string, label: string) => string };
}
const monacoWindow = () => window as MonacoWindow;
function amdRequire(): AmdRequire | undefined {
  const candidate = monacoWindow().require;
  return typeof candidate === "function" && "config" in candidate && typeof candidate.config === "function"
    ? candidate as AmdRequire : undefined;
}
let loaderPromise: Promise<void> | null = null;
let monacoPromise: Promise<MonacoApi> | null = null;

function loadAmdLoaderScript(): Promise<void> {
  if (loaderPromise) {
    return loaderPromise;
  }

  loaderPromise = new Promise<void>((resolve, reject) => {
    if (amdRequire()) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = `${MONACO_BASE_URL}/loader.js`;
    script.async = true;

    script.onload = () => {
      script.onload = script.onerror = null;
      if (amdRequire()) resolve();
      else {
        script.remove();
        reject(new Error("CodeTip: Monaco AMD loader did not install require."));
      }
    };
    script.onerror = () => {
      script.onload = script.onerror = null;
      script.remove();
      reject(new Error("CodeTip: failed to load Monaco AMD loader."));
    };

    document.head.appendChild(script);
  }).catch(error => {
    loaderPromise = null;
    throw error;
  });

  return loaderPromise;
}

function applyWorkerConfig() {
  const workerSource = `self.MonacoEnvironment = { baseUrl: '${MONACO_BASE_URL}' };importScripts('${MONACO_BASE_URL}/base/worker/workerMain.js');`;

  const host = monacoWindow();
  host.MonacoEnvironment = host.MonacoEnvironment || {};
  host.MonacoEnvironment.getWorkerUrl = () => {
    return `data:text/javascript;charset=utf-8,${encodeURIComponent(workerSource)}`;
  };
}

export function loadMonaco(): Promise<MonacoApi> {
  if (monacoPromise) {
    return monacoPromise;
  }

  monacoPromise = loadAmdLoaderScript().then(() => {
    return new Promise<MonacoApi>((resolve, reject) => {
      applyWorkerConfig();

      const require = amdRequire();
      if (!require) throw new Error("CodeTip: Monaco AMD require is unavailable.");
      require.config({
        paths: {
          vs: MONACO_BASE_URL
        }
      });

      require(
        ["vs/editor/editor.main"],
        () => {
          const monaco = monacoWindow().monaco;
          if (monaco?.editor && monaco.languages?.typescript) resolve(monaco);
          else reject(new Error("CodeTip: Monaco editor API is unavailable."));
        },
        (error) => {
          reject(error instanceof Error ? error : new Error(String(error || "Unknown Monaco load error")));
        }
      );
    });
  }).catch(error => {
    monacoPromise = null;
    throw error;
  });

  return monacoPromise;
}
