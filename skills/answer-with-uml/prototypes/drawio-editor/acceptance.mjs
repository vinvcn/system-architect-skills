// Throwaway end-to-end proof for the online draw.io prototype.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const playwrightModule = process.env.PLAYWRIGHT_MODULE || 'playwright-core/index.mjs';
const { chromium } = await import(playwrightModule.startsWith('.') || playwrightModule.startsWith('/') ? pathToFileURL(resolve(playwrightModule)).href : playwrightModule);
const chromeCandidates = [process.env.CHROME_BIN, process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : null, process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : '/usr/bin/google-chrome'].filter(Boolean);
const executablePath = chromeCandidates.find(path => existsSync(path));
if (!executablePath) throw new Error('找不到 Chrome；请设置 CHROME_BIN=/path/to/chrome');
const artifacts = process.env.ARTIFACT_DIR || '/tmp/uml-drawio-acceptance';
const prototypeUrl = process.env.PROTOTYPE_URL || 'http://127.0.0.1:8765/prototype.html';
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({
  executablePath, headless: false,
  args: ['--no-sandbox', '--disable-extensions', '--disable-component-extensions-with-background-pages']
});
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const errors = [], consoleErrors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => { if (response.status() >= 400) consoleErrors.push(`${response.status()} ${response.url()}`); });
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
const report = { steps: {}, errors, consoleErrors };
const snapshot = async name => {
  report.steps[name] = await page.evaluate(() => ({
    status: document.querySelector('#editor-status-text').textContent,
    count: document.querySelector('#change-count').textContent,
    changes: document.querySelector('#change-list').innerText,
    log: document.querySelector('#event-log').innerText
  }));
  console.log(name, JSON.stringify(report.steps[name], null, 2));
};
const visibleLabel = (frame, text) => frame.locator('.geDiagramContainer foreignObject div').filter({ hasText: new RegExp(`^${text}$`) }).last();
try {
  await page.goto(prototypeUrl);
  await page.evaluate(() => {
    window.__protocol = [];
    window.__exportClicks = [];
    window.addEventListener('message', event => {
      if (event.origin !== 'https://embed.diagrams.net' || typeof event.data !== 'string') return;
      try {
        const message = JSON.parse(event.data);
        window.__protocol.push({ event: message.event, action: message.action, format: message.format, xmlLength: message.xml?.length || 0, error: message.error || null, keys: Object.keys(message) });
      } catch {}
    });
    document.querySelector('#sync-current').addEventListener('click', () => window.__exportClicks.push({ disabled: document.querySelector('#sync-current').disabled, phase: document.querySelector('#editor-status').dataset.state }), true);
  });
  const initial = await page.evaluate(() => {
    const context = JSON.parse(document.querySelector('#context-output').value);
    return {
      baselineLength: document.querySelector('#baseline-plantuml').textContent.length,
      participants: [...new DOMParser().parseFromString(context.baseline.drawioXml, 'application/xml').querySelectorAll('mxCell[id^="participant-"]')].map(cell => cell.id),
      messages: [...new DOMParser().parseFromString(context.baseline.drawioXml, 'application/xml').querySelectorAll('mxCell[id^="message-"]')].map((cell, index) => ({ id: cell.id, source: cell.getAttribute('source'), target: cell.getAttribute('target'), y: 210 + index * 85, label: cell.getAttribute('value') })),
      lifelines: [...new DOMParser().parseFromString(context.baseline.drawioXml, 'application/xml').querySelectorAll('mxCell[id^="lifeline-"]')].map(cell => cell.id),
      changes: context.changes.length,
      footer: document.querySelector('.footer').innerText
    };
  });
  assert.equal(initial.participants.length, 4);
  assert.equal(initial.messages.length, 4);
  assert.equal(initial.lifelines.length, 4);
  assert.deepEqual(initial.messages.map(message => message.y), [210, 295, 380, 465]);
  assert.equal(initial.messages[2].source, 'port-message-3-source');
  assert.equal(initial.messages[2].target, 'port-message-3-target');
  assert(initial.messages.every(message => message.source.startsWith('port-message-') && message.target.startsWith('port-message-')));
  assert.equal(initial.changes, 0);
  assert(initial.baselineLength > 0 && !initial.footer.includes('<原始'));
  report.steps.initial = initial;
  console.log('initial', JSON.stringify(initial, null, 2));

  await page.locator('#launch-editor').click();
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'ready', null, { timeout: 40000 });
  const frame = page.frames().find(item => item.url().startsWith('https://embed.diagrams.net'));
  assert(frame, 'official draw.io iframe missing');
  const canvasText = await frame.locator('.geDiagramContainer').innerText();
  for (const label of ['draw.io 编辑器', '当前 UML 页面', '大模型', '修改节点、标签或连线', 'save / autosave', '按稳定 cell ID 比较基线与当前 XML', '复制结构化变更上下文']) assert(canvasText.includes(label), `missing ${label}`);
  await snapshot('ready');
  const visibleGeometry = await frame.locator('.geDiagramContainer').evaluate(container => {
    const labels = [...container.querySelectorAll('foreignObject')].map(foreign => {
      const visible = [...foreign.querySelectorAll('div')].filter(div => { const rect = div.getBoundingClientRect(); return rect.width < 400 && rect.height < 100 && rect.x > 0 && rect.y > 0; }).at(-1);
      return { text: foreign.textContent, rect: visible?.getBoundingClientRect().toJSON() };
    });
    const messages = ['修改节点、标签或连线', 'save / autosave', '按稳定 cell ID 比较基线与当前 XML', '复制结构化变更上下文'].map(text => {
      const label = labels.find(item => item.text === text);
      const foreign = label && [...container.querySelectorAll('foreignObject')].find(item => item.textContent === text);
      const group = foreign?.parentElement?.parentElement;
      const sibling = group?.previousElementSibling;
      const pathOwner = group?.querySelector('path') ? group : sibling;
      const paths = pathOwner ? [...pathOwner.querySelectorAll('path')].map(path => ({ d: path.getAttribute('d'), rect: path.getBoundingClientRect().toJSON() })) : [];
      return { text, label: label?.rect, paths, groupHtml: group?.outerHTML.slice(0, 200), siblingHtml: sibling?.outerHTML.slice(0, 300) };
    });
    return { messages, svg: container.querySelector('svg')?.outerHTML };
  });
  console.log('VISIBLE_GEOMETRY', JSON.stringify({ messages: visibleGeometry.messages }, null, 2));
  assert(visibleGeometry.messages.every(message => message.paths.length > 0), 'visible message paths missing');
  const messageYs = visibleGeometry.messages.map(message => Math.min(...message.paths.map(path => path.rect.y)));
  for (let index = 1; index < messageYs.length; index++) assert(messageYs[index] - messageYs[index - 1] > 20, `messages overlap at ${messageYs}`);
  const self = visibleGeometry.messages[2];
  const selfLabelX = self.label.x + self.label.width / 2;
  const hostLabel = visibleGeometry.messages.find(message => message.text === '按稳定 cell ID 比较基线与当前 XML').label;
  assert(self.paths.some(path => path.rect.height > 5), 'self message has no visible vertical return');
  report.visibleGeometry = visibleGeometry.messages;
  await page.screenshot({ path: `${artifacts}/initial-sequence.png`, fullPage: true });
  report.initialScreenshot = `${artifacts}/initial-sequence.png`;

  await page.locator('#drawio-frame').evaluate(frame => { frame.style.scrollMarginTop = '70px'; frame.scrollIntoView({ block: 'start' }); });
  const human = visibleLabel(frame, 'draw.io 编辑器');
  assert(await human.isVisible(), 'visible participant label not found');
  await human.dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('人类评审');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'dirty', null, { timeout: 15000 });
  assert((await frame.locator('.geDiagramContainer').innerText()).includes('人类评审'));
  await snapshot('edited-autosave');

  await page.locator('h3', { hasText: '可编辑画布' }).click();
  await page.locator('#sync-current').scrollIntoViewIfNeeded();
  console.log('EXPORT_TARGET', await page.locator('#sync-current').evaluate(button => ({ visible: !!button.offsetParent, disabled: button.disabled, rect: button.getBoundingClientRect().toJSON(), hit: document.elementFromPoint(button.getBoundingClientRect().x + 5, button.getBoundingClientRect().y + 5)?.outerHTML.slice(0, 200) })));
  await page.locator('#sync-current').click();
  await page.waitForTimeout(500);
  console.log('EXPORT_PROBE', JSON.stringify(await page.evaluate(() => ({ clicks: window.__exportClicks, protocol: window.__protocol, status: document.querySelector('#editor-status-text').textContent, log: document.querySelector('#event-log').innerText })), null, 2));
  await page.waitForTimeout(1500);
  await snapshot('after-export-click');
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'ready', null, { timeout: 15000 });
  const editedContext = JSON.parse(await page.locator('#context-output').inputValue());
  const humanChange = editedContext.changes.find(change => change.id === 'participant-Editor');
  assert(humanChange, 'participant-Editor semantic change missing');
  assert.equal(humanChange.changed.label.from, 'draw.io 编辑器');
  assert.equal(humanChange.changed.label.to, '人类评审');
  assert.notEqual(editedContext.baseline.drawioXml, editedContext.current.drawioXml);
  assert(editedContext.current.drawioXml.includes('人类评审'));
  report.steps.editedContext = { humanChange, baselineEqualsCurrent: editedContext.baseline.drawioXml === editedContext.current.drawioXml };
  console.log('editedContext', JSON.stringify(report.steps.editedContext, null, 2));
  await snapshot('exported');
  await page.screenshot({ path: `${artifacts}/edited-diff.png`, fullPage: true });
  report.editedScreenshot = `${artifacts}/edited-diff.png`;

  await page.locator('h3', { hasText: '给大模型的变更上下文' }).click();
  await page.locator('#copy-context').scrollIntoViewIfNeeded();
  await page.locator('#copy-context').evaluate(button => { window.__copyClicks = []; button.addEventListener('click', () => window.__copyClicks.push({ disabled: button.disabled, phase: document.querySelector('#editor-status').dataset.state }), true); });
  await page.locator('#copy-context').click();
  await page.waitForTimeout(200);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  const clipboardProbe = await page.evaluate(() => ({ clicks: window.__copyClicks, disabled: document.querySelector('#copy-context').disabled, toast: document.querySelector('#prototype-toast')?.textContent || document.querySelector('#toast').textContent, log: document.querySelector('#event-log').innerText, clipboardLength: 0 }));
  clipboardProbe.clipboardLength = clipboard.length;
  console.log('CLIPBOARD_PROBE', clipboardProbe);
  assert.equal(clipboard, await page.locator('#context-output').inputValue());
  report.steps.clipboardLength = clipboard.length;
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#download-context').click();
  const download = await downloadPromise;
  const downloadPath = `${artifacts}/${download.suggestedFilename()}`;
  await download.saveAs(downloadPath);
  report.steps.download = { filename: download.suggestedFilename(), path: downloadPath, failure: await download.failure() };
  console.log('copyDownload', JSON.stringify({ clipboard: report.steps.clipboardLength, download: report.steps.download }, null, 2));

  // Undo returns this draw.io candidate to baseline; exporting persists a new revision, not deletes history.
  await visibleLabel(frame, '人类评审').click();
  await page.keyboard.press('Control+Z');
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'dirty', null, { timeout: 15000 });
  await page.locator('#sync-current').click();
  await page.waitForFunction(() => document.querySelector('#editor-status-text').textContent.includes('与基线一致'), null, { timeout: 15000 });
  const undoContext = JSON.parse(await page.locator('#context-output').inputValue());
  assert.equal(undoContext.changes.length, 0);
  await snapshot('undo-exported');

  await page.locator('figure[data-diagram="payment-flow"] [data-source]').click();
  const drawerText = await page.locator('#drawer-content').innerText();
  assert(drawerText.includes('@startuml') && drawerText.includes('participant-Human') === false);
  assert(drawerText.includes('Human -> Editor: 修改节点、标签或连线'));
  report.steps.viewerSourceDrawer = 'PASS';
  await page.locator('.drawer-close').click();
  await page.screenshot({ path: `${artifacts}/undo-candidate-baseline.png`, fullPage: true });
  report.screenshot = `${artifacts}/undo-candidate-baseline.png`;
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = error.stack;
  report.frames = page.frames().map(frame => ({ url: frame.url() }));
  report.hostText = (await page.locator('body').innerText()).slice(-5000);
  await page.screenshot({ path: `${artifacts}/failure.png`, fullPage: true }).catch(() => {});
  console.error('FAILURE', error.stack);
  console.error('FRAMES', JSON.stringify(report.frames, null, 2));
  console.error('HOST', report.hostText);
} finally {
  console.log('FINAL', JSON.stringify(report, null, 2));
  await browser.close();
  if (report.result !== 'PASS') process.exitCode = 1;
}
