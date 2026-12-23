type ProjectData = Record<string, unknown>;

function isRecord(value: unknown): value is ProjectData {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function safeProjectName(rawName: unknown, fallback: unknown) {
  return String(rawName || '').trim() || String(fallback || '').trim();
}

// 识别已有工程只需要文件契约，不应初始化各个编辑器的默认工程。
function defineFormat<T extends string>(format: {
  type: T;
  extension: string;
  defaultName: string;
  initial: string;
  label: string;
  shortLabel: string;
  description: string;
  aliases?: string[];
  nameField?: string;
  workspaceLabel?: string;
  detect: (payload: ProjectData, fileName: string) => boolean;
}) {
  const { type, nameField = 'projectName', ...metadata } = format;
  return Object.freeze({
    ...metadata, type, id: type, route: type, icon: `coo-${type}`,
    aliases: Object.freeze(format.aliases ?? []),
    workspaceLabel: format.workspaceLabel ?? format.shortLabel,
    nameOf(payload: ProjectData, fallback = format.defaultName) {
      return safeProjectName(payload?.[nameField], fallback);
    }
  });
}

export const PROJECT_FORMATS = Object.freeze([
  defineFormat({
    type: 'animation', extension: '.cpa', defaultName: 'NewAnimation', initial: 'A',
    label: 'Animation', shortLabel: 'Animation', description: '编排粒子和展示素材、运动路径及实例变量。',
    detect: p => Array.isArray(p?.clips) && Array.isArray(p?.assets) && Array.isArray(p?.paths)
  }),
  defineFormat({
    type: 'display', extension: '.cpd', defaultName: 'NewDisplay', initial: 'D',
    label: 'DisplayEntity', shortLabel: 'DisplayEntity', description: '组合方块和物品，编辑展示场景与动作。',
    detect: p => Array.isArray(p?.nodes) && Array.isArray(p?.actions)
  }),
  defineFormat({
    type: 'generator', extension: '.cpe', defaultName: 'EmitterGenerator', initial: 'G',
    aliases: ['emitter', 'emitter-generator'], nameField: 'name', workspaceLabel: 'Emitter',
    label: '粒子发射器', shortLabel: 'Generator', description: '编辑发射器、命令队列和生命周期参数。',
    detect: p => Array.isArray(p?.emitters) && Boolean(p?.kotlin || p?.rootLifecycle || p?.commandQueues)
  }),
  defineFormat({
    type: 'composition', extension: '.cpc', defaultName: 'NewComposition', initial: 'C',
    label: 'Composition', shortLabel: 'Composition', description: '组合粒子卡片并生成 Composition 代码。',
    detect: (p, fileName) => String(fileName || '').toLowerCase().endsWith('.composition.json')
      || (Array.isArray(p?.cards) && Boolean(p?.compositionType || p?.projectName || p?.compositionAxisExpr))
  }),
  defineFormat({
    type: 'pointsbuilder', extension: '.cpb', defaultName: 'PointsBuilderProject', initial: 'P',
    aliases: ['points-builder'], label: 'PointsBuilder', shortLabel: 'PointsBuilder', description: '构建路径、曲线和点阵。',
    detect(p) {
      const state = isRecord(p?.state) && p.state.root ? p.state : p;
      return isRecord(state?.root) && Array.isArray(state.root.children);
    }
  })
]);

export type ProjectType = typeof PROJECT_FORMATS[number]['type'];
export const PARTICLE_PROJECT_EXTENSIONS = Object.freeze(Object.fromEntries(
  PROJECT_FORMATS.map(format => [format.type, format.extension])
));

export function projectTypeFromFileName(fileName: string) {
  const lower = fileName.toLowerCase();
  return PROJECT_FORMATS.find(format => lower.endsWith(format.extension))?.type;
}

export function getProjectFormat(rawType: unknown) {
  const text = String(rawType || '').trim().toLowerCase();
  return PROJECT_FORMATS.find(format => format.type === text || format.aliases.includes(text));
}

export function normalizeProjectType(rawType: unknown) {
  return getProjectFormat(rawType)?.type ?? '';
}

export function getProjectRoute(rawType: unknown) {
  return getProjectFormat(rawType)?.route ?? '';
}

export function projectNameForTypeChange(rawName: unknown, nextType: unknown, edited = false) {
  return edited ? String(rawName ?? '') : getProjectFormat(nextType)?.defaultName || 'NewProject';
}

function unwrapProjectRecord(raw: ProjectData) {
  if (isRecord(raw.payload)) return raw.payload;
  const state = raw.state;
  return isRecord(state) && (state.root || state.cards || state.emitters || state.model) ? state : raw;
}

function isArchivedShaderProject(project: ProjectData) {
  return /^(?:shader|shader-?builder)$/i.test(String(project.tool || project.projectType || '').trim())
    || project.schema === 'shader_builder_project_v1'
    || (isRecord(project.model) && project.model.shader && isRecord(project.post) && Array.isArray(project.post.nodes));
}

function declaredProjectType(record: ProjectData) {
  const declaration = String(record.tool || record.projectType || '').trim();
  const type = normalizeProjectType(declaration);
  if (declaration && !type) throw new Error(`不支持的项目类型：${declaration}。`);
  return type;
}

export function classifyProjectData(raw: unknown, fileName = '') {
  if (!isRecord(raw)) throw new Error('项目文件必须是 JSON 对象。');
  const payload = unwrapProjectRecord(raw);
  // 旧着色器数据可能同时具有其他工具的结构特征，优先报告归档原因。
  if (isArchivedShaderProject(raw) || isArchivedShaderProject(payload)) {
    throw new Error('Shader Builder 已归档，当前版本不再支持打开该项目。');
  }

  const recordType = declaredProjectType(raw);
  const payloadType = payload === raw ? recordType : declaredProjectType(payload);
  const candidates = PROJECT_FORMATS.filter(format => format.detect(payload, fileName)).map(format => format.type);
  if (candidates.length > 1) throw new Error(`项目类型冲突：同时匹配 ${candidates.join('、')}。`);
  const [structuralType] = candidates;
  const declaredType = recordType || payloadType;
  const type = declaredType || structuralType;
  if (!type) throw new Error('无法识别项目类型。请从项目页创建项目，或检查 JSON 的 tool 字段。');
  if (recordType && payloadType && recordType !== payloadType) {
    throw new Error(`项目类型冲突：索引为 ${recordType}，内容为 ${payloadType}。`);
  }
  if (declaredType && structuralType && declaredType !== structuralType) {
    throw new Error(`项目类型冲突：声明为 ${declaredType}，内容结构为 ${structuralType}。`);
  }
  return { type, payload };
}

export function parseProjectText(text: string, fileName = '') {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(text || ''));
  } catch {
    throw new Error('项目文件不是有效的 JSON。');
  }
  const project = classifyProjectData(parsed, fileName);
  const expectedType = projectTypeFromFileName(fileName);
  if (expectedType && expectedType !== project.type) {
    throw new Error(`项目文件后缀与内容类型不匹配：需要 ${expectedType}。`);
  }
  return project;
}
