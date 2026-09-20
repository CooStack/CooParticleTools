/// <reference path="./sandbox-source.d.ts" />
import { createId, resolveElement } from "./utils.ts";
import { isRecord, type Disposable, type PreviewMessage } from "./core-types.ts";
import sandboxSource from "virtual:code-tip-sandbox-source";

function buildSandboxSource(channel: string): string {
  const safeChannel = channel.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const script = sandboxSource.replace(/<\/script/gi, "<\\/script");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: #ffffff;
      color: #0f172a;
    }
  </style>
</head>
<body>
  <script data-channel="${safeChannel}">
    ${script}
  <\/script>
</body>
</html>`;
}

export interface PreviewOptions {
  mount: HTMLElement | string;
  onMessage?: (message: PreviewMessage) => void;
}
export interface PreviewSandbox extends Disposable {
  channel: string;
  iframe: HTMLIFrameElement;
  run(code: string): Promise<void>;
}

function isPreviewMessage(data: unknown): data is PreviewMessage {
  if (!isRecord(data) || typeof data.channel !== "string" || !isRecord(data.payload)) return false;
  const payload = data.payload;
  switch (data.type) {
    case "sandbox-ready": case "console-clear": case "run-start": case "run-success": case "run-fail":
      return true;
    case "console":
      return ["log", "info", "warn", "error"].includes(String(payload.level)) &&
        Array.isArray(payload.args) && payload.args.every((item: unknown) => typeof item === "string");
    case "runtime-error":
      return typeof payload.message === "string" && typeof payload.stack === "string" &&
        typeof payload.source === "string" && typeof payload.lineno === "number" && typeof payload.colno === "number";
    default: return false;
  }
}

export function createPreviewSandbox(options: PreviewOptions): PreviewSandbox {
  const mount = resolveElement(options.mount, "previewMount");
  const channel = createId("ct-preview");

  mount.replaceChildren();

  const iframe = document.createElement("iframe");
  iframe.className = "ct-preview-frame";
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.srcdoc = buildSandboxSource(channel);

  let ready = false;
  let disposed = false;
  let resolveReady: () => void = () => {};
  const readyPromise = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  const onMessage = (event: MessageEvent<unknown>): void => {
    const data = event.data;
    if (disposed || !isPreviewMessage(data) || data.channel !== channel || event.source !== iframe.contentWindow) {
      return;
    }

    if (data.type === "sandbox-ready") {
      ready = true;
      resolveReady();
    }

    if (typeof options.onMessage === "function") {
      options.onMessage(data);
    }
  };

  window.addEventListener("message", onMessage);
  mount.appendChild(iframe);

  async function run(code: string): Promise<void> {
    if (disposed) throw new Error("CodeTip: preview has been disposed.");
    if (!ready) {
      await readyPromise;
    }
    if (disposed) throw new Error("CodeTip: preview has been disposed.");
    const target = iframe.contentWindow;
    if (!target) throw new Error("CodeTip: preview window is unavailable.");

    target.postMessage(
      {
        channel,
        type: "code-tip:run",
        code: String(code || "")
      },
      "*"
    );
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    resolveReady();
    window.removeEventListener("message", onMessage);
    iframe.remove();
  }

  return {
    channel,
    iframe,
    run,
    dispose
  };
}
