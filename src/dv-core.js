/* Derail Valley save unlocker - core logic.
 * Works in browser (window.DVCore) and Node (module.exports).
 * 100% client-side: .NET PasswordDeriveBytes + AES-256-CBC replicated with Web Crypto.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else root.DVCore = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const IV_TEXT = 'pemgail9uzpgzl88';
  const SAVE_PASS = 'WeDidntSecureThisVeryWell!!1';
  const te = new TextEncoder();
  const td = new TextDecoder();

  const GENERAL = ['TrainDriver','DE2','DE6','SH282','S060','DH4','DM3','ManualService','ConcurrentJobs1','ConcurrentJobs2','MultipleUnit','Dispatcher1','MuseumCitySouth'];
  const JOBS = ['Basic','Hazmat1','Hazmat2','Hazmat3','Military1','Military2','Military3','FreightHaul','Shunting','LogisticalHaul','TrainLength1','TrainLength2','Fragile'];
  const GARAGES = ['Bob','Caboose','DE6_Slug','DM1U','MuseumFlatbedShort','DE2Relic','DE6Relic','DH4Relic','DM3Relic','S282Relic','S060Relic'];
  const ITEMS = ['Key','KeyCaboose','KeyDE6Slug','KeyDM1U'];

  function concat(...arrays) {
    const len = arrays.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(len);
    let off = 0;
    for (const a of arrays) { out.set(a, off); off += a.length; }
    return out;
  }

  async function sha1(data) {
    return new Uint8Array(await crypto.subtle.digest('SHA-1', data));
  }

  // .NET PasswordDeriveBytes(password, salt=null).GetBytes(cb) - SHA1, 100 iterations, null salt.
  async function passwordDeriveBytes(passUtf8, cb, salt, iterations) {
    salt = salt || null;
    iterations = iterations || 100;
    let base = await sha1(salt ? concat(passUtf8, salt) : passUtf8);
    for (let i = 1; i < iterations - 1; i++) base = await sha1(base);
    const out = new Uint8Array(cb);
    let ib = 0, prefix = 0;
    while (ib < cb) {
      const input = prefix === 0 ? base : concat(te.encode(String(prefix)), base);
      const h = await sha1(input);
      const n = Math.min(20, cb - ib);
      out.set(h.subarray(0, n), ib);
      ib += n;
      prefix++;
    }
    return out;
  }

  async function deriveKey(passString) {
    return passwordDeriveBytes(te.encode(passString), 32, null, 100);
  }

  const IV = te.encode(IV_TEXT);

  async function aesKey(keyBytes) {
    return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
  }

  async function decryptBytes(cipher, keyBytes) {
    const key = await aesKey(keyBytes);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: IV }, key, cipher));
  }

  async function encryptBytes(plain, keyBytes) {
    const key = await aesKey(keyBytes);
    return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: IV }, key, plain));
  }

  function b64encode(bytes) {
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  }

  function b64decode(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ---------- PAKY container ----------

  function parsePaky(data) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (td.decode(data.subarray(0, 4)) !== 'PAKY') throw new Error('Not a PAKY file (bad magic)');
    let off = 5;
    let appMagic = '';
    while (data[off] !== 0) { appMagic += String.fromCharCode(data[off]); off++; }
    off++;
    const pkgVersion = data[off]; off += 2;
    const appVersion = data[off]; off += 2;
    const count = dv.getInt32(off, true); off += 4;
    const chunks = [];
    for (let i = 0; i < count; i++) {
      const type = dv.getInt32(off, true); off += 4;
      const start = Number(dv.getBigInt64(off, true)); off += 8;
      const end = Number(dv.getBigInt64(off, true)); off += 8;
      chunks.push({ type, start, end, data: data.slice(start, end) });
    }
    return { appMagic, pkgVersion, appVersion, chunks };
  }

  function packPaky(chunks, appMagic, appVersion) {
    const magic = te.encode('PAKY');
    const am = te.encode(appMagic);
    const count = chunks.length;
    let headerLen = magic.length + 1 + am.length + 1 + 1 + 1 + 1 + 1 + 4 + count * 20 + 1;
    const total = headerLen + chunks.reduce((a, c) => a + c.data.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    let off = 0;
    out.set(magic, off); off += magic.length;
    out[off++] = 0;
    out.set(am, off); off += am.length;
    out[off++] = 0;
    out[off++] = 1; out[off++] = 0;          // package version 1
    out[off++] = appVersion; out[off++] = 0; // app version
    dv.setInt32(off, count, true); off += 4;
    let pos = headerLen;
    for (const c of chunks) {
      dv.setInt32(off, c.type, true); off += 4;
      dv.setBigInt64(off, BigInt(pos), true); off += 8;
      dv.setBigInt64(off, BigInt(pos + c.data.length), true); off += 8;
      pos += c.data.length;
    }
    out[off++] = 0;
    for (const c of chunks) { out.set(c.data, off); off += c.data.length; }
    return out;
  }

  // ---------- patching ----------

  function arrJson(ids) {
    return '[' + ids.map(i => JSON.stringify(i)).join(',') + ']';
  }

  function union(existing, add) {
    const set = new Set(existing || []);
    for (const x of add) set.add(x);
    return [...set];
  }

  function replaceArray(json, key, valueArr) {
    const re = new RegExp('"' + key + '"\\s*:\\s*\\[[^\\]]*\\]');
    const repl = '"' + key + '":' + arrJson(valueArr);
    if (re.test(json)) return json.replace(re, repl);
    return null; // key absent
  }

  function getArray(json, key) {
    const m = json.match(new RegExp('"' + key + '"\\s*:\\s*(\\[[^\\]]*\\])'));
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }

  function patchSaveJson(json) {
    const before = {
      Licenses_General: getArray(json, 'Licenses_General') || [],
      Licenses_Jobs: getArray(json, 'Licenses_Jobs') || [],
      Garages: getArray(json, 'Garages') || [],
      Unlocked_items: getArray(json, 'Unlocked_items') || [],
    };
    let out = replaceArray(json, 'Licenses_General', GENERAL);
    if (out === null) throw new Error('save JSON has no Licenses_General array - not a Derail Valley save?');
    out = replaceArray(out, 'Licenses_Jobs', JOBS);
    out = replaceArray(out, 'Garages', GARAGES);
    const items = union(before.Unlocked_items, ITEMS);
    if (/"Unlocked_items"/.test(out)) {
      out = replaceArray(out, 'Unlocked_items', items);
    } else {
      // key absent: insert right after the Garages array
      out = out.replace(/("Garages":\[[^\]]*\])/, '$1,"Unlocked_items":' + arrJson(items));
    }
    return {
      json: out,
      added: {
        Licenses_General: GENERAL.filter(x => !before.Licenses_General.includes(x)),
        Licenses_Jobs: JOBS.filter(x => !before.Licenses_Jobs.includes(x)),
        Garages: GARAGES.filter(x => !before.Garages.includes(x)),
        Unlocked_items: ITEMS.filter(x => !before.Unlocked_items.includes(x)),
      },
    };
  }

  // Patch a .save file. Returns { bytes, report }.
  async function patchSaveFile(bytes) {
    const pak = parsePaky(bytes);
    const main = pak.chunks.find(c => c.type === 1);
    if (!main) throw new Error('PAKY package has no main data chunk (type 1)');
    const key = await deriveKey(SAVE_PASS);
    let plain;
    try {
      plain = await decryptBytes(main.data, key);
    } catch (e) {
      throw new Error('could not decrypt main chunk (not a current-version DV save?)');
    }
    const json = td.decode(plain);
    let parsed;
    try { parsed = JSON.parse(json); } catch (e) { throw new Error('decrypted chunk is not JSON'); }
    const patched = patchSaveJson(json);
    main.data = await encryptBytes(te.encode(patched.json), key);
    const outBytes = packPaky(pak.chunks, pak.appMagic, pak.appVersion);
    // verify
    const chk = parsePaky(outBytes);
    const vjson = td.decode(await decryptBytes(chk.chunks.find(c => c.type === 1).data, key));
    const ok = GENERAL.every(x => (getArray(vjson, 'Licenses_General') || []).includes(x))
      && JOBS.every(x => (getArray(vjson, 'Licenses_Jobs') || []).includes(x))
      && GARAGES.every(x => (getArray(vjson, 'Garages') || []).includes(x));
    if (!ok) throw new Error('verification failed after repack');
    return {
      bytes: outBytes,
      report: {
        kind: 'save',
        gameMode: parsed.Game_mode || null,
        total: { licenses: GENERAL.length, jobLicenses: JOBS.length, garages: GARAGES.length, items: ITEMS.length },
        added: patched.added,
        verified: true,
      },
    };
  }

  // Patch userData.json. Returns { bytes, report }.
  async function patchUserDataFile(bytes) {
    const obj = JSON.parse(td.decode(bytes));
    if (!obj.Signature) throw new Error('userData.json has no Signature field');
    const key = await deriveKey(obj.Signature + '_salty');
    obj.GameData = obj.GameData || {};
    let prog = null;
    if (obj.GameData.Progression_state) {
      try {
        prog = JSON.parse(td.decode(await decryptBytes(b64decode(obj.GameData.Progression_state), key)));
      } catch (e) { prog = null; }
    }
    prog = prog || {};
    prog.Unlocked_general_licenses = union(prog.Unlocked_general_licenses, GENERAL);
    prog.Unlocked_job_licenses = union(prog.Unlocked_job_licenses, JOBS);
    prog.Unlocked_garages = union(prog.Unlocked_garages, GARAGES);
    prog.Unlocked_items = union(prog.Unlocked_items, ITEMS);
    obj.GameData.Progression_state = b64encode(await encryptBytes(te.encode(JSON.stringify(prog)), key));
    const outBytes = te.encode(JSON.stringify(obj, null, 2));
    // verify
    const chk = JSON.parse(td.decode(outBytes));
    const vprog = JSON.parse(td.decode(await decryptBytes(b64decode(chk.GameData.Progression_state), key)));
    const ok = GENERAL.every(x => vprog.Unlocked_general_licenses.includes(x))
      && GARAGES.every(x => vprog.Unlocked_garages.includes(x))
      && ITEMS.every(x => vprog.Unlocked_items.includes(x));
    if (!ok) throw new Error('verification failed for Progression_state');
    return {
      bytes: outBytes,
      report: {
        kind: 'userData',
        user: obj.Name || null,
        total: { licenses: GENERAL.length, jobLicenses: JOBS.length, garages: GARAGES.length, items: ITEMS.length },
        verified: true,
      },
    };
  }

  // Classify and patch one uploaded file. name = file name, relPath = path inside Users folder if known.
  async function processFile(name, relPath, bytes) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.save')) {
      const r = await patchSaveFile(bytes);
      return { name, relPath: relPath || name, ...r, outName: name };
    }
    if (lower === 'userdata.json' || lower.endsWith('/userdata.json')) {
      const r = await patchUserDataFile(bytes);
      return { name, relPath: relPath || name, ...r, outName: 'userData.json' };
    }
    throw new Error('unsupported file type (want *.save or userData.json from the current game version)');
  }

  // ---------- minimal store-only ZIP writer ----------

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(data) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function dosDateTime(d) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = (((d.getFullYear() - 1980) & 0x7F) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
  }

  function makeZip(entries) {
    // entries: [{name, data:Uint8Array}]
    const parts = [];
    const central = [];
    let offset = 0;
    const now = dosDateTime(new Date());
    for (const e of entries) {
      const nameBytes = te.encode(e.name);
      const crc = crc32(e.data);
      const local = new Uint8Array(30 + nameBytes.length + e.data.length);
      const dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true); // UTF-8 flag
      dv.setUint16(8, 0, true);      // store
      dv.setUint16(10, now.time, true);
      dv.setUint16(12, now.date, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, e.data.length, true);
      dv.setUint32(22, e.data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      local.set(e.data, 30 + nameBytes.length);
      parts.push(local);

      const cen = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, now.time, true);
      cv.setUint16(14, now.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, e.data.length, true);
      cv.setUint32(24, e.data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cen.set(nameBytes, 46);
      central.push(cen);

      offset += local.length;
    }
    const cdSize = central.reduce((a, c) => a + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return concat(...parts, ...central, eocd);
  }

  return {
    GENERAL, JOBS, GARAGES, ITEMS,
    SAVE_PASS, IV_TEXT,
    te, td, concat,
    passwordDeriveBytes, deriveKey, decryptBytes, encryptBytes,
    b64encode, b64decode,
    parsePaky, packPaky,
    patchSaveFile, patchUserDataFile, processFile,
    makeZip, crc32,
  };
});
