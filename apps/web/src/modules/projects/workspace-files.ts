export interface WorkspaceFile {
  name: string;
  filePath: string;
}

interface WorkspacePackage {
  packageName: string;
  files: WorkspaceFile[];
  folders: WorkspacePackage[];
}

export interface WorkspaceModule {
  path: string;
  tree?: WorkspacePackage;
  additionalTrees?: WorkspacePackage[];
}

interface PackageTarget {
  modulePath: string;
  packageName: string;
}

export function particleProjectPathKey(filePath: string) {
  const value = filePath || '';
  return /^(?:[a-z]:[/\\]|\\\\)/i.test(value) ? value.replaceAll('\\', '/').toLowerCase() : value;
}

export function modulePackageTrees({ tree, additionalTrees = [] }: WorkspaceModule) {
  return tree ? [tree, ...additionalTrees] : [];
}

// 按工作区顺序遍历真实包（含同级绑定），不依赖项目树的折叠、排序或虚拟父节点。
export function workspacePackages(modules: WorkspaceModule[], target?: PackageTarget) {
  const packages: (PackageTarget & { files: WorkspaceFile[] })[] = [];
  function visit({ packageName, files, folders }: WorkspacePackage, modulePath: string) {
    const inside = !target || packageName === target.packageName || packageName.startsWith(`${target.packageName}.`);
    if (inside) packages.push({ modulePath, packageName, files });
    else if (!target.packageName.startsWith(`${packageName}.`)) return;
    for (const child of folders) visit(child, modulePath);
  }
  for (const module of modules) {
    if (target && module.path !== target.modulePath) continue;
    for (const tree of modulePackageTrees(module)) visit(tree, module.path);
  }
  return packages;
}

export function workspaceProjectFiles(modules: WorkspaceModule[], target?: PackageTarget) {
  return workspacePackages(modules, target).flatMap(pkg => pkg.files);
}
