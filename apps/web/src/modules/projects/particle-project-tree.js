import { getProjectDefinition, PARTICLE_PROJECT_EXTENSIONS } from './project-types.js';

const sourcePath = ['src', 'main', 'kotlin'];
const fileIcons = { generator: 'circle-dot', composition: 'panels-top-left', pointsbuilder: 'waypoints' };

function projectFileDisplay(name) {
  const extension = name.match(/\.(?:cp|cpe|cpc|cpb)$/i)?.[0] || '';
  const type = Object.keys(PARTICLE_PROJECT_EXTENSIONS).find((key) =>
    PARTICLE_PROJECT_EXTENSIONS[key] === extension.toLowerCase()) || 'generic';
  return {
    label: extension ? name.slice(0, -extension.length) : name,
    projectType: type,
    projectLabel: type === 'generator' ? 'Emitter' : getProjectDefinition(type)?.shortLabel || '粒子项目',
    icon: fileIcons[type] || 'file-code'
  };
}

export function particleProjectPathKey(filePath) {
  const value = filePath || '';
  return /^(?:[a-z]:[/\\]|\\\\)/i.test(value) ? value.replaceAll('\\', '/').toLowerCase() : value;
}

function branch(modulePath, kind, name, path, children, properties = {}) {
  return {
    key: JSON.stringify([modulePath, kind, path]),
    label: name,
    kind,
    children,
    defaultExpanded: false,
    ...properties
  };
}

function readPackage(modulePath, pkg, defaultExpanded) {
  const { packageName } = pkg;
  const folders = pkg.folders.map((folder) => readPackage(modulePath, folder, false));
  const files = pkg.files.map(({ name, filePath }) => {
    const { label, ...display } = projectFileDisplay(name);
    return branch(modulePath, 'file', label, filePath, [], { filePath, ...display });
  });
  return branch(modulePath, 'package', pkg.name, packageName, [...folders, ...files], {
    createTarget: { modulePath, packageName },
    packageName,
    defaultExpanded
  });
}

export function buildParticleProjectTree(modules) {
  return modules.map(({ path: modulePath, sourcePath: moduleRoot = modulePath, tree, error }) => {
    const label = moduleRoot === '' ? '主模块' : modulePath === 'src' ? 'src（模块）' : modulePath;
    if (!tree) return branch(modulePath, 'module', label, modulePath, [], { error });

    const packageSegments = tree.packageName.split('.');
    let node = readPackage(modulePath, tree, true);
    for (let index = packageSegments.length - 2; index >= 0; index--) {
      const packageName = packageSegments.slice(0, index + 1).join('.');
      node = branch(modulePath, 'package', packageSegments[index], packageName, [node], {
        packageName,
        defaultExpanded: true
      });
    }
    for (let index = sourcePath.length - 1; index >= 0; index--) {
      const kind = index === sourcePath.length - 1 ? 'source' : 'folder';
      node = branch(modulePath, kind, sourcePath[index], sourcePath.slice(0, index + 1).join('/'), [node], {
        defaultExpanded: true
      });
    }
    return branch(modulePath, 'module', label, modulePath, [node], { defaultExpanded: true });
  });
}

export function findParticleProjectTreePath(nodes, predicate) {
  for (const node of nodes) {
    if (predicate(node)) return [node];
    const childPath = findParticleProjectTreePath(node.children, predicate);
    if (childPath.length) return [node, ...childPath];
  }
  return [];
}

export function flattenParticleProjectTree(roots, expansion) {
  const rows = [];
  function addLevel(nodes, depth, parentKey) {
    nodes.forEach((node, index) => {
      const expandable = node.children.length > 0;
      const expanded = expandable && (expansion.get(node.key) ?? node.defaultExpanded);
      rows.push({ ...node, depth, parentKey, expandable, expanded, position: index + 1, setSize: nodes.length });
      if (expanded) addLevel(node.children, depth + 1, node.key);
    });
  }
  addLevel(roots, 0, '');
  return rows;
}
