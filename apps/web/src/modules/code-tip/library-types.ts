export interface TypeLibrary {
  id: string;
  name: string;
  content: string;
  enabled: boolean;
}

export interface TypeLibraryPanelApi {
  getLibraries(): TypeLibrary[];
  setLibraries(libraries: unknown): void;
  refresh(): void;
  dispose(): void;
}
