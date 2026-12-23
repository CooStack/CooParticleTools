import { createGeneratorProject } from '../generator/defaults.js';
import { createDisplayProject } from '../display/project.ts';
import { PROJECT_FORMATS, normalizeProjectType, safeProjectName } from './project-format.ts';

export {
  PARTICLE_PROJECT_EXTENSIONS, classifyProjectData, getProjectRoute, normalizeProjectType,
  parseProjectText, projectNameForTypeChange, projectTypeFromFileName
} from './project-format.ts';

function unwrapCompositionState(payload) {
  return payload?.state || payload;
}

function withoutCompositionPreferences(payload) {
  const state = unwrapCompositionState(payload);
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const { settings, hotkeys, ...project } = state;
  return project;
}

function compositionPreferencesFromDraft(payload) {
  const state = unwrapCompositionState(payload);
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const preferences = {};
  if (state.settings && typeof state.settings === 'object' && !Array.isArray(state.settings)) {
    const { autoSaveIntervalsMinutes, ...settings } = state.settings;
    if (Object.keys(settings).length) preferences.settings = settings;
  }
  if (state.hotkeys && typeof state.hotkeys === 'object' && !Array.isArray(state.hotkeys)) {
    preferences.hotkeys = state.hotkeys;
  }
  return Object.keys(preferences).length ? preferences : null;
}

function pointsBuilderPreferencesFromDraft(payload) {
  const source = Array.isArray(payload) ? { presets: payload } : payload;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const preferences = {};
  if (Array.isArray(source.presets)) preferences.presets = source.presets;
  if (Array.isArray(source.groups)) preferences.groups = source.groups;
  return Object.keys(preferences).length ? preferences : null;
}

const adapters = {
  animation: {
    create(name, config) {
      return { tool: 'animation', schemaVersion: 1, projectName: name,
        packageName: config.packageName || '', mapping: config.mapping || 'yarn',
        playSide: 'server', assets: [], paths: [], clips: [], variables: [], previewEnd: 100 };
    }
  },
  display: {
    create(name, config) {
      return createDisplayProject(name, config.packageName?.trim(), config.mapping);
    }
  },
  generator: {
    create(name, config) {
      return createGeneratorProject({
        name,
        kotlin: {
          className: name.replace(/[^a-zA-Z0-9_]/g, '') || 'GeneratedEmitter',
          packageName: String(config.packageName || '').trim(),
          baseClass: 'AutoParticleEmitters',
          mapping: config.mapping === 'mojmap' ? 'mojmap' : 'yarn'
        }
      });
    }
  },
  composition: {
    create(name, config) {
      return {
        tool: 'composition',
        schemaVersion: 1,
        projectName: name,
        packageName: String(config.packageName || '').trim() || 'cn.coostack.compositions',
        mapping: config.mapping === 'mojmap' ? 'mojmap' : 'yarn',
        compositionType: 'particle',
        cards: []
      };
    },
    legacy: {
      page: 'composition_builder.html',
      storageKey: 'cb_state_v1',
      preferencesStorageKey: 'cb_preferences_v1',
      preferencesFromDraft: compositionPreferencesFromDraft,
      toDraft: withoutCompositionPreferences,
      fromDraft: withoutCompositionPreferences,
      toFile(payload, projectName) {
        return {
          ...withoutCompositionPreferences(payload),
          tool: 'composition',
          projectName
        };
      }
    }
  },
  pointsbuilder: {
    create(name) {
      return {
        tool: 'pointsbuilder',
        schemaVersion: 1,
        projectName: name,
        root: {
          id: 'root',
          kind: 'ROOT',
          children: []
        }
      };
    },
    legacy: {
      page: 'pointsbuilder.html',
      storageKey: 'pb_state_v1',
      nameStorageKey: 'pb_project_name_v1',
      preferencesStorageKey: 'pb_presets_v1',
      preferencesFromDraft: pointsBuilderPreferencesFromDraft,
      toDraft(payload) {
        const state = payload?.state?.root ? payload.state : payload;
        return { state, ts: Date.now() };
      },
      fromDraft(draft) {
        return draft?.state?.root ? draft.state : draft;
      },
      toFile(payload, projectName) {
        return {
          ...payload,
          tool: 'pointsbuilder',
          schemaVersion: 1,
          projectName
        };
      }
    }
  }
};

export const PROJECT_DEFINITIONS = Object.freeze(PROJECT_FORMATS.map(format => {
  const { create, legacy } = adapters[format.type];
  return Object.freeze({
    ...format,
    create(rawName, config = {}) {
      return create(safeProjectName(rawName, format.defaultName), config);
    },
    legacy: legacy ? Object.freeze(legacy) : null
  });
}));

export const PROJECT_TYPES = PROJECT_DEFINITIONS;

const PROJECT_DEFINITION_MAP = new Map(
  PROJECT_DEFINITIONS.map((definition) => [definition.type, definition])
);
const LEGACY_PROJECT_DEFINITION_MAP = new Map(
  PROJECT_DEFINITIONS
    .filter((definition) => definition.legacy)
    .map((definition) => [definition.legacy.page, definition])
);

export function getProjectDefinition(rawType) {
  return PROJECT_DEFINITION_MAP.get(normalizeProjectType(rawType)) || null;
}

export function getLegacyProjectDefinition(rawPage) {
  return LEGACY_PROJECT_DEFINITION_MAP.get(String(rawPage || '').trim()) || null;
}

export function getProjectType(rawType) {
  return getProjectDefinition(rawType);
}

export function createProjectPayload(rawType, rawName, config = {}) {
  const definition = getProjectDefinition(rawType);
  if (!definition) {
    throw new Error('请选择项目类型。');
  }
  return definition.create(rawName, config);
}
