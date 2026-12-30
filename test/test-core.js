// Self-contained test suite for src/dv-core.js. No real save files needed:
// synthetic .save / userData.json fixtures are built with the core itself.
// Run: node test/test-core.js   (or: npm test)   — requires Node >= 18.
'use strict';

const fs = require('fs');
const path = require('path');
const C = require(path.join(__dirname, '..', 'src', 'dv-core.js'));

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.error('  FAIL:', msg); }
  else console.log('  ok:', msg);
}

// Reference vectors produced with .NET 8:
//   new PasswordDeriveBytes(pass, salt).GetBytes(cb)   (SHA1, 100 iterations, null salt)
const VECTORS = [
  ['WeDidntSecureThisVeryWell!!1', null, 32, '00420B30C1C6B05160B8B94AC325192064D1744A6892A0008CC72F5756E814C2'],
  ['WeDidntSecureThisVeryWell!!1', null, 20, '00420B30C1C6B05160B8B94AC325192064D1744A'],
  ['WeDidntSecureThisVeryWell!!1', null, 64, '00420B30C1C6B05160B8B94AC325192064D1744A6892A0008CC72F5756E814C2B7E60F38D76DE31C25C6E16AA1660DB45C011889336971D5117AC13D981610A5'],
  ['WeDidntSecureThisVeryWell!!1', null, 1, '00'],
  ['abc', null, 32, '7646CF8E6DC86E1A21E11EFDE0E56DDDBDA2BE2DC4521BAFF62975C4A94F6CEF'],
  ['abc', new Uint8Array([1, 2, 3]), 32, '3F9B7F5B167A6B114F29EC5F13A8086FFD6DC8B5C2F34A51CC670C263429E7C8'],
  ['abc', null, 40, '7646CF8E6DC86E1A21E11EFDE0E56DDDBDA2BE2DC4521BAFF62975C4A94F6CEF39C1EA6232AE77F8'],
  ['', null, 32, 'F22745C7B597DF83087C63BDCD4437A7DA1384505A6ED45E4E84DB55DCC0AEE7'],
];

function hex(bytes) {
  return Buffer.from(bytes).toString('hex').toUpperCase();
}

// Build a synthetic but structurally valid .save file (PAKY container, encrypted chunk 1).
async function makeSyntheticSave() {
  const saveJson = JSON.stringify({
    Version: 8,
    Game_mode: 'FreeRoam',
    World: 'World1',
    Player_money: 10000,
    Licenses_General: ['TrainDriver', 'DE2'],
    Licenses_Jobs: ['FreightHaul'],
    Garages: ['DE2Relic'],
  });
  const key = await C.deriveKey(C.SAVE_PASS);
  const chunk1 = await C.encryptBytes(C.te.encode(saveJson), key);
  const chunks = [
    { type: 2, data: C.te.encode(JSON.stringify({ Timestamp: '2026-01-01T00:00:00', Type: 'Auto', Name: 'test', World: 'World1', GameMode: 'FreeRoam', DataVersion: 1 })) },
    { type: 1, data: chunk1 },
    { type: 3, data: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]) }, // fake thumbnail
    { type: 10, data: C.te.encode('custom-chunk') },
  ];
  return C.packPaky(chunks, 'SAVE', 1);
}

function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65536); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('EOCD not found');
  const count = dv.getUint16(eocd + 10, true);
  let off = Number(dv.getUint32(eocd + 16, true));
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('bad central header sig');
    const crc = dv.getUint32(off + 16, true);
    const size = dv.getUint32(off + 24, true);
    const nameLen = dv.getUint16(off + 28, true);
    const name = C.td.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    const localOff = Number(dv.getUint32(off + 42, true));
    if (dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('bad local header sig');
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const data = bytes.slice(dataStart, dataStart + size);
    out.push({ name, crc, size, data });
    off += 46 + nameLen;
  }
  return out;
}

async function main() {
  console.log('1) PasswordDeriveBytes matches .NET reference vectors');
  for (const [pass, salt, cb, expect] of VECTORS) {
    const got = hex(await C.passwordDeriveBytes(C.te.encode(pass), cb, salt));
    assert(got === expect, `pass=${JSON.stringify(pass)} cb=${cb}`);
  }

  console.log('2) patch synthetic .save');
  const saveBytes = await makeSyntheticSave();
  const origPak = C.parsePaky(saveBytes);
  const r1 = await C.processFile('00000_test.save', 'Saves/00000_test.save', saveBytes);
  assert(r1.report.verified === true, 'patched save verified');
  assert(r1.report.added.Licenses_General.join(',') === 'DE6,SH282,S060,DH4,DM3,ManualService,ConcurrentJobs1,ConcurrentJobs2,MultipleUnit,Dispatcher1,MuseumCitySouth', 'added general licenses reported');
  const outPak = C.parsePaky(r1.bytes);
  assert(outPak.appMagic === 'SAVE', 'app magic preserved');
  const key = await C.deriveKey(C.SAVE_PASS);
  const outJson = JSON.parse(C.td.decode(await C.decryptBytes(outPak.chunks.find(c => c.type === 1).data, key)));
  assert(JSON.stringify(outJson.Licenses_General) === JSON.stringify(C.GENERAL), 'Licenses_General complete');
  assert(JSON.stringify(outJson.Licenses_Jobs) === JSON.stringify(C.JOBS), 'Licenses_Jobs complete');
  assert(JSON.stringify(outJson.Garages) === JSON.stringify(C.GARAGES), 'Garages complete');
  assert(JSON.stringify(outJson.Unlocked_items) === JSON.stringify(C.ITEMS), 'Unlocked_items inserted');
  assert(outJson.Player_money === 10000 && outJson.Game_mode === 'FreeRoam', 'other save fields untouched');
  for (const t of [2, 3, 10]) {
    const a = origPak.chunks.find(c => c.type === t).data;
    const b = outPak.chunks.find(c => c.type === t).data;
    assert(Buffer.from(a).equals(Buffer.from(b)), 'chunk type ' + t + ' bytes unchanged');
  }

  console.log('3) idempotency (patch the patched output)');
  const r2 = await C.processFile('00000_test.save', null, r1.bytes);
  const addedCount = Object.values(r2.report.added).flat().length;
  assert(addedCount === 0, 'second run adds nothing');

  console.log('4) patch userData.json without Progression_state');
  const sig = 'TestSignature123456789012345678';
  const ud = { selectedSessionUID: { Career: 0, FreeRoam: 0 }, Name: 'testuser', Signature: sig, GameData: { DataVersion: 2, QT_S060: true }, DataVersion: 2, CurrentMode: 'FreeRoam' };
  const udBytes = C.te.encode(JSON.stringify(ud, null, 2));
  const r3 = await C.processFile('userData.json', null, udBytes);
  const udOut = JSON.parse(C.td.decode(r3.bytes));
  assert(udOut.Signature === sig && udOut.Name === 'testuser' && udOut.GameData.QT_S060 === true, 'userData fields preserved');
  const progKey = await C.deriveKey(sig + '_salty');
  const prog = JSON.parse(C.td.decode(await C.decryptBytes(C.b64decode(udOut.GameData.Progression_state), progKey)));
  assert(JSON.stringify(prog.Unlocked_general_licenses) === JSON.stringify(C.GENERAL), 'Unlocked_general_licenses complete');
  assert(JSON.stringify(prog.Unlocked_job_licenses) === JSON.stringify(C.JOBS), 'Unlocked_job_licenses complete');
  assert(JSON.stringify(prog.Unlocked_garages) === JSON.stringify(C.GARAGES), 'Unlocked_garages complete');
  assert(JSON.stringify(prog.Unlocked_items) === JSON.stringify(C.ITEMS), 'Unlocked_items complete');

  console.log('5) userData.json with existing Progression_state is merged, not clobbered');
  const existing = { Unlocked_general_licenses: ['TrainDriver'], Unlocked_job_licenses: [], Unlocked_garages: [], Unlocked_items: ['SomeBoughtItem'] };
  const ud2 = JSON.parse(C.td.decode(udBytes));
  ud2.GameData.Progression_state = C.b64encode(await C.encryptBytes(C.te.encode(JSON.stringify(existing)), progKey));
  const r4 = await C.processFile('userData.json', null, C.te.encode(JSON.stringify(ud2, null, 2)));
  const prog2 = JSON.parse(C.td.decode(await C.decryptBytes(C.b64decode(JSON.parse(C.td.decode(r4.bytes)).GameData.Progression_state), progKey)));
  assert(prog2.Unlocked_general_licenses.length === C.GENERAL.length, 'licenses merged to full list');
  assert(prog2.Unlocked_items.includes('SomeBoughtItem') && prog2.Unlocked_items.includes('Key'), 'existing items kept + keys added');

  console.log('6) invalid inputs are rejected');
  for (const [name, bytes] of [
    ['random.txt', new Uint8Array([1, 2, 3])],
    ['fake.save', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])],
    ['userData.json', C.te.encode(JSON.stringify({ Name: 'nosig' }))],
  ]) {
    let threw = false;
    try { await C.processFile(name, null, bytes); } catch (e) { threw = true; }
    assert(threw, name + ' rejected');
  }

  console.log('7) ZIP writer produces a structurally valid archive');
  const zip = C.makeZip([
    { name: 'Users/000_x/Saves/00000_a.save', data: r1.bytes },
    { name: 'Users/000_x/userData.json', data: r3.bytes },
  ]);
  const entries = readZip(zip);
  assert(entries.length === 2, 'zip has 2 entries');
  assert(entries[0].name === 'Users/000_x/Saves/00000_a.save' && entries[1].name === 'Users/000_x/userData.json', 'entry names/paths preserved');
  assert(C.crc32(entries[0].data) === entries[0].crc && Buffer.from(entries[0].data).equals(Buffer.from(r1.bytes)), 'entry 0 crc + data roundtrip');
  assert(Buffer.from(entries[1].data).equals(Buffer.from(r3.bytes)), 'entry 1 data roundtrip');

  console.log('8) analytics are hosted-only and origin-guarded');
  const offlineHtml = fs.readFileSync(path.join(__dirname, '..', 'DerailValley-SaveUnlocker.html'), 'utf8');
  const hostedHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  for (const needle of ['umami-analytics.re-cycledair.com', 'bf4e4bb0-29b0-46cf-91e6-f1d9f9e830da']) {
    assert(!offlineHtml.includes(needle), 'offline build does not contain ' + needle);
    assert(hostedHtml.includes(needle), 'hosted build contains ' + needle);
  }
  assert(hostedHtml.includes("location.origin !== 'https://derail-valley-unlocker.re-cycledair.com'"), 'hosted analytics loader requires production origin');
  assert(hostedHtml.includes('https://umami-analytics.re-cycledair.com/script.js'), 'hosted build references tracker');
  assert(hostedHtml.includes('https://umami-analytics.re-cycledair.com/recorder.js'), 'hosted build references recorder');

  console.log(failures === 0 ? '\nALL TESTS PASS' : '\n' + failures + ' FAILURE(S)');
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
