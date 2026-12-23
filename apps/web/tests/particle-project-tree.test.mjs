import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildParticleProjectTree, findParticleProjectTreePath, flattenParticleProjectTree, particleProjectPathKey
} from '../src/modules/projects/particle-project-tree.js';

function sampleModule(path = 'common') {
  return {
    path,
    packageName: 'cn.coostack.effects',
    tree: {
      name: 'effects', packageName: 'cn.coostack.effects',
      files: [{ name: 'Wave.cpe', filePath: `${path}/Wave.cpe` }],
      folders: [{
        name: 'trails', packageName: 'cn.coostack.effects.trails',
        files: [{ name: 'Spark.cpb', filePath: `${path}/Spark.cpb` }], folders: []
      }]
    }
  };
}

test('workspace tree preserves real module, source, package, and file levels', () => {
  const roots = buildParticleProjectTree([sampleModule()]);
  const rows = flattenParticleProjectTree(roots, new Map());
  assert.deepEqual(rows.map(({ label }) => label),
    ['common', 'src', 'main', 'kotlin', 'cn', 'coostack', 'effects', 'trails', 'Wave']);
  assert.deepEqual(rows.filter(({ createTarget }) => createTarget).map(({ createTarget }) => createTarget), [
    { modulePath: 'common', packageName: 'cn.coostack.effects' },
    { modulePath: 'common', packageName: 'cn.coostack.effects.trails' }
  ]);
  assert.equal(rows.at(-1).depth, 7);
  assert.equal(rows.at(-1).position, 2);
  assert.equal(rows.at(-1).setSize, 2);
});

test('workspace tree collapse overrides survive rebuilt data and reveal paths include hidden ancestors', () => {
  const modules = [sampleModule('src'), sampleModule('nested/common')];
  const roots = buildParticleProjectTree(modules);
  const expansion = new Map([[roots[0].key, false]]);
  assert.equal(roots[0].label, 'src（模块）');
  const refreshed = flattenParticleProjectTree(buildParticleProjectTree(modules), expansion);
  assert.equal(refreshed[1].label, 'nested/common');
  assert.ok(!refreshed.some(({ filePath }) => filePath === 'src/Wave.cpe'));

  const path = findParticleProjectTreePath(roots, (node) => node.filePath === 'src/Spark.cpb');
  assert.deepEqual(path.map(({ label }) => label),
    ['src（模块）', 'src', 'main', 'kotlin', 'cn', 'coostack', 'effects', 'trails', 'Spark']);
  path.slice(0, -1).forEach(({ key }) => expansion.set(key, true));
  assert.ok(flattenParticleProjectTree(roots, expansion).some(({ filePath }) => filePath === 'src/Spark.cpb'));
});

test('shared package ancestors target themselves for new packages and show sibling bindings once', () => {
  const module = sampleModule();
  module.additionalTrees = [{ name: 'sound', packageName: 'cn.coostack.sound', files: [], folders: [] }];
  const rows = flattenParticleProjectTree(buildParticleProjectTree([module]), new Map());
  assert.deepEqual(rows.filter(row => row.newPackageTarget).map(row => row.newPackageTarget), [
    { modulePath: 'common', packageName: 'cn' }, { modulePath: 'common', packageName: 'cn.coostack' }
  ]);
  const sibling = rows.find(row => row.label === 'sound');
  assert.equal(sibling.parentKey, rows.find(row => row.label === 'effects').parentKey);
  assert.equal(sibling.createTarget.packageName, 'cn.coostack.sound');
});

test('project file labels omit the terminal extension while preserving type, icon and path', () => {
  const module = sampleModule();
  module.tree.files = ['Scene.v2.CPE', 'Scene.cpc', 'Sword.CPD', 'Dots.cpb', 'Wave.cpa', 'Generic.cp'].map(name => ({ name, filePath: `common/${name}` }));
  const rows = flattenParticleProjectTree(buildParticleProjectTree([module]), new Map()).filter(row => row.filePath);
  assert.deepEqual(rows.map(({ label, projectType, icon }) => [label, projectType, icon]), [
    ['Scene.v2', 'generator', 'coo-generator'],
    ['Scene', 'composition', 'coo-composition'],
    ['Sword', 'display', 'coo-display'],
    ['Dots', 'pointsbuilder', 'coo-pointsbuilder'],
    ['Wave', 'animation', 'coo-animation'],
    ['Generic', 'generic', 'file-code']
  ]);
  assert.deepEqual(rows.map(row => row.filePath), module.tree.files.map(file => file.filePath));
});

test('root bindings display the main module, with one src node and legacy actions still using the original binding', () => {
  for (const modulePath of ['', 'src']) {
    const module = { ...sampleModule(modulePath), sourcePath: '' };
    const rows = flattenParticleProjectTree(buildParticleProjectTree([module]), new Map());
    assert.deepEqual(rows.slice(0, 4).map(row => row.label), ['主模块', 'src', 'main', 'kotlin']);
    assert.equal(rows.find(row => row.createTarget).createTarget.modulePath, modulePath);
  }
});

test('Windows path casing does not affect active tree selection but POSIX casing still matters', () => {
  assert.equal(particleProjectPathKey('D:/Work/Wave.cpe'), particleProjectPathKey('d:\\work\\WAVE.CPE'));
  assert.equal(particleProjectPathKey('\\\\Host\\SHARE\\Wave.cpe'), particleProjectPathKey('\\\\host\\share\\wave.cpe'));
  assert.notEqual(particleProjectPathKey('/work/Wave.cpe'), particleProjectPathKey('/work/wave.cpe'));
});
