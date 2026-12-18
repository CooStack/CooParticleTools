import type { DisplayProject } from './scene.ts';

export function createDisplayProject(projectName = 'Display', packageName = '', mapping = 'mojmap'): DisplayProject {
  return { tool: 'display', schemaVersion: 1, projectName, packageName, mapping, nodes: [], actions: [], variables: {} };
}
