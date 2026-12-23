// Historical Playwright cases for the retired editor. No browser is launched on import.
const assert = require('node:assert/strict');

// editor-migration.browser.cjs: route, editor controls and JSON round-trip hooks.
const migrationRoute = {
  name: 'shader', url: 'editors/shader_builder.html', canvas: '#threeHost canvas',
  controls: ['#btnExportProject', '#btnPagePost'], json: ['#btnExportProject', '#fileProject'],
};

async function exerciseControls(page) {
  await page.locator('#btnPagePost').click();
  assert.equal(await page.locator('#graphCanvasWrap').isVisible(), true);
  await page.locator('#btnPageModel').click();
}

function stablePayload(payload) {
  const clone = JSON.parse(JSON.stringify(payload));
  delete clone.exportedAt;
  delete clone.savedAt;
  // syncNodeParamsFromShaderSource recreates implicit input samplers on import.
  // Graph node/link identities and all sampler values remain part of the check.
  for (const node of clone.post?.nodes || []) {
    for (const param of node.params || []) {
      if (param.type === 'texture' && param.sourceType === 'connection' && param.name === 'uParam') {
        delete param.id;
      }
    }
  }
  return clone;
}

async function importProject(page, firstPath) {
  const input = migrationRoute.json[1];
  // Record short-lived import notifications before setInputFiles returns.
  await page.evaluate(() => {
    window.__migrationImportMessages = [];
    window.__migrationImportObserver?.disconnect();
    window.__migrationImportObserver = new MutationObserver(() => {
      for (const element of document.querySelectorAll('.toast')) {
        const text = element.textContent;
        if (text && !window.__migrationImportMessages.includes(text)) window.__migrationImportMessages.push(text);
      }
    });
    window.__migrationImportObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.locator(input).setInputFiles(firstPath);
  await page.waitForFunction(selector => document.querySelector(selector).value === '', input, { timeout: 20000 });
  await page.waitForFunction(() => window.__migrationImportMessages
    .some(text => text.includes('项目已导入')), undefined, { timeout: 20000 });
}

// application-islands-subviews.browser.cjs: the post-processing graph fills a single column.
async function checkPostLayout(frame, shot) {
  await frame.locator('#btnPagePost').click();
  assert.equal(await frame.locator('body').getAttribute('data-workspace-page'), 'post');
  assert.ok(await frame.locator('.layout').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length === 1));
  await shot('shader-post');
  await frame.locator('#btnPageModel').click();
}

module.exports = {
  migrationRoute, exerciseControls, stablePayload, importProject, checkPostLayout,
  // Shared page matrices; the scrolled-border check now runs on PointsBuilder.
  islandsRoute: 'shader-builder',
  fluentTheme: { route: 'shader-builder', ready: '.topbar', framed: true },
  contrastFile: 'shader_builder',
  workspaceLayout: ['shader', '/legacy/shader_builder.html'],
  workspaceInteractions: '/shader-builder',
};
