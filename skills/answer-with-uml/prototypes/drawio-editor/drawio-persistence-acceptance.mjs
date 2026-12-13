// Real draw.io persistence acceptance: no mocked messages or editor mutations.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const modulePath = process.env.PLAYWRIGHT_MODULE || 'playwright-core/index.mjs';
const { chromium } = await import(modulePath.startsWith('/') || modulePath.startsWith('.') ? pathToFileURL(resolve(modulePath)).href : modulePath);
const executablePath = [process.env.CHROME_BIN, '/usr/bin/google-chrome'].filter(Boolean).find(existsSync);
const url = process.env.PROTOTYPE_URL || 'http://127.0.0.1:8900/prototype.html';
const workspace = process.env.WORKSPACE_DIR;
const artifacts = process.env.ARTIFACT_DIR || '/tmp/uml-drawio-persistence';
if (!workspace) throw new Error('Set WORKSPACE_DIR to the isolated server workspace');
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: false, args: ['--no-sandbox', '--disable-extensions'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
const errors = [], writes = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => { if (response.url().includes('/revisions')) writes.push({ status: response.status(), url: response.url() }); });
const api = async () => (await fetch(new URL('/api/documents/main/diagrams/payment-flow', url))).json();
const waitReady = () => page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'ready', null, { timeout: 45000 });
const waitCandidate = revision => page.waitForFunction(revision => document.querySelector(`[data-source-status="payment-flow"]`).textContent.includes(`draw.io 候选 r${revision}`) && document.querySelector('#editor-status').dataset.state === 'ready', revision, { timeout: 20000 });
const exportCandidate = async revision => {
  const response = page.waitForResponse(response => response.url().endsWith('/diagrams/payment-flow/revisions') && response.request().method() === 'POST');
  await page.locator('#sync-current').click();
  assert.equal((await response).status(), 200);
  await waitCandidate(revision);
};
const disk = async () => {
  const manifest = JSON.parse(await readFile(`${workspace}/manifest.json`, 'utf8'));
  const candidate = manifest.diagrams['payment-flow'].current.drawio;
  assert(candidate?.record, 'candidate relative record exists');
  return { manifest, candidate, record: JSON.parse(await readFile(`${workspace}/${candidate.record}`, 'utf8')) };
};
try {
  await page.goto(url);
  await page.waitForFunction(() => !document.querySelector('#launch-editor').disabled);
  const pageWidth = await page.evaluate(() => new DOMParser().parseFromString(window.UMLPrototypeDrawio.importSequence(document.querySelector('#baseline-plantuml').textContent).xml, 'application/xml').querySelector('mxGraphModel').getAttribute('pageWidth'));
  assert(Number.isFinite(Number(pageWidth)) && Number(pageWidth) > 0);
  console.log('PASS pageWidth finite', pageWidth);
  const layout = await page.evaluate(() => {
    const helpers = window.UMLPrototypeDrawio;
    const before = helpers.readCells(helpers.importSequence(document.querySelector('#baseline-plantuml').textContent).xml);
    const cells = [
      '<mxCell id="randomHeader" value="候选角色" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="1100" y="40" width="210" height="50" as="geometry"/></mxCell>',
      '<mxCell id="randomLife" value="" style="dashed=1;" vertex="1" parent="1"><mxGeometry x="1204" y="90" width="2" height="470" as="geometry"/></mxCell>',
      '<mxCell id="randomPort" value="" style="ellipse;html=1;" vertex="1" parent="randomLife"><mxGeometry x="0.5" y="0.2" width="4" height="4" relative="1" as="geometry"/></mxCell>',
      '<mxCell id="freeEdge" value="自由连线" style="endArrow=block;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>'
    ];
    const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + cells.join('') + '</root></mxGraphModel>';
    return helpers.semanticDiff(before, helpers.readCells(xml));
  });
  const participant = layout.find(change => change.kind === 'participant-candidate');
  assert(participant && participant.candidateRole === 'inferred');
  assert.deepEqual(participant.layoutCellIds, ['randomLife', 'randomPort']);
  assert.equal(layout.filter(change => change.kind === 'participant-candidate').length, 1);
  assert(!layout.some(change => ['randomLife', 'randomPort'].includes(change.id)));
  assert.equal(layout.find(change => change.id === 'freeEdge').source, null);
  console.log('PASS layout fixture participant candidate + two layout cells + free edge');

  await page.locator('#launch-editor').click();
  await waitReady();
  const frame = page.frames().find(frame => frame.url().startsWith('https://embed.diagrams.net'));
  assert(frame);
  const label = frame.locator('.geDiagramContainer foreignObject div').filter({ hasText: /^draw\.io 编辑器$/ }).last();
  await label.dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('持久化评审');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'dirty');
  let delayed;
  const delayedRequest = new Promise(resolve => { delayed = resolve; });
  await page.route('**/api/documents/main/diagrams/payment-flow/revisions', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    await delayedRequest;
    await route.continue();
  });
  let postCount = 0;
  page.on('request', request => { if (request.url().endsWith('/diagrams/payment-flow/revisions') && request.method() === 'POST') postCount++; });
  const firstResponse = page.waitForResponse(response => response.url().endsWith('/diagrams/payment-flow/revisions') && response.request().method() === 'POST');
  await page.locator('#sync-current').click();
  await page.waitForFunction(() => document.querySelector('#editor-status').dataset.state === 'saving');
  assert(await page.locator('#copy-context').isDisabled());
  assert(await page.locator('#download-context').isDisabled());
  assert(await page.locator('#download-xml').isDisabled());
  assert(await page.locator('#sync-current').isDisabled());
  assert.equal((await api()).current.revision, 0, 'disk revision remains old during delayed save');
  await page.locator('#sync-current').dispatchEvent('click');
  assert.equal(postCount, 1, 'repeat export while saving does not create another POST');
  delayed();
  assert.equal((await firstResponse).status(), 200);
  await page.unroute('**/api/documents/main/diagrams/payment-flow/revisions');
  await waitCandidate(1);
  console.log('PASS saving gates controls; duplicate export suppressed; disk unchanged until release');
  let current = await api();
  assert.equal(current.current.revision, 1);
  assert.equal(current.current.parentRevision, 0);
  assert(current.current.drawio.xml.includes('持久化评审'));
  const change = current.current.drawio.semanticDiff.find(change => change.id === 'participant-Editor');
  assert.equal(change.changed.label.to, '持久化评审');
  let saved = await disk();
  assert.equal(saved.record.xml, current.current.drawio.xml);
  assert.equal(saved.candidate.sha256.length, 64);
  const persistedContext = JSON.parse(await page.locator('#context-output').inputValue());
  assert.equal(persistedContext.revision, 1);
  assert.equal(persistedContext.editorDiffSync, null);
  console.log('PASS real edit -> autosave -> export -> immutable disk candidate r1');

  await page.reload();
  await page.waitForFunction(() => document.querySelector('#editor-status-text').textContent.includes('已恢复 draw.io 候选 r1') && !document.querySelector('#launch-editor').disabled);
  const recovered = JSON.parse(await page.locator('#context-output').inputValue());
  assert(recovered.current.drawioXml.includes('持久化评审'));
  assert.equal(recovered.changes[0].id, 'participant-Editor');
  await page.locator('#launch-editor').click();
  await waitReady();
  await exportCandidate(2);
  current = await api();
  assert.equal(current.current.revision, 2);
  assert.equal(current.current.parentRevision, 1);
  saved = await disk();
  assert.equal(saved.record.xml, current.current.drawio.xml);
  console.log('PASS reload r1 -> export r2 parent 1 -> disk XML matches');

  await page.locator('[data-edit-uml="payment-flow"]').click();
  await page.waitForFunction(() => document.querySelector('#source-text').value.length > 0 && !document.querySelector('#source-save').disabled);
  const source = page.locator('#source-text');
  await source.fill((await source.inputValue()).replace('save / autosave', 'save / persisted source'));
  const sourceResponse = page.waitForResponse(response => response.url().endsWith('/diagrams/payment-flow/revisions') && response.request().method() === 'POST');
  await page.locator('#source-save').click();
  assert.equal((await sourceResponse).status(), 200);
  await page.locator('#source-editor').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#editor-status-text').textContent.includes('旧 draw.io 候选已过期') && !document.querySelector('#launch-editor').disabled, null, { timeout: 30000 });
  current = await api();
  assert.equal(current.current.revision, 3);
  assert.equal(current.current.parentRevision, 2);
  assert.equal(current.current.drawio.status, 'stale');
  assert(current.current.plantUml.includes('save / persisted source'));
  const staleContext = JSON.parse(await page.locator('#context-output').inputValue());
  assert.equal(staleContext.baseline.plantUml, current.current.plantUml, 'context uses current PlantUML, not initial page source');
  assert.equal(staleContext.editorDiffSync, null, 'old candidate patch is not reused');
  const expectedBaseline = await page.evaluate(source => window.UMLPrototypeDrawio.importSequence(source).xml, current.current.plantUml);
  assert.equal(staleContext.baseline.drawioXml, expectedBaseline);
  console.log('PASS stale context source/XML/patch aligned with current revision');
  await page.locator('#launch-editor').click();
  await waitReady();
  const rebuiltText = await page.frames().find(frame => frame.url().startsWith('https://embed.diagrams.net')).locator('.geDiagramContainer').innerText();
  assert(rebuiltText.includes('save / persisted source'));
  assert(!rebuiltText.includes('save / autosave'));
  assert(!rebuiltText.includes('持久化评审'));
  await page.screenshot({ path: `${artifacts}/persistence-stale-rebuild.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS source r3 parent 2 -> stale -> real editor rebuilt from current PlantUML');
  console.log('RESULT PASS', JSON.stringify({ screenshot: `${artifacts}/persistence-stale-rebuild.png`, writes, errors }));
} catch (error) {
  await page.screenshot({ path: `${artifacts}/persistence-failure.png`, fullPage: true }).catch(() => {});
  console.error('RESULT FAIL', error.stack);
  console.error('WRITES', writes, 'PAGE_ERRORS', errors);
  process.exitCode = 1;
} finally { await browser.close(); }
