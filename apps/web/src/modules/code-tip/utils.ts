import { debounce as sharedDebounce } from "../../utils/function.ts";
import { downloadTextFile as sharedDownloadTextFile, readTextFile as sharedReadTextFile } from "../../utils/file.ts";
import { escapeHtml as sharedEscapeHtml } from "../../utils/string.ts";

const idSeed = {
  value: 0
};

export function createId(prefix = "ct") {
  idSeed.value += 1;
  const time = Date.now().toString(36);
  return `${prefix}-${time}-${idSeed.value.toString(36)}`;
}

export function resolveElement(target: string | HTMLElement, label = "element"): HTMLElement {
  if (target instanceof HTMLElement) {
    return target;
  }

  if (typeof target === "string") {
    const element = document.querySelector(target);
    if (!(element instanceof HTMLElement)) {
      throw new Error(`CodeTip: cannot find ${label} by selector \"${target}\".`);
    }
    return element;
  }

  throw new Error(`CodeTip: invalid ${label}, expected selector string or HTMLElement.`);
}

export const debounce = sharedDebounce;

export function toArray<T>(value: T | T[] | null | undefined): T[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (value == null) {
    return [];
  }
  return [value];
}

export function sanitizeFileName(name: unknown, fallback = "extra-lib.d.ts"): string {
  const raw = String(name || fallback);
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, "_");
  return cleaned.endsWith(".d.ts") ? cleaned : `${cleaned}.d.ts`;
}

export const escapeHtml = sharedEscapeHtml;

export function createDisposableBucket() {
  const entries: { dispose(): void }[] = [];
  return {
    add<T extends { dispose(): void } | null | undefined>(disposable: T): T {
      if (disposable && typeof disposable.dispose === "function") {
        entries.push(disposable);
      }
      return disposable;
    },
    dispose() {
      while (entries.length > 0) {
        const current = entries.pop();
        try {
          current?.dispose();
        } catch (error) {
          console.error("CodeTip: dispose failed", error);
        }
      }
    }
  };
}

export function severityText(level: unknown): string {
  const normalized = String(level || "").toLowerCase();
  if (normalized === "error") {
    return "Error";
  }
  if (normalized === "warning" || normalized === "warn") {
    return "Warning";
  }
  if (normalized === "info") {
    return "Info";
  }
  return "Hint";
}

export function downloadTextFile(fileName: string, content: string, mime = "text/plain") {
  sharedDownloadTextFile(fileName, content, mime);
}

export function readTextFile(file: File) {
  return sharedReadTextFile(file);
}
