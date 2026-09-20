import { createId } from "./utils.ts";
import compilerAsset from "typescript/lib/typescript.js?url";
import { isRecord, type Disposable } from "./core-types.ts";

export interface CompilePayload {
  language?: string;
  mode?: string;
  sourceMap?: boolean;
  code?: string;
}

export interface CompilerDiagnostic {
  code: number | string;
  category: string;
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export interface CompileResult {
  code: string;
  errors: CompilerDiagnostic[];
  warnings: CompilerDiagnostic[];
  sourcemap: string;
}

export interface CompilerOptions { workerUrl?: string | URL }
export interface CompilerApi extends Disposable { compile(payload: CompilePayload): Promise<CompileResult> }

function isDiagnostic(value: unknown): value is CompilerDiagnostic {
  return isRecord(value) && (typeof value.code === "number" || typeof value.code === "string") &&
    typeof value.category === "string" && typeof value.message === "string" &&
    typeof value.line === "number" && typeof value.column === "number" &&
    typeof value.endLine === "number" && typeof value.endColumn === "number";
}
function isCompileResult(value: unknown): value is CompileResult {
  return isRecord(value) && typeof value.code === "string" && typeof value.sourcemap === "string" &&
    Array.isArray(value.errors) && value.errors.every(isDiagnostic) &&
    Array.isArray(value.warnings) && value.warnings.every(isDiagnostic);
}

export function createCompiler(options: CompilerOptions = {}): CompilerApi {
  // Keep the default constructor statically analyzable by Vite, including in dev.
  const worker = options.workerUrl
    ? new Worker(options.workerUrl, { type: "classic" })
    : new Worker(new URL("./compilerWorker.ts", import.meta.url), { type: "classic" });
  const pending = new Map<string, {
    resolve: (result: CompileResult) => void;
    reject: (error: Error) => void;
  }>();
  let disposed = false;
  let failed: Error | null = null;

  worker.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (disposed || !isRecord(data) || typeof data.id !== "string") return;
    const request = pending.get(data.id);

    if (!request) {
      return;
    }

    if (data.type === "compile:result") {
      pending.delete(data.id);
      if (isCompileResult(data.result)) request.resolve(data.result);
      else request.reject(new Error("CodeTip: invalid compiler result."));
      return;
    }

    if (data.type === "compile:error") {
      pending.delete(data.id);
      request.reject(new Error(isRecord(data.error) && typeof data.error.message === "string" ? data.error.message : "Compiler worker error"));
    }
  };

  worker.onerror = (event) => {
    const message = event && event.message ? event.message : "Compiler worker crashed";
    const failure = new Error(message);
    failed = failure;
    pending.forEach((request) => request.reject(failure));
    pending.clear();
  };
  worker.onmessageerror = () => {
    const failure = new Error("CodeTip: compiler worker message could not be decoded.");
    failed = failure;
    pending.forEach((request) => request.reject(failure));
    pending.clear();
  };

  function compile(payload: CompilePayload): Promise<CompileResult> {
    if (disposed) {
      return Promise.reject(new Error("CodeTip: compiler has been disposed."));
    }
    if (failed) return Promise.reject(failed);

    const id = createId("compile");

    return new Promise<CompileResult>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        worker.postMessage({
          type: "compile",
          id,
          compilerUrl: new URL(compilerAsset, window.location.href).href,
          payload
        });
      } catch (error) {
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  function dispose() {
    if (disposed) {
      return;
    }

    disposed = true;
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
    pending.forEach((request) => request.reject(new Error("Compiler disposed")));
    pending.clear();
  }

  return {
    compile,
    dispose
  };
}
