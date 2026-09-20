import { createId } from "./utils.ts";
import { normalizeLanguage } from "./languageJsTs.ts";
import type { Disposable, ModelContentChangedEvent, MonacoApi, MonacoEditor, TextModel } from "./core-types.ts";

export interface EditorCoreOptions {
  monaco: MonacoApi;
  mount: HTMLElement;
  language?: string;
  initialCode?: string;
  fontFamily?: string;
  onChange?: (value: string, event: ModelContentChangedEvent) => void;
  onBlur?: (value: string) => void;
  onFocus?: () => void;
  onRunShortcut?: (value: string) => void;
}
export interface EditorCore extends Disposable { editor: MonacoEditor; model: TextModel }

export function createEditorCore(options: EditorCoreOptions): EditorCore {
  const monaco = options.monaco;
  const mount = options.mount;
  const language = normalizeLanguage(options.language);
  const initialCode = typeof options.initialCode === "string" ? options.initialCode : "";
  const fontFamily =
    options.fontFamily ||
    "'Cascadia Mono', 'JetBrains Mono', 'Sarasa Mono SC', 'Noto Sans Mono CJK SC', Consolas, 'Courier New', monospace";

  const modelUri = monaco.Uri.parse(`inmemory://code-tip/${createId("model")}.${language === "typescript" ? "ts" : "js"}`);
  const model = monaco.editor.createModel(initialCode, language, modelUri);

  let editor: MonacoEditor;
  try {
    editor = monaco.editor.create(mount, {
    model,
    theme: "vs",
    automaticLayout: true,
    fontFamily,
    fontSize: 14,
    lineHeight: 21,
    letterSpacing: 0,
    fontLigatures: false,
    disableMonospaceOptimizations: true,
    minimap: {
      enabled: true
    },
    smoothScrolling: true,
    scrollBeyondLastLine: false,
    tabSize: 2,
    insertSpaces: true,
    detectIndentation: false,
    formatOnType: true,
    formatOnPaste: true,
    suggestOnTriggerCharacters: true,
    quickSuggestions: {
      comments: true,
      strings: true,
      other: true
    },
    parameterHints: {
      enabled: true
    },
    lightbulb: {
      enabled: "on"
    },
    bracketPairColorization: {
      enabled: true
    },
    guides: {
      bracketPairs: true,
      indentation: true
    }
    });
  } catch (error) {
    model.dispose();
    throw error;
  }

  const disposables: Disposable[] = [];
  let disposed = false;
  let editorDisposed = false;
  disposables.push(editor.onDidDispose(() => {
    editorDisposed = true;
    releaseEditorResources();
  }));

  function releaseEditorResources(): void {
    for (const item of disposables.splice(0)) item.dispose();
  }

  const remeasureFontAndLayout = () => {
    // Font promises and animation frames can complete after editor disposal.
    if (disposed || editorDisposed || model.isDisposed()) {
      return;
    }

    try {
      monaco.editor.remeasureFonts();
    } catch (error) {
      // Ignore. Monaco may throw during early startup in some environments.
    }

    editor.layout();
    editor.render(true);
  };

  if (typeof requestAnimationFrame === "function") {
    const frame = requestAnimationFrame(() => {
      remeasureFontAndLayout();
    });
    disposables.push({ dispose: () => cancelAnimationFrame(frame) });
  } else {
    const timer = setTimeout(() => {
      remeasureFontAndLayout();
    }, 0);
    disposables.push({ dispose: () => clearTimeout(timer) });
  }

  if (document.fonts && typeof document.fonts.ready?.then === "function") {
    document.fonts.ready.then(() => {
      remeasureFontAndLayout();
    }).catch(() => {});
  }

  if (document.fonts && typeof document.fonts.addEventListener === "function") {
    const onFontsLoaded = () => {
      remeasureFontAndLayout();
    };

    document.fonts.addEventListener("loadingdone", onFontsLoaded);
    disposables.push({
      dispose() {
        document.fonts.removeEventListener("loadingdone", onFontsLoaded);
      }
    });
  }

  if (typeof options.onChange === "function") {
    disposables.push(
      editor.onDidChangeModelContent((event) => {
        options.onChange?.(editor.getValue(), event);
      })
    );
  }

  if (typeof options.onBlur === "function") {
    disposables.push(
      editor.onDidBlurEditorWidget(() => {
        options.onBlur?.(editor.getValue());
      })
    );
  }

  if (typeof options.onFocus === "function") {
    disposables.push(
      editor.onDidFocusEditorWidget(() => {
        options.onFocus?.();
      })
    );
  }

  if (typeof options.onRunShortcut === "function") {
    disposables.push(editor.addAction({
      id: "code-tip-run-preview",
      label: "CodeTip：运行预览",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run() {
        options.onRunShortcut?.(editor.getValue());
      }
    }));
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    releaseEditorResources();
    if (!editorDisposed) editor.dispose();
    if (!model.isDisposed()) model.dispose();
  }

  return {
    editor,
    model,
    dispose
  };
}
