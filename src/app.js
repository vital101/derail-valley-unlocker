/* UI wiring for the Derail Valley Save Unlocker. Requires DVCore (inlined above). */
(function () {
  'use strict';
  const C = window.DVCore;

  const drop = document.getElementById('drop');
  const filesInput = document.getElementById('files');
  const folderInput = document.getElementById('folder');
  const pickFiles = document.getElementById('pickFiles');
  const pickFolder = document.getElementById('pickFolder');
  const fileList = document.getElementById('fileList');
  const resultsPanel = document.getElementById('resultsPanel');
  const summary = document.getElementById('summary');
  const sumText = document.getElementById('sumText');
  const dlZip = document.getElementById('dlZip');
  const clearBtn = document.getElementById('clear');

  const results = []; // {name, relPath, status: 'ok'|'done'|'err', detail, bytes, outName, blobUrl}

  pickFiles.addEventListener('click', () => filesInput.click());
  pickFolder.addEventListener('click', () => folderInput.click());
  drop.addEventListener('click', (e) => { if (e.target === drop || e.target.closest('.btns') === null) filesInput.click(); });
  filesInput.addEventListener('change', () => handleFiles([...filesInput.files]));
  folderInput.addEventListener('change', () => handleFiles([...folderInput.files]));

  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => {
    const items = e.dataTransfer.items;
    if (items && items.length && items[0].webkitGetAsEntry) {
      const entries = [...items].map(i => i.webkitGetAsEntry()).filter(Boolean);
      const files = [];
      const walk = (entry, path) => {
        if (entry.isFile) {
          entry.file((f) => {
            Object.defineProperty(f, 'webkitRelativePath', { value: path + f.name });
            files.push(f);
            if (files.length === entries.length) handleFiles(files);
          });
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          const readAll = () => reader.readEntries((batch) => {
            if (!batch.length) return;
            batch.forEach(en => walk(en, path + entry.name + '/'));
            readAll();
          });
          readAll();
        }
      };
      let pending = entries.length;
      entries.forEach(en => walk(en, ''));
      // fallback if async walk didn't collect (count check is unreliable); also handle plain files
      const plain = [...e.dataTransfer.files];
      if (plain.length && !files.length) handleFiles(plain);
    } else {
      handleFiles([...e.dataTransfer.files]);
    }
  });

  async function handleFiles(fileArr) {
    const interesting = fileArr.filter(f => /\.save$/i.test(f.name) || /userdata\.json$/i.test(f.name));
    if (!interesting.length) return;
    for (const f of interesting) await addFile(f);
    render();
  }

  async function addFile(f) {
    const relPath = f.webkitRelativePath || f.name;
    const row = { name: f.name, relPath, status: 'busy', detail: 'processing…', bytes: null };
    results.push(row);
    render();
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const r = await C.processFile(f.name, relPath, bytes);
      row.status = 'ok';
      row.bytes = r.bytes;
      row.outName = r.outName;
      const a = r.report.added;
      const addedBits = [];
      if (a && a.Licenses_General && a.Licenses_General.length) addedBits.push('licenses +' + a.Licenses_General.join(','));
      if (a && a.Licenses_Jobs && a.Licenses_Jobs.length) addedBits.push('job licenses +' + a.Licenses_Jobs.join(','));
      if (a && a.Garages && a.Garages.length) addedBits.push('garages +' + a.Garages.join(','));
      if (a && a.Unlocked_items && a.Unlocked_items.length) addedBits.push('items +' + a.Unlocked_items.join(','));
      const mode = r.report.gameMode ? ' (' + r.report.gameMode + ')' : '';
      row.detail = (addedBits.length ? addedBits.join(' · ') : 'already fully unlocked') + mode + ' — verified';
      if (!addedBits.length) row.status = 'done';
      const blob = new Blob([r.bytes], { type: 'application/octet-stream' });
      row.blobUrl = URL.createObjectURL(blob);
    } catch (e) {
      row.status = 'err';
      row.detail = e.message;
    }
    render();
  }

  function render() {
    fileList.innerHTML = '';
    for (const r of results) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.textContent = r.relPath;
      tdName.title = r.name;
      const tdStatus = document.createElement('td');
      const chip = document.createElement('span');
      chip.className = 'chip ' + (r.status === 'ok' ? 'ok' : r.status === 'done' ? 'done' : r.status === 'err' ? 'err' : 'busy');
      chip.textContent = r.status === 'ok' ? 'Patched' : r.status === 'done' ? 'Already unlocked' : r.status === 'err' ? 'Error' : 'Working…';
      tdStatus.appendChild(chip);
      const tdDetail = document.createElement('td');
      tdDetail.className = 'detail';
      tdDetail.textContent = r.detail;
      const tdDl = document.createElement('td');
      if (r.blobUrl) {
        const a = document.createElement('a');
        a.className = 'dl';
        a.href = r.blobUrl;
        a.download = r.outName || r.name;
        a.textContent = 'Download';
        tdDl.appendChild(a);
      }
      tr.appendChild(tdName); tr.appendChild(tdStatus); tr.appendChild(tdDetail); tr.appendChild(tdDl);
      fileList.appendChild(tr);
    }
    resultsPanel.classList.toggle('hidden', results.length === 0);
    const okCount = results.filter(r => r.status === 'ok' || r.status === 'done').length;
    const errCount = results.filter(r => r.status === 'err').length;
    summary.style.display = results.length ? 'flex' : 'none';
    sumText.textContent = results.length + ' file(s): ' + okCount + ' patched/ready' + (errCount ? ', ' + errCount + ' failed' : '');
    dlZip.disabled = okCount === 0;
  }

  dlZip.addEventListener('click', () => {
    const entries = results.filter(r => r.bytes).map(r => ({ name: r.relPath, data: r.bytes }));
    if (!entries.length) return;
    const zip = C.makeZip(entries);
    const blob = new Blob([zip], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'derail-valley-unlocked.zip';
    a.click();
  });

  clearBtn.addEventListener('click', () => {
    results.forEach(r => { if (r.blobUrl) URL.revokeObjectURL(r.blobUrl); });
    results.length = 0;
    render();
  });
})();
