/** Structural subset of Monaco 0.55.1 consumed by CodeTip's CDN integration. */
export interface Disposable { dispose(): void }
export type CodeLanguage = "javascript" | "typescript";
export type ProblemSeverity = "error" | "warning" | "info" | "hint";
export interface Problem {
  source: string;
  severity: ProblemSeverity;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  code: string | number;
  explain?: string;
}
export interface Position { lineNumber: number; column: number }
export interface Range {
  startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number;
}
export interface MonacoUri { toString(skipEncoding?: boolean): string }
export interface TextModel extends Disposable {
  readonly uri: MonacoUri;
  isDisposed(): boolean;
  getValue(): string;
  getWordUntilPosition(position: Position): { word: string; startColumn: number; endColumn: number };
}
export interface ModelContentChangedEvent {
  changes: readonly { range: Range; rangeOffset: number; rangeLength: number; text: string }[];
  eol: string;
  versionId: number;
  isUndoing: boolean;
  isRedoing: boolean;
  isFlush: boolean;
  isEolChange: boolean;
}
export interface MonacoEditor extends Disposable {
  getValue(): string;
  setValue(value: string): void;
  layout(dimension?: { width: number; height: number }): void;
  render(forceRedraw?: boolean): void;
  onDidDispose(listener: () => void): Disposable;
  onDidChangeModelContent(listener: (event: ModelContentChangedEvent) => void): Disposable;
  onDidBlurEditorWidget(listener: () => void): Disposable;
  onDidFocusEditorWidget(listener: () => void): Disposable;
  addAction(action: { id: string; label: string; keybindings?: number[]; run(editor: MonacoEditor): void | Promise<void> }): Disposable;
}
export interface EditorConstructionOptions {
  model: TextModel;
  theme: string;
  automaticLayout: boolean;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  fontLigatures: boolean;
  disableMonospaceOptimizations: boolean;
  minimap: { enabled: boolean };
  smoothScrolling: boolean;
  scrollBeyondLastLine: boolean;
  tabSize: number;
  insertSpaces: boolean;
  detectIndentation: boolean;
  formatOnType: boolean;
  formatOnPaste: boolean;
  suggestOnTriggerCharacters: boolean;
  quickSuggestions: { comments: boolean; strings: boolean; other: boolean };
  parameterHints: { enabled: boolean };
  lightbulb: { enabled: "on" | "off" | "onCode" };
  bracketPairColorization: { enabled: boolean };
  guides: { bracketPairs: boolean; indentation: boolean };
}
export interface Marker {
  code?: string | { value: string; target: MonacoUri };
  severity: number;
  message: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}
export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): Disposable;
}
export interface CompletionContext { triggerKind: number; triggerCharacter?: string }
export interface MarkdownString { value: string; isTrusted?: boolean | { enabledCommands: readonly string[] }; supportThemeIcons?: boolean; supportHtml?: boolean }
export interface CompletionCommand { id: string; title: string; arguments?: unknown[] }
export interface CompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: string | MarkdownString;
  insertText: string;
  insertTextRules?: number;
  sortText?: string;
  filterText?: string;
  range: Range | { insert: Range; replace: Range };
  command?: CompletionCommand;
}
export interface CompletionList { suggestions: CompletionItem[] }
export interface MonacoCompletionProvider {
  triggerCharacters?: string[];
  provideCompletionItems(
    model: TextModel, position: Position, context: CompletionContext, token: CancellationToken,
  ): CompletionList | Promise<CompletionList>;
}
export interface CustomCompletionItem {
  label: string;
  kind?: number | string;
  detail?: string;
  documentation?: string | MarkdownString;
  insertText?: string;
  sortText?: string;
  filterText?: string;
  range?: CompletionItem["range"];
  snippet?: boolean;
  command?: CompletionCommand;
}
export interface CustomCompletionContext {
  monaco: MonacoApi;
  model: TextModel;
  position: Position;
  context: CompletionContext;
  token: CancellationToken;
  language: CodeLanguage;
}
export type CustomCompletionResult = CustomCompletionItem[] | { suggestions: CustomCompletionItem[] } | null | undefined;
export interface CustomCompletionProvider {
  provideCompletionItems(context: CustomCompletionContext): CustomCompletionResult | PromiseLike<CustomCompletionResult>;
}
export interface ExtraLib {
  id?: string;
  name?: string;
  content: string;
  enabled?: boolean;
  filePath?: string;
}
export interface NormalizedExtraLib extends ExtraLib {
  id: string; name: string; enabled: boolean; filePath: string;
}
export type LibraryEntry = ExtraLib;
export type SandboxMessage = PreviewMessage;
export interface CompilerDiagnostic {
  code: number | string;
  category: string;
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}
export interface CompilerOutput {
  code: string;
  errors: CompilerDiagnostic[];
  warnings: CompilerDiagnostic[];
  sourcemap: string;
}
export interface LanguageDefaults {
  setEagerModelSync(value: boolean): void;
  setDiagnosticsOptions(options: { noSemanticValidation: boolean; noSyntaxValidation: boolean; noSuggestionDiagnostics: boolean }): void;
  setCompilerOptions(options: {
    target: number; module: number; moduleResolution: number;
    allowNonTsExtensions: boolean; allowSyntheticDefaultImports: boolean; esModuleInterop: boolean;
    strict: boolean; noEmit: boolean; lib: string[]; allowJs?: boolean; checkJs?: boolean;
  }): void;
  addExtraLib(content: string, filePath?: string): Disposable;
}
export interface MonacoApi {
  Uri: { parse(value: string): MonacoUri };
  KeyMod: { CtrlCmd: number };
  KeyCode: { Enter: number };
  MarkerSeverity: { Error: number; Warning: number; Info: number; Hint: number };
  editor: {
    createModel(value: string, language: string, uri: MonacoUri): TextModel;
    create(mount: HTMLElement, options: EditorConstructionOptions): MonacoEditor;
    remeasureFonts(): void;
    getModelMarkers(filter: { resource: MonacoUri }): Marker[];
    onDidChangeMarkers(listener: (resources: readonly MonacoUri[]) => void): Disposable;
  };
  languages: {
    CompletionItemKind: Record<"Text" | "Method" | "Function" | "Constructor" | "Field" | "Variable" |
      "Class" | "Interface" | "Module" | "Property" | "Unit" | "Value" | "Enum" | "Keyword" |
      "Snippet" | "Color" | "File" | "Reference" | "Folder" | "EnumMember" | "Constant" |
      "Struct" | "Event" | "Operator" | "TypeParameter", number>;
    CompletionItemInsertTextRule: { InsertAsSnippet: number };
    registerCompletionItemProvider(language: string, provider: MonacoCompletionProvider): Disposable;
    typescript: {
      typescriptDefaults: LanguageDefaults;
      javascriptDefaults: LanguageDefaults;
      ScriptTarget: { ES2020: number };
      ModuleKind: { ESNext: number };
      ModuleResolutionKind: { NodeJs: number };
    };
  };
}
export type ConsoleLevel = "log" | "info" | "warn" | "error";
export interface RuntimeErrorPayload { message: string; stack: string; source: string; lineno: number; colno: number }
export type PreviewMessage =
  | { channel: string; type: "console"; payload: { level: ConsoleLevel; args: string[] } }
  | { channel: string; type: "runtime-error"; payload: RuntimeErrorPayload }
  | { channel: string; type: "sandbox-ready" | "console-clear" | "run-start" | "run-success" | "run-fail"; payload: Record<string, never> };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
