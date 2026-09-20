import type { ConsoleLevel, PreviewMessage } from "./core-types.ts";

interface RunCompletion { resolve(): void; reject(error: unknown): void }
interface SandboxGlobals {
  toolkit?: { version: string; sum(a: unknown, b: unknown): number; nowISO(): string };
  magicBolt?: (target: unknown, options?: { retries?: number; timeoutMs?: number }) => Promise<number>;
  [key: `__ct_run_${string}`]: RunCompletion | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function errorMessage(value: unknown): string {
  return isRecord(value) && value.message ? String(value.message) : String(value);
}
function errorStack(value: unknown): string {
  return isRecord(value) && value.stack ? String(value.stack) : "";
}
function toText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "null";
  if (typeof value === "undefined") return "undefined";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (value instanceof Error) return value.stack || value.message || String(value);
  try { return JSON.stringify(value) ?? String(value); }
  catch { return Object.prototype.toString.call(value); }
}

function installSandbox(channel: string): void {
  const globals: SandboxGlobals = globalThis;
  type Outgoing = PreviewMessage extends infer M ? M extends PreviewMessage ? Omit<M, "channel"> : never : never;
  function send(message: Outgoing): void {
    parent.postMessage({ channel, ...message }, "*");
  }

  globals.toolkit = {
    version: "1.0.0-demo",
    sum: (a, b) => Number(a || 0) + Number(b || 0),
    nowISO: () => new Date().toISOString(),
  };
  globals.magicBolt = async (target, options) => {
    const text = String(target || "");
    const retries = options && typeof options.retries === "number" ? options.retries : 0;
    const timeoutMs = options && typeof options.timeoutMs === "number" ? options.timeoutMs : 60;
    if (timeoutMs > 0) await new Promise<void>(resolve => setTimeout(resolve, Math.min(timeoutMs, 300)));
    return text.length + retries;
  };

  for (const level of ["log", "info", "warn", "error"] satisfies ConsoleLevel[]) {
    const original = console[level] ? console[level].bind(console) : console.log.bind(console);
    console[level] = (...args: unknown[]): void => {
      send({ type: "console", payload: { level, args: args.map(toText) } });
      original(...args);
    };
  }
  window.addEventListener("error", (event: ErrorEvent) => {
    send({ type: "runtime-error", payload: {
      message: String(event.message || "Unknown runtime error"),
      stack: errorStack(event.error),
      source: event.filename || "", lineno: event.lineno || 0, colno: event.colno || 0,
    } });
  });
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const reason: unknown = event.reason;
    send({ type: "runtime-error", payload: {
      message: errorMessage(reason), stack: errorStack(reason),
      source: "unhandledrejection", lineno: 0, colno: 0,
    } });
  });

  function runCode(code: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const runId = `__ct_run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}` as const;
      function cleanup(): void {
        window.removeEventListener("error", onInlineScriptError, true);
        delete globals[runId];
      }
      function onInlineScriptError(event: ErrorEvent): void {
        if (!globals[runId]) return;
        const error: unknown = event.error || new Error(event.message || "Script parse error");
        cleanup();
        reject(error);
      }
      globals[runId] = {
        resolve() { cleanup(); resolve(); },
        reject(error) { cleanup(); reject(error || new Error("Run failed")); },
      };
      window.addEventListener("error", onInlineScriptError, true);
      const script = document.createElement("script");
      script.type = "text/javascript";
      // This wrapper is generated execution output around arbitrary user code.
      script.text = [
        "(async function () {",
        "  try {",
        code,
        `    window['${runId}'].resolve();`,
        "  } catch (error) {",
        `    window['${runId}'].reject(error);`,
        "  }",
        "})();",
        "//# sourceURL=code_tip_preview_exec.js",
      ].join("\n");
      document.body.appendChild(script);
      script.remove();
    });
  }
  window.addEventListener("message", async (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (!isRecord(data) || event.source !== parent || data.channel !== channel || data.type !== "code-tip:run") return;
    send({ type: "console-clear", payload: {} });
    send({ type: "run-start", payload: {} });
    try {
      await runCode(String(data.code || ""));
      send({ type: "run-success", payload: {} });
    } catch (error) {
      send({ type: "runtime-error", payload: {
        message: errorMessage(error), stack: errorStack(error), source: "runtime", lineno: 0, colno: 0,
      } });
      send({ type: "run-fail", payload: {} });
    }
  });
  send({ type: "sandbox-ready", payload: {} });
}

const channel = document.currentScript?.getAttribute("data-channel");
if (!channel) throw new Error("CodeTip: sandbox channel is missing.");
installSandbox(channel);
