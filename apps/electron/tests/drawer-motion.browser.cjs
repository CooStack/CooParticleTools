const { _electron } = require(`${process.env.COO_BROWSER_MODULES || `${require('node:os').homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`}/playwright`);
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const base = process.env.COO_TEST_URL || 'http://127.0.0.1:7597';
(async () => {
  const { createProjectPayload } = await import('../../web/src/modules/projects/project-types.js');
  const text = JSON.stringify(createProjectPayload('animation', 'Snowfall', {packageName:'coo.scene', mapping:'mojmap'}));
  const env = {...process.env, COO_WINDOW_TEST_DIR:fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'coo-drawer-')), PATH_TEST_URL:base+'/workbench'};
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({executablePath:require('electron'), args:[path.resolve(__dirname,'fixtures/window-controls-app.cjs')], env});
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    await page.waitForLoadState();
    await app.evaluate(({ipcMain}, text) => {
      global.testWindow.webContents.setBackgroundThrottling(false);
      // Hidden windows get one compositor frame per second on Windows. Keep the
      // test window non-interactive and out of the taskbar while sampling motion.
      global.testWindow.setSkipTaskbar(true);
      global.testWindow.setIgnoreMouseEvents(true);
      global.testWindow.setOpacity(0);
      global.testWindow.showInactive();
      ipcMain.handle('shell:readTextFile', () => ({ok:true,text}));
      ipcMain.handle('shell:listParticleWorkspace', () => ({ok:true,root:'C:/Effects',name:'Effects',modules:[{
        path:'common',tree:{name:'scene',packageName:'coo.scene',folders:[],files:['Snowfall.cpa','Sunrise.cpc','Blossom.cpe','Trail.cpd'].map(name=>({name,filePath:'C:/Effects/'+name}))}
      }]}));
    }, text);
    await page.setViewportSize({width:1540,height:940});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
      localStorage.setItem('coo-particles:app-theme','claude-dark');
      sessionStorage.setItem('coo-particles-shell:workspace-project:test',JSON.stringify({root:'C:/Effects',type:'animation',filePath:'C:/Effects/Snowfall.cpa'}));
    });
    await page.goto(base+'/animation?workspaceProject=test&projectType=animation');
    const handle = page.locator('.explorer-handle');
    await handle.waitFor();
    const toggle = page.locator('.collapsible-card__toggle').filter({hasText:'素材'}).first();
    await toggle.waitFor().catch(async error=>{ console.error(await page.locator('body').innerText()); throw error; });
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--accent').trim()),'#ee9975');
    for (const btn of [handle, toggle]) {
      for (const opening of [false, true]) {
        const sizes = await btn.evaluate(async b => {
          const card = b.closest('.collapsible-card');
          const body = card ? card.querySelector('.editor-fold') : document.querySelector('#particle-explorer');
          const size = () => card ? body.offsetHeight : body.offsetWidth;
          const observations = [size()];
          let frames = 0;
          b.click();
          for (let start=performance.now();performance.now()-start<580;) {
            await new Promise(requestAnimationFrame);
            frames++;
            if (size() !== observations.at(-1)) observations.push(size());
          }
          if(observations.length<4) throw new Error(JSON.stringify({frames,observations,expanded:b.getAttribute('aria-expanded'),state:document.visibilityState,host:document.querySelector('.particle-workspace').className,connected:b.isConnected,transition:getComputedStyle(card?body:body.parentElement).transition}));
          return observations;
        });
        console.log(btn===handle?'explorer':'assets',sizes);
        assert.ok(sizes.length >= 4);
        assert.equal(opening ? sizes[0] : sizes.at(-1),0);
      }
    }
    await page.evaluate(()=>localStorage.setItem('coo-particles:app-theme','claude-light'));
    await page.goto(base+'/generator');
    await page.getByRole('button',{name:'每 Tick 行为',exact:true}).click();
    const gap = page.locator('.tick-actions:visible .snap-empty').first();
    await gap.click({button:'right'});
    const menu = page.getByRole('menu',{name:'积木菜单'});
    await menu.waitFor();
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--accent').trim()),'#ad4f2e');
    await menu.getByRole('menuitem',{name:'条件判断',exact:true}).click();
    await page.locator('[data-tick-kind=branch]').first().waitFor();
    console.log('PASS Electron workspace: explorer, asset fold, Claude themes and Tick menu');
  } finally {
    await app.evaluate(()=>{global.allowClose=true;});
    await app.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
