const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const [releaseMajor, releaseMinor] = JSON.parse(read('package.json')).version.split('.');
const version = `V${releaseMajor}.${Number(releaseMajor) >= 6 ? releaseMinor.padStart(2, '0') : releaseMinor}`;
const docs = read('website/src/app/[locale]/docs/page.tsx');
const download = read('website/src/app/[locale]/download/page.tsx');
const features = read('website/src/app/[locale]/features/page.tsx');
const privacy = read('website/src/app/[locale]/privacy/page.tsx');
const about = read('website/src/app/[locale]/about/page.tsx');
const guidePath = `website/public/downloads/CNC-Costify-${version}-User-Guide-TH.html`;
const guide = read(guidePath);
const assembly = read('Assembly_File.html');

test('active TH/EN website release labels and installer/guide links agree with desktop source', () => {
  for (const locale of ['th', 'en']) {
    const messages = JSON.parse(read(`website/messages/${locale}.json`));
    assert.equal(messages.Brand.version, version);
    assert.ok(messages.Hero.badge.includes(version));
    assert.ok(messages.Preview.subtitle.includes(version));
  }
  assert.ok(read('website/src/app/[locale]/layout.tsx').includes(version));
  assert.ok(download.includes(`CNC-Costify-AI-${version}-Setup.exe`));
  assert.ok(docs.includes(`CNC-Costify-${version}-User-Guide-TH.html`));
  assert.ok(download.includes(`CNC-Costify-${version}-User-Guide-TH.html`));
  assert.doesNotMatch(read('website/src/app/[locale]/layout.tsx'), /5 วินาที|5 seconds/i);
});

test('current illustrated guide retains eleven chapters and existing local illustrations', () => {
  assert.equal((guide.match(/<section id=/g) || []).length, 11);
  const images = [...guide.matchAll(/<img[^>]*src="([^"]+)"/g)].map(match => match[1]);
  assert.ok(images.length >= 4);
  for (const src of images) assert.ok(fs.existsSync(path.join(root, 'website/public', src.replace(/^\//, ''))), src);
  assert.match(guide, /excel-pdf-current-v589\.jpg/);
  assert.match(guide, /V5\.89/);
  for (const name of [
    'v602-home-dualtone.png',
    'v602-settings-cnc-dualtone.png',
    'v602-pdf-jpg-dualtone.png',
    'v602-multi-assembly-dualtone.png',
    'v602-multi-assembly-hover-dualtone.png',
    'v602-part-library-dualtone.png',
    'v602-settings-materials-dualtone.png',
  ]) assert.ok(guide.includes(name), `guide missing screenshot ${name}`);
  for (const text of [download, guide]) {
    assert.match(text, /713,407,368 bytes/);
    assert.match(text, /8629EC83EC712C6A927AC6086975A2E782E0ACA823FCFD93C124DE0E95ACF5DF/);
    assert.match(text, /NotSigned/);
    assert.match(text, /Authenticode/);
    assert.doesNotMatch(text, /6B4B81056C930E3B822B453C582910A4CA211DEEDD96F8E7FC9ABC0A48C28A00/);
    assert.doesNotMatch(text, /713,399,248/);
  }
  assert.match(download, /15 December 2026/);
  assert.match(download, /15 ธันวาคม 2569/);
  assert.match(download, /Industrial Dual-Tone UI/);
  assert.doesNotMatch(download, /source is being prepared for release|must be verified after building|publication are not yet confirmed/);
  assert.doesNotMatch(download, /65DEBDF103DE84F139EF742B72DFF29EB68F955BC6A47F0099AB0C05CE7002C7/);
});

test('paired drawing guidance reflects blank-title and explicit material-field source rules', () => {
  assert.match(assembly, /function drawingMaterialField/);
  assert.match(assembly, /function drawingPagesIndex/);
  assert.match(assembly, /knownPartNames/);
  assert.match(assembly, /sameGrade\.length===1/);
  for (const text of [docs, guide, features]) {
    assert.ok(text.includes('Drawing No.'));
    assert.ok(text.includes('Part Name'));
    assert.ok(text.includes('MATERIAL'));
    assert.ok(text.includes('Mat’'));
    assert.ok(text.includes('Aluminium5083'));
    assert.ok(text.includes('A5083'));
    assert.match(text, /เลือกวัสดุเอง|manual material selection|manual selection/);
  }
});

test('Step 4 documentation requires a real successful AI request, not local pairing or a total failure', () => {
  for (const text of [docs, guide, features]) {
    assert.match(text, /AI สำเร็จอย่างน้อยหนึ่งครั้ง|คำขอ AI สำเร็จอย่างน้อยหนึ่งครั้ง/);
    assert.match(text, /จับคู่.*ในเครื่อง|local pairing|Local PDF matching/);
  }
  assert.match(guide, /API ล้มเหลวทั้งหมด/);
  assert.match(docs, /not.*valid quotes|not that every field is complete or a price is valid/);
  assert.match(assembly, /aiCallsBefore/);
});

test('public current AI descriptions use explicit provider choice and do not promise fallback or instant responses', () => {
  for (const text of [docs, features, privacy, about]) {
    assert.match(text, /Gemini/);
    assert.match(text, /OpenRouter/);
    assert.match(text, /OpenAI/);
    assert.doesNotMatch(text, /with auto-fallback|as auto-fallback|เป็น fallback อัตโนมัติ|badge=\{isTh \? "สำรองอัตโนมัติ"|answers in 2 seconds|under 5 seconds/);
  }
  assert.match(privacy, /selected provider\/model/);
  assert.match(privacy, /required images\/PDF content and prompts/);
  assert.match(privacy, /7 October 2026/);
  assert.match(privacy, /filename and size recorded in the usage log/);
  assert.match(privacy, /STEP\/BOM row metadata/);
  assert.match(guide, /Product ID\/Label/);
  assert.match(docs, /product IDs\/labels, STEP\/BOM quantities, filenames and PDF page references/);
  assert.match(docs, /180/);
  assert.match(docs, /retry failed files without clearing successful results/);
});

test('current guidance retains per-row quote Copy, previews, larger Excel images and quote-round grouping', () => {
  assert.match(guide, /กด Copy ของแถว/);
  assert.match(guide, /ภาพแบบงานกับข้อความใบราคาแยกกัน/);
  assert.match(guide, /ไม่พิมพ์ข้อความราคาไว้ในรูป/);
  assert.match(guide, /plain text และ HTML ที่แก้ไขได้/);
  assert.match(guide, /แอปปลายทางเป็นผู้เลือก/);
  assert.match(guide, /ใต้ชื่อไฟล์ในแถวผลลัพธ์/);
  assert.match(guide, /1\.5 เท่าของ V5\.95/);
  assert.match(guide, /ไม่มีพื้นหลัง Viewer/);
  assert.match(guide, /Interactive 3D เริ่มต้น.*Center/);
  assert.doesNotMatch(guide, /ภาพ Excel คงขนาดที่ขยาย 30%/);
  assert.match(features, /destination app determines whether it accepts image, text, or both/);
  assert.match(features, /per-row preview and quote Copy/);
  for (const locale of ['th', 'en']) {
    const messages = JSON.parse(read(`website/messages/${locale}.json`));
    assert.doesNotMatch(messages.Preview.spot5.b1, /ทุกครั้งที่บันทึก|every save/);
    assert.match(messages.Preview.spot5.b1, /รอบงาน|quote-round/);
  }
});

test('current source keeps earlier manual archives while adding current release guidance', () => {
  const archive = read('website/public/downloads/CNC-Costify-V5.95-User-Guide-TH.html');
  assert.match(archive, /คู่มือ V5\.95/);
  assert.match(archive, /Copy ข้อความของแถว/);
  assert.match(guide, /15 ธันวาคม 2569/);
  assert.match(read('website/public/downloads/CNC-Costify-V6.01-User-Guide-TH.html'), /3 ธันวาคม 2569/);
  assert.match(read('website/public/downloads/CNC-Costify-V6.00-User-Guide-TH.html'), /17 ตุลาคม 2569/);
  const priorGuide = read('website/public/downloads/CNC-Costify-V5.96-User-Guide-TH.html');
  assert.match(priorGuide, /คู่มือ V5\.96/);
  const copyGuide = read('website/public/downloads/CNC-Costify-V5.97-User-Guide-TH.html');
  assert.match(copyGuide, /คู่มือ V5\.97/);
  const materialGuide = read('website/public/downloads/CNC-Costify-V5.98-User-Guide-TH.html');
  assert.match(materialGuide, /คู่มือ V5\.98/);
  const homeExcelGuide = read('website/public/downloads/CNC-Costify-V5.99-User-Guide-TH.html');
  assert.match(homeExcelGuide, /คู่มือ V5\.99/);
  const stepPreviewGuide = read('website/public/downloads/CNC-Costify-V5.100-User-Guide-TH.html');
  assert.match(stepPreviewGuide, /คู่มือ V5\.100/);
  assert.ok(guide.includes(`คู่มือ ${version}`));
});

test('current guidance separates an AI read error from an unspecified material grade', () => {
  for (const text of [docs, guide, features]) {
    assert.match(text, /AI อ่านไม่สำเร็จ/);
    assert.match(text, /ไม่ระบุเกรดวัสดุ/);
    assert.match(text, /เลือกเกรดเอง|เลือกเกรดจริง/);
  }
  assert.match(docs, /AI read failure/);
  assert.match(docs, /unspecified material grade/);
  assert.match(guide, /ไม่ได้ยืนยันว่าไม่เคยส่งคำขอ/);
});

test('current guidance retains compact Home images and adds equal-sized Multi-Assembly STEP images without resizing old rows', () => {
  for (const text of [docs, guide, features]) {
    assert.match(text, /70% ของ V5\.98|70% of V5\.98/);
    assert.match(text, /81\.9/);
    assert.match(text, /PDF\/JPG.*117/);
    assert.match(text, /Multi-Assembly.*รูป STEP|Multi-Assembly.*STEP images|รูป STEP.*Multi-Assembly/);
    assert.match(text, /คอลัมน์กว้างเดิม|wider.*column/);
  }
  for (const text of [docs, guide]) {
    assert.match(text, /68\.25/);
    assert.match(text, /13\.65/);
    assert.match(text, /ไม่ย่อรูปหรือแถวที่บันทึกแล้ว|Existing images and rows are not resized/);
  }
  assert.doesNotMatch(features, /Home and PDF\/JPG Excel thumbnails 1\.5x/);
  assert.doesNotMatch(download, /Home and PDF\/JPG Excel images are 1\.5x/);
});

test('Multi-Assembly Excel guidance pairs actual STEP images with row identity at Home image dimensions', () => {
  for (const text of [docs, guide, features]) {
    assert.match(text, /Multi-Assembly.*Excel|Excel.*Multi-Assembly/);
    assert.match(text, /81\.9/);
    assert.match(text, /เท่าหน้าหลัก|same compact.*Home|Home.*compact/);
  }
  for (const text of [docs, guide]) {
    assert.match(text, /Part No\./);
    assert.match(text, /68\.25/);
    assert.match(text, /13\.65/);
  }
  for (const text of [docs, guide, features]) {
    assert.match(text, /12 คอลัมน์/);
    assert.match(text, /ข้อมูล 11 คอลัมน์/);
    assert.match(text, /14 คอลัมน์/);
    assert.match(text, /ข้อมูล 13 คอลัมน์/);
    assert.doesNotMatch(text, /fixed 11-column|always uses 11 columns|ตาราง 13 คอลัมน์|11 คอลัมน์ตายตัว/);
  }
  for (const text of [docs, features]) {
    assert.match(text, /12 columns/);
    assert.match(text, /11 data columns/);
    assert.match(text, /14 columns/);
    assert.match(text, /13 data columns/);
  }
  for (const locale of ['th', 'en']) {
    const messages = JSON.parse(read(`website/messages/${locale}.json`));
    assert.match(messages.Preview.spot5.desc, locale === 'th' ? /12 คอลัมน์: ข้อมูล 11 คอลัมน์/ : /12 columns: 11 data columns/);
    assert.doesNotMatch(messages.Benefit.items.winMore.desc, /11 คอลัมน์|11-column/);
  }
});

test('current guidance covers per-part STEP thumbnails and temporary viewport-bounded 5x hover previews', () => {
  for (const text of [docs, guide, features]) {
    assert.match(text, /ใต้ประเภท|below Type/);
    assert.match(text, /STEP รายชิ้น|per-part STEP/);
    assert.match(text, /5 เท่า|5x/);
    assert.match(text, /เลื่อนเมาส์ออก|mouse leave|Mouse leave/);
    assert.match(text, /พอดี.*พื้นที่|within the viewport|fit.*viewport|viewport.*fit/);
  }
  assert.match(guide, /ไม่ใช้ภาพทั้ง Assembly หรือ Drawing PDF/);
  assert.match(guide, /ไม่พิมพ์ข้อความราคาไว้ในรูป/);
  assert.match(guide, /81\.9 px/);
  assert.match(guide, /PDF\/JPG คง 117 px/);
});

test('V6.02 documentation covers Dual-Tone UI, Theme Switcher, and PDF/JPG exclusive Mat checkboxes', () => {
  for (const text of [docs, guide, features, download]) {
    assert.match(text, /Dual-Tone/);
    assert.match(text, /Light/);
    assert.match(text, /สลับธีม|Theme Switcher/);
    assert.match(text, /Sidebar 3 กลุ่ม|3-group/i);
    assert.match(text, /2 โซน|2-zone/i);
    assert.match(text, /ไม่รวม Mat'/);
    assert.match(text, /รวม Mat'/);
    assert.match(text, /Copy/);
  }
});


