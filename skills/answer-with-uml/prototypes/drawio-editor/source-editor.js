(() => {
  'use strict';
  const manifest = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(document.querySelector('#uml-document').textContent), c => c.charCodeAt(0))));
  const revisions = new Map();
  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const toast = message => { const element = document.querySelector('#prototype-toast'); element.textContent = message; element.hidden = false; setTimeout(() => { element.hidden = true; }, 3000); };

  // Per-diagram source editing shares the existing stable figure/diagram ID seam.
  manifest.diagrams.forEach(diagram => {
    const figure = document.querySelector(`figure[data-diagram="${diagram.id}"]`);
    if (!figure) return;
    const status = document.createElement('span');
    status.className = 'source-revision';
    status.dataset.sourceStatus = diagram.id;
    status.textContent = '读取当前 revision…';
    const edit = document.createElement('button');
    edit.className = 'btn small';
    edit.dataset.editUml = diagram.id;
    edit.textContent = '编辑 UML';
    figure.querySelector('.tools').append(edit, status);
    fetch(`/api/documents/main/diagrams/${encodeURIComponent(diagram.id)}`).then(response => response.json()).then(data => {
      if (!data.current) return;
      revisions.set(diagram.id, data.current.revision);
      status.textContent = data.current.revision ? `已保存 revision ${data.current.revision}` : '基线 · 未保存修改';
    }).catch(() => { status.textContent = '无法读取 revision · 点击编辑重试'; });
  });

  let openToken = 0;
  let currentOpenId = null;
  const close = () => {
    openToken++;
    currentOpenId = null;
    document.querySelector('#source-editor').hidden = true;
  };
  const open = async id => {
    const token = ++openToken;
    currentOpenId = id;
    const response = await fetch(`/api/documents/main/diagrams/${encodeURIComponent(id)}`);
    const data = await response.json();
    if (token !== openToken || currentOpenId !== id) return;
    if (!response.ok) throw new Error(data.error || '无法读取当前版本');
    document.querySelector('#source-save').disabled = false;
    revisions.set(id, data.current.revision);
    document.querySelector('#source-diagram-id').textContent = id;
    document.querySelector('#source-text').value = data.current.plantUml;
    document.querySelector('#source-revision').textContent = `revision ${data.current.revision}`;
    document.querySelector('#source-error').hidden = true;
    document.querySelector('#source-editor').hidden = false;
    document.querySelector('#source-text').focus();
  };
  document.addEventListener('click', async event => {
    const edit = event.target.closest('[data-edit-uml]');
    if (edit) {
      try { await open(edit.dataset.editUml); }
      catch (error) { toast(error.message); }
    }
    if (event.target.closest('[data-close-source]')) close();
  });
  document.querySelector('#source-save').addEventListener('click', async () => {
    const id = document.querySelector('#source-diagram-id').textContent;
    const token = openToken;
    const parentRevision = revisions.get(id);
    const plantUml = document.querySelector('#source-text').value;
    const status = document.querySelector(`[data-source-status="${id}"]`);
    const button = document.querySelector('#source-save');
    button.disabled = true;
    status.textContent = '正在渲染并保存…';
    try {
      const response = await fetch(`/api/documents/main/diagrams/${encodeURIComponent(id)}/revisions`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parentRevision, plantUml })
      });
      const data = await response.json();
      if (token !== openToken || currentOpenId !== id) {
        if (response.ok) {
          revisions.set(id, data.current.revision);
          document.querySelector(`figure[data-diagram="${id}"] .diagram-viewport`).innerHTML = data.svg;
          document.querySelector(`[data-source-status="${id}"]`).textContent = `已保存 revision ${data.current.revision}`;
        }
        return;
      }
      if (!response.ok) {
        const error = new Error(data.error || '保存失败');
        error.diagnostics = data.diagnostics;
        throw error;
      }
      revisions.set(id, data.current.revision);
      document.querySelector('#source-revision').textContent = `revision ${data.current.revision}`;
      document.querySelector('#source-error').hidden = true;
      const figure = document.querySelector(`figure[data-diagram="${id}"]`);
      figure.querySelector('.diagram-viewport').innerHTML = data.svg;
      figure.dataset.zoom = 'fit';
      figure.dispatchEvent(new Event('prototype-rendered', { bubbles: true }));
      status.textContent = `已保存 revision ${data.current.revision}`;
      toast(`${id} 已保存；模型可读取本机 manifest`);
      document.dispatchEvent(new CustomEvent('prototype-source-saved', { detail: { diagramId: id, revision: data.current.revision } }));
      close();
    } catch (error) {
      const diagnostic = document.querySelector('#source-error');
      const details = Array.isArray(error.diagnostics) ? error.diagnostics.map(item => item.message || item).join('\n') : error.diagnostics;
      diagnostic.textContent = details || error.message;
      diagnostic.hidden = false;
      status.textContent = '保存失败 · 旧预览和磁盘版本未变';
    } finally { if (token === openToken) button.disabled = false; }
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  window.UMLPrototypeSource = { open, revisions, escape };
})();
