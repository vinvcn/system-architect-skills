#!/usr/bin/env node
// PROTOTYPE: opt-in online editor; the normal `uml render` remains fully offline.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const input = resolve(process.argv[2] || join(here, 'answer.md'));
const output = resolve(process.argv[3] || join(here, 'prototype.html'));
const prototypeOutput = join(here, '.workspace', 'prototype.html');
if (output === prototypeOutput) throw new Error('Refusing to overwrite persisted revisions; omit output to rebuild immutable base');
const renderer = resolve(here, '../../scripts/uml.mjs');
const { spawn } = await import('node:child_process');
await new Promise((resolveRun, reject) => {
  const child = spawn(process.execPath, [renderer, 'render', input, '--output', output, '--no-open', '--root', process.cwd()], { stdio: 'inherit' });
  child.once('error', reject);
  child.once('exit', code => code === 0 ? resolveRun() : reject(new Error(`UML render failed (${code})`)));
});
const [html, script, sourceScript, css] = await Promise.all([
  readFile(output, 'utf8'), readFile(join(here, 'editor.js'), 'utf8'), readFile(join(here, 'source-editor.js'), 'utf8'), readFile(join(here, 'editor.css'), 'utf8')
]);
const scriptHash = createHash('sha256').update(script).digest('base64');
const sourceScriptHash = createHash('sha256').update(sourceScript).digest('base64');
const section = String.raw`
<section class="prototype-lab" id="drawio-prototype" aria-labelledby="prototype-title">
  <div class="prototype-intro"><div><span class="prototype-kicker">ONLINE INTERACTION PROTOTYPE</span><h2 id="prototype-title">改图，不再重新描述整张图</h2><p>在官方 draw.io 中实际编辑，保存后按稳定 cell ID 查看变化，并把结构化上下文交给大模型。</p></div><span class="prototype-flag">PROTOTYPE · 需联网</span></div>
  <p class="boundary-note"><strong>受支持子集：时序图。</strong>仅导入 participant/actor 与 <code>A -&gt; B: message</code>。PlantUML 是只读基线；legend 等视觉说明保留原稿，不进入编辑模型。其他语法会在下方明确列出，绝不静默丢弃；不做无损双向转换或自动回写。</p>
  <p class="boundary-note" id="import-warnings" hidden></p>
  <section class="prototype-section"><div class="section-heading"><h3>原始 UML 与编辑起点</h3><p>两个来源都保留，避免把视觉相似误当成模型转换</p></div><div class="prototype-source"><pre id="baseline-plantuml"></pre><div class="baseline-preview" id="baseline-preview"></div></div></section>
  <section class="prototype-section" id="drawio-section" data-diagram="payment-flow"><div class="section-heading"><h3>可编辑画布 · payment-flow</h3><p>embed.diagrams.net · 官方 JSON postMessage 协议</p></div>
    <div class="editor-toolbar"><div class="editor-status" id="editor-status" role="status"><span id="editor-status-text">未启动</span></div><button class="proto-btn" id="sync-current" disabled>导出并同步当前版本</button><button class="proto-btn" id="download-xml">下载当前 .drawio</button></div>
    <div class="editor-launch" id="editor-launch"><h4>由你决定何时连接</h4><p>启动后，本页才会加载第三方官方编辑器。图形 XML 通过浏览器 iframe 消息交换；不需要账号或后端。</p><button class="proto-btn primary" id="launch-editor">启动 draw.io 编辑</button><p class="privacy">需要访问 https://embed.diagrams.net。离线时仍可阅读原 UML 与 PlantUML。</p></div>
    <div class="editor-error" id="editor-error" hidden>无法加载官方编辑器。请检查网络连接或内容拦截设置。<button class="proto-btn" id="retry-editor">重新连接</button></div>
    <iframe class="drawio-frame" id="drawio-frame" title="draw.io UML 编辑器（联网原型）" hidden allow="clipboard-read; clipboard-write"></iframe>
    <p class="unsaved-note" id="unsaved-note" hidden>画布有未保存修改。下方仍显示上一次同步的版本；请点击 draw.io 的 Save，或点击“导出并同步当前版本”。</p>
    <details class="protocol-details"><summary>查看真实协议消息</summary><ol class="event-log" id="event-log"><li>尚未启动编辑器。</li></ol></details>
  </section>
  <section class="prototype-section"><div class="section-heading"><h3>与原始版本比较</h3><p id="change-count">与基线一致</p></div><div class="diff-tabs" role="tablist" aria-label="差异形式"><button role="tab" data-diff-tab="semantic" aria-selected="true">元素 / 连线变化</button><button role="tab" data-diff-tab="xml" aria-selected="false">XML 逐行比较</button></div><div id="semantic-panel" role="tabpanel"><ul class="change-list" id="change-list"></ul></div><div id="xml-panel" role="tabpanel" hidden><pre class="xml-diff" id="xml-diff"></pre></div></section>
  <section class="prototype-section"><div class="section-heading"><h3>给大模型的变更上下文</h3><p>包含原 PlantUML、当前 XML、按 cell ID 的语义差异和官方 patch</p></div><textarea class="context-output" id="context-output" aria-label="可复制给大模型的结构化变更上下文" spellcheck="false"></textarea><div class="context-actions"><button class="proto-btn primary" id="copy-context">复制模型上下文</button><button class="proto-btn" id="download-context">下载 JSON 上下文</button></div></section>
</section><div id="prototype-toast" class="prototype-toast" role="status" hidden></div>
<div id="source-editor" class="source-editor" hidden><button class="drawer-backdrop" data-close-source aria-label="关闭源码编辑"></button><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="source-title"><div class="drawer-head"><h2 id="source-title">编辑 PlantUML · <span id="source-diagram-id"></span></h2><button class="btn" data-close-source>关闭</button></div><p id="source-revision" class="muted"></p><textarea id="source-text" aria-label="PlantUML 源码" spellcheck="false"></textarea><pre id="source-error" class="source-error" hidden></pre><button class="proto-btn primary" id="source-save">验证、更新预览并保存</button><p class="muted">仅替换此图；其他图 SVG 保持不变。保存到本机 .workspace，模型可读取 manifest。</p></aside></div>`;
const beforeHash = html.match(/script-src 'sha256-([^']+)'/);
if (!beforeHash || html.includes('frame-src') || !html.includes("connect-src 'none'")) throw new Error('Unexpected renderer CSP; refusing to alter offline defaults');
const result = html
  .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${beforeHash[1]}' 'sha256-${scriptHash}' 'sha256-${sourceScriptHash}'; style-src 'unsafe-inline'; img-src data: https://embed.diagrams.net; font-src data:; connect-src 'self' https://embed.diagrams.net; frame-src https://embed.diagrams.net; child-src https://embed.diagrams.net; object-src 'none'; base-uri 'none'; form-action 'none'">`)
  .replace('</style>', css + '</style>')
  .replace('<footer class="footer">', section + '<footer class="footer">')
  .replace('<br>Answer with UML · 无远程渲染、无 CDN、无遥测</footer>', '<br>Answer with UML · 原始 UML 离线渲染；draw.io 原型仅在主动启动后联网</footer>')
  .replace('</body>', `<script>${script}</script><script>${sourceScript}</script></body>`);
await writeFile(output, result);
console.log(JSON.stringify({ prototype: true, output, network: 'https://embed.diagrams.net', note: 'Only this generated page has the online CSP; scripts/uml.mjs is unchanged.' }, null, 2));
