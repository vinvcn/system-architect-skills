(() => {
  'use strict';

  // PROTOTYPE: verify real draw.io edits -> semantic XML diff -> LLM context.
  const EDITOR_ORIGIN = 'https://embed.diagrams.net';
  const EDITOR_URL = EDITOR_ORIGIN + '/?embed=1&proto=json&spin=1&libraries=1&noSaveBtn=0&noExitBtn=1&saveAndExit=0&ui=kennedy&lang=zh';
  const $ = (selector) => document.querySelector(selector);
  const baselineSource = (() => {
    const manifest = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob($('#uml-document').textContent), c => c.charCodeAt(0))));
    const diagram = manifest.diagrams.find(item => item.id === manifest.diagrams[0]?.id);
    return {
      diagramId: diagram?.id || 'document',
      plantUml: diagram ? manifest.source.split('\n').slice(diagram.sourceLine - 1, diagram.endLine - 1).join('\n') : manifest.source
    };
  })();

  $('#baseline-plantuml').textContent = baselineSource.plantUml;
  $('#baseline-preview').append($('svg[data-diagram-id]').cloneNode(true));

  // PROTOTYPE subset: participant/actor declarations and simple directed messages only.
  const xmlEscape = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const importSequence = source => {
    const participants = new Map(), messages = [], unsupported = [];
    let inLegend = false;
    source.split('\n').forEach((raw, index) => {
      const line = raw.trim();
      if (/^legend\b/i.test(line)) { inLegend = true; return; }
      if (/^endlegend\b/i.test(line)) { inLegend = false; return; }
      if (inLegend || !line || /^@(?:start|end)uml\b/i.test(line)) return;
      const participant = line.match(/^(actor|participant)\s+(?:"((?:[^"\\]|\\.)*)"|([\w.-]+))(?:\s+as\s+(?:"((?:[^"\\]|\\.)*)"|([\w.-]+)))?$/i);
      if (participant) {
        const first = participant[2] || participant[3], second = participant[4] || participant[5];
        const alias = participant[3] ? first : second || first, label = participant[3] ? second || first : first;
        if (!participants.has(alias)) participants.set(alias, { id: `participant-${alias}`, alias, label, kind: participant[1].toLowerCase() });
        return;
      }
      const message = line.match(/^([\w.-]+)\s*->\s*([\w.-]+)\s*:\s*(.+)$/);
      if (message) {
        [message[1], message[2]].forEach(alias => {
          if (!participants.has(alias)) participants.set(alias, { id: `participant-${alias}`, alias, label: alias, kind: 'participant' });
        });
        messages.push({ id: `message-${messages.length + 1}`, source: message[1], target: message[2], label: message[3] });
        return;
      }
      unsupported.push({ line: index + 1, source: raw });
    });
    if (!participants.size || unsupported.length) return { unsupported, xml: null };
    const participantsList = [...participants.values()];
    const centers = new Map(participantsList.map((participant, index) => [participant.alias, 150 + index * 300]));
    const messageY = index => 210 + index * 85;
    const cells = participantsList.map(participant => {
      const center = centers.get(participant.alias), width = 210, height = 50;
      const style = participant.kind === 'actor' ? 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;' : 'rounded=0;whiteSpace=wrap;html=1;';
      return `<mxCell id="${xmlEscape(participant.id)}" value="${xmlEscape(participant.label)}" style="${style}fillColor=#e8f1ed;strokeColor=#17685b;fontSize=16;" vertex="1" parent="1"><mxGeometry x="${center - width / 2}" y="40" width="${width}" height="${height}" as="geometry"/></mxCell><mxCell id="lifeline-${xmlEscape(participant.alias)}" value="" style="rounded=0;whiteSpace=wrap;html=1;fillColor=none;strokeColor=#78909c;dashed=1;collapsible=0;recursiveResize=0;connectable=1;" vertex="1" parent="1"><mxGeometry x="${center - 1}" y="90" width="2" height="470" as="geometry"/></mxCell>`;
    });
    messages.forEach((message, index) => {
      const y = messageY(index), sourceX = centers.get(message.source), targetX = centers.get(message.target);
      const self = message.source === message.target;
      const source = `port-message-${index + 1}-source`, target = `port-message-${index + 1}-target`;
      const port = (id, alias, portY) => `<mxCell id="${id}" value="" style="ellipse;html=1;fillColor=#17685b;strokeColor=none;connectable=1;" vertex="1" parent="lifeline-${xmlEscape(alias)}"><mxGeometry x="0.5" y="${(portY - 90) / 470}" width="4" height="4" relative="1" as="geometry"><mxPoint x="-2" y="-2" as="offset"/></mxGeometry></mxCell>`;
      cells.push(port(source, message.source, y), port(target, message.target, self ? y + 28 : y));
      const style = self ? 'edgeStyle=orthogonalEdgeStyle;html=1;endArrow=block;fontSize=14;exitX=1;exitY=0.5;exitDx=0;exitDy=0;entryX=1;entryY=0.5;entryDx=0;entryDy=0;' : 'edgeStyle=none;html=1;endArrow=block;fontSize=14;exitX=0.5;exitY=0.5;exitDx=0;exitDy=0;entryX=0.5;entryY=0.5;entryDx=0;entryDy=0;';
      const points = self ? `<Array as="points"><mxPoint x="${sourceX + 65}" y="${y}"/><mxPoint x="${sourceX + 65}" y="${y + 28}"/></Array>` : '';
      cells.push(`<mxCell id="${message.id}" value="${xmlEscape(message.label)}" style="${style}" edge="1" parent="1" source="${source}" target="${target}"><mxGeometry x="${self ? .25 : 0}" relative="1" as="geometry">${points}</mxGeometry></mxCell>`);
    });
    const pageWidth = Math.max(850, participantsList.length * 300 + 100);
    return { unsupported, xml: `<mxGraphModel dx="1000" dy="650" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${pageWidth}" pageHeight="600" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>` };
  };
  let imported = importSequence(baselineSource.plantUml);
  let initialXml = imported.xml;
  if (!imported.xml) {
    $('#import-warnings').hidden = false;
    $('#import-warnings').textContent = '未导入结构：' + imported.unsupported.map(item => `第 ${item.line} 行 ${item.source}`).join('；') + '。为避免静默丢图，本原型不启动编辑器。';
    $('#launch-editor').disabled = true;
    $('#sync-current').disabled = true;
    $('#download-xml').disabled = true;
    $('#copy-context').disabled = true;
    $('#download-context').disabled = true;
    return;
  }
  let savedRevision = 0;
  let savedPlantUml = baselineSource.plantUml;
  let savedDrawio = null;

  const state = {
    phase: 'idle', baselineXml: initialXml, currentXml: initialXml, savedXml: initialXml,
    baselineCells: null, currentCells: null, lastPatch: null, checksum: null,
    pendingExport: null, loadTimer: null, events: []
  };
  const stripHtml = value => {
    const template = document.createElement('template');
    template.innerHTML = String(value || '').replace(/<br\s*\/?>/gi, '\n');
    return template.content.textContent.trim();
  };

  // Pure data mapping: stable draw.io cell ids become reviewable node/edge facts.
  const readCells = xml => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('draw.io 返回了无法解析的 XML');
    const diagram = doc.querySelector('diagram');
    if (diagram && !diagram.querySelector('mxGraphModel')) throw new Error('暂不支持压缩的 mxfile/diagram 回包；请导出未压缩 draw.io XML');
    const cells = new Map();
    doc.querySelectorAll('mxCell, object, UserObject').forEach(element => {
      const cell = element.matches('mxCell') ? element : element.querySelector(':scope > mxCell');
      if (!cell) return;
      const id = element.getAttribute('id');
      if (!id || id === '0' || id === '1') return;
      const geometry = cell.querySelector(':scope > mxGeometry');
      const x = geometry?.getAttribute('x'), y = geometry?.getAttribute('y');
      const width = Number(geometry?.getAttribute('width')), height = Number(geometry?.getAttribute('height'));
      cells.set(id, {
        id, kind: cell.getAttribute('edge') === '1' ? 'edge' : cell.getAttribute('vertex') === '1' ? 'node' : 'other',
        label: stripHtml(element.getAttribute('value')), source: cell.getAttribute('source') || null,
        target: cell.getAttribute('target') || null, parent: cell.getAttribute('parent') || null,
        position: x !== null && y !== null ? { x: Number(x), y: Number(y) } : null,
        width: Number.isFinite(width) ? width : null, height: Number.isFinite(height) ? height : null,
        style: cell.getAttribute('style') || ''
      });
    });
    return cells;
  };
  const semanticDiff = (before, after) => {
    const changes = [];
    before.forEach((old, id) => {
      const next = after.get(id);
      if (!next) changes.push({ op: 'removed', id, kind: old.kind, label: old.label });
      else {
        const changed = {};
        ['kind', 'label', 'source', 'target', 'parent', 'style'].forEach(key => { if (old[key] !== next[key]) changed[key] = { from: old[key], to: next[key] }; });
        if (JSON.stringify(old.position) !== JSON.stringify(next.position)) changed.position = { from: old.position, to: next.position };
        if (Object.keys(changed).length) changes.push({ op: 'updated', id, kind: next.kind, label: next.label, changed });
      }
    });
    after.forEach((next, id) => { if (!before.has(id)) changes.push({ op: 'added', id, kind: next.kind, label: next.label, source: next.source, target: next.target }); });
    const added = new Set(changes.filter(change => change.op === 'added').map(change => change.id));
    const isLifeline = cell => cell?.kind === 'node' && cell.parent === '1' && !cell.label && /dashed=1/.test(cell.style) && cell.width <= 4 && cell.height >= 100 && cell.position;
    const layoutCells = new Set();
    const result = changes.filter(change => change.kind !== 'node' || !isLifeline((change.op === 'removed' ? before : after).get(change.id)) || !added.has(change.id)).map(change => {
      const beforeCell = before.get(change.id), afterCell = after.get(change.id);
      if (change.kind === 'edge') return { ...change, source: afterCell?.source ?? beforeCell?.source ?? null, target: afterCell?.target ?? beforeCell?.target ?? null };
      if (change.op !== 'added' || change.kind !== 'node' || !afterCell.label || afterCell.parent !== '1' || !afterCell.position || !afterCell.width) return change;
      const center = afterCell.position.x + afterCell.width / 2;
      const candidates = [...after.values()].filter(cell => added.has(cell.id) && isLifeline(cell)).map(cell => ({ cell, distance: Math.abs(cell.position.x + cell.width / 2 - center) })).filter(item => item.distance <= 20).sort((a, b) => a.distance - b.distance);
      if (candidates.length !== 1) return change;
      const lifeline = candidates[0].cell;
      const ports = [...after.values()].filter(cell => added.has(cell.id) && cell.kind === 'node' && cell.parent === lifeline.id && /ellipse/.test(cell.style));
      layoutCells.add(lifeline.id);
      ports.forEach(port => layoutCells.add(port.id));
      return { ...change, kind: 'participant-candidate', candidateRole: 'inferred', layoutCellIds: [lifeline.id, ...ports.map(port => port.id)] };
    }).filter(change => !layoutCells.has(change.id));
    result.layoutCells = [...layoutCells];
    return result;
  };
  // Deliberately linear: positional XML line comparison, not an LCS or minimal patch.
  const lineDiff = (before, after) => {
    const a = before.replace(/></g, '>\n<').split('\n'), b = after.replace(/></g, '>\n<').split('\n');
    const lines = ['逐行位置比较；删除与新增分开显示，不是最小编辑补丁。'];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] === b[i]) lines.push('  ' + (a[i] || ''));
      else {
        if (i < a.length) lines.push('- ' + a[i]);
        if (i < b.length) lines.push('+ ' + b[i]);
      }
    }
    return lines.join('\n');
  };
  const changeSummary = change => {
    const name = change.label || change.id;
    if (change.op === 'added') return `+ 新增${change.kind === 'edge' ? '连线' : '节点'} “${name}”`;
    if (change.op === 'removed') return `− 删除${change.kind === 'edge' ? '连线' : '节点'} “${name}”`;
    const descriptions = { label: '标签', source: '起点', target: '终点', position: '位置', style: '样式', parent: '父级', kind: '类型' };
    return `~ ${name}：` + Object.keys(change.changed).map(key => descriptions[key] || key).join('、');
  };
  const modelContext = changes => JSON.stringify({
    format: 'answer-with-uml/drawio-edit-context/v1', prototype: true, diagramId: baselineSource.diagramId,
    editingModel: 'draw.io mxGraph XML', conversion: 'none: PlantUML is a read-only baseline, not regenerated from draw.io',
    comparison: { from: 'drawio-baseline', to: 'persisted-candidate', cellIdentity: 'stable draw.io mxCell/object id' },
    revision: savedRevision, drawioStatus: savedDrawio?.status || null,
    baseline: { plantUml: savedPlantUml, drawioXml: state.baselineXml },
    current: { drawioXml: state.savedXml },
    changes, editorDiffSync: state.phase === 'dirty' && state.lastPatch ? { status: 'unsaved-diagnostic', patch: state.lastPatch, checksum: state.checksum } : null,
    instruction: 'Review changes by cell id. Do not infer that baseline PlantUML has been updated. Propose either a revised PlantUML source or further draw.io edits, explicitly identifying the target model.'
  }, null, 2);

  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const toast = message => { const element = $('#prototype-toast'); element.textContent = message; element.hidden = false; setTimeout(() => { element.hidden = true; }, 3200); };
  const setStatus = (phase, message) => {
    state.phase = phase;
    $('#editor-status').dataset.state = phase;
    $('#editor-status-text').textContent = message;
    $('#sync-current').disabled = !['ready', 'dirty', 'save-error'].includes(phase);
    const exportsDisabled = ['dirty', 'saving', 'exporting', 'loading', 'save-error'].includes(phase);
    $('#copy-context').disabled = $('#download-context').disabled = $('#download-xml').disabled = exportsDisabled;
  };
  const logEvent = (name, detail) => {
    state.events.unshift({ name, detail: detail || '', time: new Date().toLocaleTimeString('zh-CN', { hour12: false }) });
    state.events.length = Math.min(state.events.length, 6);
    $('#event-log').innerHTML = state.events.map(event => `<li><code>${escape(event.name)}</code><span>${escape(event.detail)}</span><time>${escape(event.time)}</time></li>`).join('');
  };
  const renderDiff = () => {
    const changes = semanticDiff(state.baselineCells, state.currentCells);
    $('#change-count').textContent = state.phase === 'saving' ? '候选已导出，正在保存到本机' : state.phase === 'save-error' ? '候选未落盘；可重试保存' : changes.length ? `已保存候选：${changes.length} 项变化` : '已保存候选：与基线一致';
    $('#change-list').innerHTML = changes.length ? changes.map(change => `<li class="change ${change.op}"><code>${escape(change.id)}</code> ${escape(changeSummary(change))}</li>`).join('') : '<li class="empty">尚未产生差异。请在画布中修改标签、移动节点或增删连线，再点击编辑器右上方 Save。</li>';
    $('#context-output').value = modelContext(changes);
    $('#xml-diff').textContent = lineDiff(state.baselineXml, state.currentXml);
    setStatus(state.phase, $('#editor-status-text').textContent);
    return changes;
  };
  const setCurrent = xml => {
    state.currentXml = xml;
    state.currentCells = readCells(xml);
    $('#xml-diff').textContent = lineDiff(state.baselineXml, xml);
    return semanticDiff(state.baselineCells, state.currentCells);
  };
  const saveVersion = async (xml, sourceEvent) => {
    if (!xml) {
      setStatus('dirty', `${sourceEvent} 回包缺少 XML · 已保留上一次同步版本`);
      logEvent(`${sourceEvent}-error`, '缺少 XML，没有伪造同步');
      return;
    }
    try { setCurrent(xml); }
    catch (error) {
      setStatus('dirty', `无法同步：${error.message} · 已保留上一次同步版本`);
      logEvent(`${sourceEvent}-error`, error.message);
      return;
    }
    state.savedXml = xml;
    setStatus('saving', '候选已导出 · 正在保存到本机');
    const changes = renderDiff();
    const unmapped = changes.filter(change => change.kind === 'edge' && (!change.source || !change.target || (change.op === 'updated' && (change.changed.source || change.changed.target))));
    $('#unsaved-note').hidden = true;
    logEvent(sourceEvent, changes.length ? `真实 XML 已导出，${changes.length} 项语义变化；等待落盘` : '真实 XML 已导出，无差异；等待落盘');
    try {
      await persistCandidate(changes, unmapped);
      state.lastPatch = null;
      state.checksum = null;
      setStatus('ready', changes.length ? `已保存候选 · ${changes.length} 项变化` : '已保存候选 · 与基线一致');
      renderDiff();
    } catch (error) {
      setStatus('save-error', `XML 已导出但未落盘：${error.message} · 点击导出重试保存`);
      renderDiff();
      toast(error.message);
    }
  };
  const markDirty = (xml, patch, checksum) => {
    state.lastPatch = patch || null;
    state.checksum = checksum || null;
    setStatus('dirty', '画布有未同步修改 · Save 或导出以更新差异');
    $('#unsaved-note').hidden = false;
    if (!xml) {
      logEvent('autosave', `收到官方 patch${checksum ? ' · ' + String(checksum).slice(0, 12) : ''}；无 XML，保留上次同步差异`);
      return;
    }
    try {
      const canvasCells = readCells(xml);
      const canvasChanges = semanticDiff(state.baselineCells, canvasCells);
      $('#change-count').textContent = `画布有 ${canvasChanges.length} 项未同步变化；下方仍是上次已同步版本`;
      logEvent('autosave', `收到 XML + patch + checksum；未同步画布有 ${canvasChanges.length} 项变化`);
    } catch (error) {
      logEvent('autosave-error', error.message + '；保留上次同步差异');
    }
  };
  const persistCandidate = async (changes, unmappedChanges) => {
    const response = await fetch(`/api/documents/main/diagrams/${encodeURIComponent(baselineSource.diagramId)}/revisions`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'drawio-candidate', parentRevision: savedRevision, xml: state.savedXml, semanticDiff: changes, unmappedChanges })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '候选修订保存失败');
    savedRevision = data.current.revision;
    savedDrawio = data.current.drawio;
    document.querySelector(`[data-source-status="${baselineSource.diagramId}"]`).textContent = `draw.io 候选 r${savedRevision} · PlantUML 未自动更新`;
    toast(`候选修订 ${savedRevision} 已保存；PlantUML 未自动转换`);
  };
  const send = message => $('#drawio-frame').contentWindow.postMessage(JSON.stringify(message), EDITOR_ORIGIN);
  const startEditor = () => {
    clearTimeout(state.loadTimer);
    setStatus('loading', '正在连接官方 draw.io 编辑器…');
    $('#editor-launch').hidden = true;
    $('#editor-error').hidden = true;
    $('#drawio-frame').hidden = false;
    $('#drawio-frame').src = EDITOR_URL;
    state.loadTimer = setTimeout(() => {
      if (state.phase === 'loading') {
        setStatus('error', '编辑器连接超时。请检查网络与 embed.diagrams.net 的可访问性后重试。');
        $('#editor-error').hidden = false;
        $('#editor-launch').hidden = false;
        $('#drawio-frame').hidden = true;
        logEvent('timeout', '未收到 init；没有伪造保存或差异');
      }
    }, 25000);
  };
  const exportCurrent = () => {
    if (state.phase === 'save-error') {
      saveVersion(state.savedXml, 'retry-save');
      return;
    }
    if (!['ready', 'dirty'].includes(state.phase)) return;
    setStatus('exporting', '正在从编辑器导出当前 XML…');
    send({ action: 'export', format: 'xml' });
    clearTimeout(state.pendingExport);
    state.pendingExport = setTimeout(() => {
      if (state.phase === 'exporting') { setStatus('dirty', '导出超时 · 保留上一次同步版本，请重试'); $('#unsaved-note').hidden = false; logEvent('export-timeout', '没有使用旧内容伪造同步'); }
    }, 15000);
  };

  window.addEventListener('message', event => {
    if (event.origin !== EDITOR_ORIGIN || event.source !== $('#drawio-frame').contentWindow || typeof event.data !== 'string') return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.event === 'init') {
      clearTimeout(state.loadTimer);
      send({ action: 'load', xml: state.savedXml, autosave: 1, diffSync: true, fit: 1, maxFitScale: 1, title: baselineSource.diagramId + ' · PROTOTYPE', noSaveBtn: 0, noExitBtn: 1 });
      logEvent('init', '来源和 iframe 已校验；发送 load + autosave + diffSync');
    } else if (message.event === 'load') {
      clearTimeout(state.loadTimer);
      state.checksum = message.checksum || null;
      state.lastPatch = null;
      setStatus('ready', '编辑器已就绪 · 尚未修改');
      logEvent('load', `官方画布已加载${message.checksum ? ' · checksum ' + String(message.checksum).slice(0, 12) : ''}`);
    } else if (message.event === 'autosave') {
      markDirty(message.xml, message.patch, message.checksum);
    } else if (message.event === 'save') {
      clearTimeout(state.pendingExport);
      saveVersion(message.xml, 'save');
    } else if (message.event === 'export' && message.format === 'xml') {
      clearTimeout(state.pendingExport);
      saveVersion(message.xml, 'export');
    } else if (message.event === 'exit') {
      setStatus('dirty', '画布已退出；未保存的编辑不会进入当前版本');
      logEvent('exit', `modified=${message.modified}`);
    }
  });

  const download = (name, text, type) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    const text = $('#context-output').value;
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.append(area); area.focus(); area.select(); const copied = document.execCommand('copy'); area.remove();
      if (!copied) { toast('浏览器拒绝剪贴板访问；请在文本框中全选复制'); return; }
    }
    toast('结构化变更上下文已复制，可粘贴给大模型'); logEvent('context-copy', '复制的是当前已同步版本');
  };
  $('#launch-editor').addEventListener('click', startEditor);
  $('#retry-editor').addEventListener('click', startEditor);
  $('#sync-current').addEventListener('click', exportCurrent);
  $('#copy-context').addEventListener('click', copy);
  $('#download-context').addEventListener('click', () => { download(baselineSource.diagramId + '-edit-context.json', $('#context-output').value, 'application/json'); logEvent('context-download', '下载当前已同步版本'); });
  $('#download-xml').addEventListener('click', () => download(baselineSource.diagramId + '-current.drawio', state.savedXml, 'application/xml'));
  document.querySelectorAll('[data-diff-tab]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-diff-tab]').forEach(tab => tab.setAttribute('aria-selected', String(tab === button)));
    $('#semantic-panel').hidden = button.dataset.diffTab !== 'semantic';
    $('#xml-panel').hidden = button.dataset.diffTab !== 'xml';
  }));

  window.UMLPrototypeDrawio = { semanticDiff, readCells, importSequence };
  state.baselineCells = readCells(initialXml);
  state.currentCells = state.baselineCells;
  renderDiff();
  setStatus('idle', '未启动 · 原始 UML 仍可离线阅读');
  const recover = async () => {
    $('#launch-editor').disabled = true;
    setStatus('loading', '正在读取当前 PlantUML 与 draw.io 候选…');
    try {
      const response = await fetch(`/api/documents/main/diagrams/${encodeURIComponent(baselineSource.diagramId)}`);
      const data = await response.json();
      if (!response.ok || !data.current) throw new Error(data.error || '无法读取当前版本');
      savedRevision = data.current.revision;
      savedPlantUml = data.current.plantUml;
      savedDrawio = data.current.drawio;
      $('#baseline-plantuml').textContent = savedPlantUml;
      imported = importSequence(savedPlantUml);
      if (!imported.xml) {
        $('#import-warnings').hidden = false;
        $('#import-warnings').textContent = '当前 PlantUML 未完整导入支持子集：' + imported.unsupported.map(item => `第 ${item.line} 行 ${item.source}`).join('；');
        setStatus('error', '当前图源不支持 draw.io；PlantUML 编辑仍可用');
        $('#download-xml').disabled = true;
        return;
      }
      initialXml = imported.xml;
      state.baselineXml = initialXml;
      state.savedXml = savedDrawio?.status === 'current' && savedDrawio.xml ? savedDrawio.xml : initialXml;
      state.currentXml = state.savedXml;
      state.lastPatch = null;
      state.checksum = null;
      state.baselineCells = readCells(initialXml);
      state.currentCells = readCells(state.currentXml);
      if (savedDrawio?.status !== 'current') {
        $('#drawio-frame').hidden = true;
        $('#drawio-frame').removeAttribute('src');
        $('#editor-launch').hidden = false;
        $('#editor-error').hidden = true;
      }
      $('#baseline-preview').replaceChildren($(`svg[data-diagram-id="${baselineSource.diagramId}"]`).cloneNode(true));
      renderDiff();
      if (savedDrawio?.status === 'current') {
        setStatus('idle', `已恢复 draw.io 候选 r${savedDrawio.revision} · PlantUML 未自动更新`);
        document.querySelector(`[data-source-status="${baselineSource.diagramId}"]`).textContent = `draw.io 候选 r${savedDrawio.revision} · PlantUML 未自动更新`;
      } else if (savedDrawio?.status === 'stale') {
        setStatus('idle', '旧 draw.io 候选已过期 · 启动时使用当前 PlantUML 重建');
      } else setStatus('idle', `已读取 PlantUML revision ${savedRevision} · 可启动编辑`);
      $('#launch-editor').disabled = false;
    } catch (error) {
      setStatus('error', `恢复失败：${error.message}`);
      $('#import-warnings').hidden = false;
      $('#import-warnings').textContent = error.message;
    }
  };
  $('#launch-editor').disabled = true;
  document.addEventListener('prototype-source-saved', event => {
    if (event.detail?.diagramId === baselineSource.diagramId) recover();
  });
  recover();
})();
