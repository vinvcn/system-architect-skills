#!/usr/bin/env node
// PROTOTYPE: loopback-only editor and constrained local revision API.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workspace } from './workspace.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let port = 8765;
const portIndex = args.indexOf('--port');
if (portIndex >= 0) {
  port = Number(args[portIndex + 1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port 需要 1–65535 的整数');
}
const open = args.includes('--open');
const workspace = new Workspace({ here, renderer: resolve(here, '../../scripts/uml.mjs'), root: resolve(here, '../../../..'), directory: process.env.WORKSPACE_DIR ? resolve(process.env.WORKSPACE_DIR) : undefined });
const initialHtml = await readFile(join(here, 'prototype.html'), 'utf8').catch(() => { throw new Error('请先运行 node build.mjs'); });
await workspace.initialize(initialHtml);
const html = () => readFile(workspace.prototypePath, 'utf8');
const json = (response, status, value) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
};
const readBody = async request => {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024 + 16 * 1024) throw Object.assign(new Error('请求超过 2 MiB 限制'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('请求必须是 JSON'), { status: 400 }); }
};
const server = createServer(async (request, response) => {
  try {
    if (request.headers.host !== `127.0.0.1:${port}` && request.headers.host !== `localhost:${port}`) { json(response, 403, { error: '仅允许本机 Host' }); return; }
    if (request.method === 'POST' && request.headers.origin !== `http://${request.headers.host}`) { json(response, 403, { error: '拒绝缺失或不匹配的 Origin' }); return; }
    if (request.method === 'POST' && request.headers['content-type'] !== 'application/json') { json(response, 415, { error: '写入要求 application/json' }); return; }
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/favicon.ico') { response.writeHead(204); response.end(); return; }
    if ((url.pathname === '/' || url.pathname === '/prototype.html') && request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(await html());
      return;
    }
    if (url.pathname === '/api/documents/main' && request.method === 'GET') { json(response, 200, workspace.manifest()); return; }
    const match = url.pathname.match(/^\/api\/documents\/main\/diagrams\/([^/]+)(\/revisions)?$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (request.method === 'GET' && !match[2]) { json(response, 200, workspace.read(id)); return; }
      if (request.method === 'POST' && match[2]) {
        const body = await readBody(request);
        const result = body.kind === 'drawio-candidate'
          ? await workspace.saveDrawio(id, body.parentRevision, body)
          : await workspace.saveSource(id, body.parentRevision, body.plantUml);
        json(response, 200, result);
        return;
      }
    }
    json(response, 404, { error: 'Not found' });
  } catch (error) {
    json(response, error.status || 400, { error: error.message, diagnostics: error.diagnostics || undefined });
  }
});
server.once('error', error => {
  console.error(`无法监听 127.0.0.1:${port}：${error.message}`);
  console.error('若该端口已有原型服务，请直接使用；否则用 --port 选择空闲端口。不会停止已有进程。');
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/prototype.html`;
  console.log(`多图 UML 编辑 PROTOTYPE: ${url}`);
  console.log(`模型只读 manifest: http://127.0.0.1:${port}/api/documents/main`);
  console.log(`本地可删除状态: ${workspace.directory}`);
  console.log('仅监听本机回环。PlantUML 本机渲染；主动启动 draw.io 后才连接官方 origin。');
  if (open) {
    const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const commandArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(command, commandArgs, { detached: true, stdio: 'ignore' });
    child.once('spawn', () => console.log('已请求系统浏览器打开页面。'));
    child.once('error', error => console.error(`无法自动打开浏览器：${error.message}。请手动访问上述 URL。`));
    child.unref();
  }
});
