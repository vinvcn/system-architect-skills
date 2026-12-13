// PROTOTYPE: constrained local persistence and the existing UML patch adapter.
import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { restorePrototype } from './page-prototype.mjs';

const ID = /^[A-Za-z][A-Za-z0-9.-]{0,79}$/;
const MAX_SOURCE = 128 * 1024;
const MAX_DRAWIO = 2 * 1024 * 1024;
const decodeManifest = html => {
  const encoded = html.match(/<script\b[^>]*id="uml-document"[^>]*>([A-Za-z0-9+/=\s]+)<\/script>/)?.[1];
  if (!encoded) throw new Error('prototype.html 缺少 UML manifest');
  return JSON.parse(Buffer.from(encoded.replace(/\s/g, ''), 'base64').toString('utf8'));
};
const diagramSource = (manifest, id) => {
  const diagram = manifest.diagrams.find(item => item.id === id);
  if (!diagram) return null;
  return manifest.source.split('\n').slice(diagram.sourceLine - 1, diagram.endLine - 1).join('\n');
};
const lineDiff = (before, after) => {
  const a = before.split('\n'), b = after.split('\n'), lines = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) lines.push(`  ${a[i] || ''}`);
    else { if (i < a.length) lines.push(`- ${a[i]}`); if (i < b.length) lines.push(`+ ${b[i]}`); }
  }
  return lines.join('\n');
};
const atomicJson = async (path, value) => {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  await rename(temporary, path);
};
const run = (command, args, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
  let stdout = '', stderr = '', settled = false;
  const fail = error => { if (!settled) { settled = true; reject(error); } };
  const timer = setTimeout(() => {
    child.kill('SIGKILL');
    fail(Object.assign(new Error('UML patch timed out after 30s'), { status: 504 }));
  }, 30000);
  const append = (current, chunk) => {
    const next = current + chunk;
    if (Buffer.byteLength(next) > 2 * 1024 * 1024) {
      child.kill('SIGKILL');
      fail(Object.assign(new Error('UML patch output exceeded 2 MiB'), { status: 500 }));
    }
    return next;
  };
  child.stdout.on('data', chunk => { stdout = append(stdout, chunk); });
  child.stderr.on('data', chunk => { stderr = append(stderr, chunk); });
  child.once('error', fail);
  child.stdin.once('error', error => { if (error.code !== 'EPIPE' || !settled) fail(error); });
  child.once('close', code => {
    clearTimeout(timer);
    if (settled) return;
    settled = true;
    if (code === 0) resolve({ stdout, stderr });
    else reject(Object.assign(new Error(stderr || stdout || `UML patch failed (${code})`), { diagnostics: stderr || stdout }));
  });
  child.stdin.end(options.input);
});

export class Workspace {
  constructor({ here, renderer, root, directory = join(here, '.workspace') }) {
    this.directory = directory;
    this.renderer = renderer;
    this.root = root;
    this.prototypePath = join(this.directory, 'prototype.html');
    this.manifestPath = join(this.directory, 'manifest.json');
    this.queue = Promise.resolve();
    this.state = null;
  }
  async initialize(prototypeHtml) {
    await mkdir(this.directory, { recursive: true });
    try {
      this.state = JSON.parse(await readFile(this.manifestPath, 'utf8'));
      if (this.state.format !== 1 || !this.state.diagrams) throw new Error('Unsupported workspace manifest');
      const persistedHtml = await readFile(this.prototypePath, 'utf8');
      if (!persistedHtml.includes('<section class="prototype-lab"')) {
        await atomicJson(join(this.directory, 'prototype-restored.json'), this.state);
        await writeFile(this.prototypePath, restorePrototype(prototypeHtml, persistedHtml));
      }
      return this.state;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const document = decodeManifest(prototypeHtml);
    const diagrams = {};
    for (const diagram of document.diagrams) {
      const plantUml = diagramSource(document, diagram.id);
      diagrams[diagram.id] = {
        baseline: { plantUml },
        current: { revision: 0, parentRevision: null, kind: 'baseline', plantUml, createdAt: null, textDiff: '', drawio: null }
      };
    }
    this.state = { format: 1, documentId: 'main', title: document.meta.title, originalSource: document.source, diagrams };
    await writeFile(this.prototypePath, prototypeHtml, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    await atomicJson(this.manifestPath, this.state);
    return this.state;
  }
  ids() { return Object.keys(this.state.diagrams); }
  assertId(id) { if (!ID.test(id) || !this.state.diagrams[id]) throw Object.assign(new Error('未知或非法 diagram ID'), { status: 404 }); }
  read(id) {
    this.assertId(id);
    const diagram = this.state.diagrams[id];
    return {
      documentId: 'main', diagramId: id,
      baseline: { plantUml: diagram.baseline.plantUml },
      current: {
        revision: diagram.current.revision, parentRevision: diagram.current.parentRevision, kind: diagram.current.kind,
        plantUml: diagram.current.plantUml, createdAt: diagram.current.createdAt, textDiff: diagram.current.textDiff,
        drawio: diagram.current.drawio ? {
          revision: diagram.current.drawio.revision, parentRevision: diagram.current.drawio.parentRevision,
          basedOnPlantUmlRevision: diagram.current.drawio.basedOnPlantUmlRevision,
          basedOnPlantUmlHash: diagram.current.drawio.basedOnPlantUmlHash,
          status: diagram.current.drawio.basedOnPlantUmlHash === createHash('sha256').update(diagram.current.plantUml).digest('hex') ? 'current' : 'stale',
          xml: diagram.current.drawio.xml, semanticDiff: diagram.current.drawio.semanticDiff, unmappedChanges: diagram.current.drawio.unmappedChanges
        } : null
      },
      readNext: `POST /api/documents/main/diagrams/${id}/revisions with {parentRevision:${diagram.current.revision},plantUml:"@startuml..."}`
    };
  }
  manifest() {
    return {
      format: 1, documentId: 'main', title: this.state.title,
      diagrams: Object.fromEntries(this.ids().map(id => [id, {
        revision: this.state.diagrams[id].current.revision,
        drawioRevision: this.state.diagrams[id].current.drawio?.revision ?? null,
        drawioStatus: this.read(id).current.drawio?.status ?? null,
        read: `/api/documents/main/diagrams/${id}`
      }]))
    };
  }
  exclusive(operation) {
    const result = this.queue.then(operation, operation);
    this.queue = result.catch(() => {});
    return result;
  }
  async saveSource(id, parentRevision, plantUml) {
    return this.exclusive(async () => {
      this.assertId(id);
      if (!Number.isInteger(parentRevision) || parentRevision !== this.state.diagrams[id].current.revision) throw Object.assign(new Error('revision conflict：请先重新读取当前版本'), { status: 409 });
      if (typeof plantUml !== 'string' || Buffer.byteLength(plantUml) > MAX_SOURCE) throw Object.assign(new Error('PlantUML 为空或超过 128 KiB'), { status: 413 });
      const before = this.state.diagrams[id].current.plantUml;
      const revision = parentRevision + 1;
      const revisionDirectory = join(this.directory, 'revisions', `${id}-${revision}-${process.pid}-${Date.now()}`);
      const candidatePath = join(revisionDirectory, 'prototype.html');
      await mkdir(revisionDirectory, { recursive: true });
      let html;
      try {
        // Stock patch rebuilds the document; preserve its SVG/document and restore the interactive shell.
        const baseHtml = await readFile(this.prototypePath, 'utf8');
        await writeFile(candidatePath, baseHtml, { flag: 'wx' });
        await run(process.execPath, [this.renderer, 'patch', candidatePath, '--diagram', id, '--stdin'], { input: plantUml, cwd: this.root });
        html = restorePrototype(baseHtml, await readFile(candidatePath, 'utf8'));
      } finally { await rm(revisionDirectory, { recursive: true, force: true }); }
      const svg = html.match(new RegExp(`<svg\\b[^>]*data-diagram-id="${id}"[^>]*>[\\s\\S]*?<\\/svg>`))?.[0];
      if (!svg) throw new Error('patched HTML 缺少 SVG');
      const publishedPath = join(this.directory, `prototype-${revision}.html`);
      await writeFile(publishedPath, html, { flag: 'wx' });
      const previous = this.state.diagrams[id].current;
      this.state.diagrams[id].current = {
        ...previous,
        revision, parentRevision, kind: 'plantuml', plantUml, createdAt: new Date().toISOString(), textDiff: lineDiff(before, plantUml)
      };
      try {
        await atomicJson(this.manifestPath, this.state);
        await rename(publishedPath, this.prototypePath);
      } catch (error) {
        this.state.diagrams[id].current = previous;
        await rm(publishedPath, { force: true });
        throw error;
      }
      return { ...this.read(id), svg };
    });
  }
  async saveDrawio(id, parentRevision, payload) {
    return this.exclusive(async () => {
      this.assertId(id);
      const current = this.state.diagrams[id].current;
      if (!Number.isInteger(parentRevision) || parentRevision !== current.revision) throw Object.assign(new Error('revision conflict：请先重新读取当前版本'), { status: 409 });
      if (typeof payload.xml !== 'string' || !payload.xml || Buffer.byteLength(payload.xml) > MAX_DRAWIO) throw Object.assign(new Error('draw.io XML 为空或超过 2 MiB'), { status: 413 });
      if (!Array.isArray(payload.semanticDiff) || !Array.isArray(payload.unmappedChanges)) throw Object.assign(new Error('缺少语义差异和未映射变更'), { status: 400 });
      const revision = parentRevision + 1;
      const basedOnPlantUmlHash = createHash('sha256').update(current.plantUml).digest('hex');
      const hash = createHash('sha256').update(payload.xml).digest('hex');
      const record = {
        revision, parentRevision, basedOnPlantUmlRevision: parentRevision, basedOnPlantUmlHash,
        xml: payload.xml, semanticDiff: payload.semanticDiff, unmappedChanges: payload.unmappedChanges, createdAt: new Date().toISOString()
      };
      await mkdir(join(this.directory, 'candidates'), { recursive: true });
      const recordPath = join(this.directory, 'candidates', `${id}-${revision}-${hash}.json`);
      // Immutable record first: a failed manifest write cannot expose an unreadable current revision.
      await writeFile(recordPath, JSON.stringify(record), { flag: 'wx' });
      const previous = { ...current };
      current.drawio = { ...record, record: `candidates/${id}-${revision}-${hash}.json`, sha256: hash };
      current.revision = revision;
      current.parentRevision = parentRevision;
      current.kind = 'drawio-candidate';
      current.createdAt = record.createdAt;
      try { await atomicJson(this.manifestPath, this.state); }
      catch (error) {
        this.state.diagrams[id].current = previous;
        throw error;
      }
      return this.read(id);
    });
  }
}
