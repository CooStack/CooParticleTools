export type MappingKind = 'alias' | 'template';

export interface TypeMapping {
  id: string;
  type: MappingKind;
  ts: string;
  kotlin: string;
  description: string;
  enabled: boolean;
}

export interface MappingChange {
  mappings: TypeMapping[];
  dts: string;
}

export interface TypeMappingPanelApi {
  getMappings(): TypeMapping[];
  setMappings(mappings: unknown): void;
  refresh(): void;
  dispose(): void;
}
