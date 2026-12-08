const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const electronNode = require('electron');

const {
  FREE_MONTHLY_LIMIT,
  PLAN_LIMITS,
  isPlanFileTypeAllowed,
  getEffectivePlan,
  getThDayKey,
  getThMonthKey,
  getThMonthDayKeyBounds,
  msUntilThNextMonth,
} = require('../lib/desktopLink');

test('Free plan is limited to 15 files per calendar month', () => {
  assert.equal(FREE_MONTHLY_LIMIT, 15);
  assert.equal(PLAN_LIMITS.free, 15);
});

test('Free monthly window follows Asia/Bangkok calendar boundaries', () => {
  const oneMinuteBeforeFebruary = Date.UTC(2026, 0, 31, 16, 59, 0);
  const firstMinuteOfFebruary = Date.UTC(2026, 0, 31, 17, 0, 0);
  assert.equal(getThMonthKey(oneMinuteBeforeFebruary), '2026-01');
  assert.equal(getThMonthKey(firstMinuteOfFebruary), '2026-02');
  assert.equal(msUntilThNextMonth(oneMinuteBeforeFebruary), 60_000);

  const leapYearEnd = Date.UTC(2028, 1, 29, 16, 59, 0);
  assert.equal(getThMonthKey(leapYearEnd), '2028-02');
  assert.equal(msUntilThNextMonth(leapYearEnd), 60_000);

  const yearEnd = Date.UTC(2026, 11, 31, 16, 59, 0);
  assert.equal(getThMonthKey(yearEnd), '2026-12');
  assert.deepEqual(getThMonthDayKeyBounds(yearEnd), {
    start: '2026-12-01',
    end: '2027-01-01',
  });
  assert.equal(msUntilThNextMonth(yearEnd), 60_000);
});

test('Free plan accepts STEP only', () => {
  assert.equal(isPlanFileTypeAllowed('free', 'step'), true);
  assert.equal(isPlanFileTypeAllowed('free', 'stp'), true);
  assert.equal(isPlanFileTypeAllowed('free', 'pdf'), false);
  assert.equal(isPlanFileTypeAllowed('free', 'jpg'), false);
  assert.equal(isPlanFileTypeAllowed('free', 'png'), false);
  assert.equal(isPlanFileTypeAllowed('free', ''), false);
});

test('Unknown plans fail closed to the Free policy', () => {
  assert.equal(getEffectivePlan('unexpected-plan'), 'free');
  assert.equal(isPlanFileTypeAllowed('unexpected-plan', 'step'), true);
  assert.equal(isPlanFileTypeAllowed('unexpected-plan', 'pdf'), false);
});

test('Paid plans keep their existing file type access', () => {
  for (const plan of ['monthly', 'yearly', 'lifetime']) {
    for (const fileType of ['step', 'pdf', 'jpg', 'png']) {
      assert.equal(isPlanFileTypeAllowed(plan, fileType), true);
    }
  }
});

test('Free aggregates STEP across the month, Monthly stays daily, and file 16 is rejected atomically', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-quota-policy-'));
  const child = String.raw`
    const { getDb } = require('./lib/feedbackDb');
    const quota = require('./lib/desktopLink');
    const db = getDb();
    const now = Date.UTC(2026, 0, 15, 5, 0, 0);
    let seq = 0;
    const makeUser = (plan) => Number(db.prepare(
      'INSERT INTO users (email, password_hash, plan, created_at) VALUES (?, ?, ?, ?)'
    ).run('quota-' + (++seq) + '@test.local', 'x', plan, Date.now()).lastInsertRowid);
    const add = (userId, dayKey, fileType = 'step') => db.prepare(
      'INSERT INTO usage_log (user_id, day_key, file_type, created_at) VALUES (?, ?, ?, ?)'
    ).run(userId, dayKey, fileType, Date.now());

    const freeUser = makeUser('free');
    add(freeUser, '2025-12-31');
    for (let i = 1; i <= 14; i += 1) add(freeUser, '2026-01-' + String(i).padStart(2, '0'));
    add(freeUser, '2026-01-15', 'pdf');
    const freeAt14 = quota.getQuotaStatus(freeUser, 'free', now);
    add(freeUser, '2026-01-15');
    const freeAt15 = quota.getQuotaStatus(freeUser, 'free', now);
    const freeNextMonth = quota.getQuotaStatus(freeUser, 'free', Date.UTC(2026, 0, 31, 17, 0, 0));

    const monthlyUser = makeUser('monthly');
    for (let i = 0; i < 12; i += 1) add(monthlyUser, '2026-01-14', i % 2 ? 'pdf' : 'step');
    add(monthlyUser, '2026-01-15', 'step');
    add(monthlyUser, '2026-01-15', 'pdf');
    const monthlyToday = quota.getQuotaStatus(monthlyUser, 'monthly', now);

    const atomicUser = makeUser('free');
    const today = quota.getThDayKey();
    for (let i = 0; i < 14; i += 1) add(atomicUser, today);
    const fifteenth = quota.logUsage({ userId: atomicUser, plan: 'free', fileType: 'stp', fileName: '15.stp' });
    let sixteenthError = null;
    try {
      quota.logUsage({ userId: atomicUser, plan: 'free', fileType: 'step', fileName: '16.step' });
    } catch (error) {
      sixteenthError = error.message;
    }
    const normalizedType = db.prepare(
      "SELECT file_type FROM usage_log WHERE user_id = ? AND file_name = '15.stp'"
    ).get(atomicUser).file_type;

    console.log(JSON.stringify({ freeAt14, freeAt15, freeNextMonth, monthlyToday, fifteenth, sixteenthError, normalizedType }));
  `;

  try {
    const stdout = execFileSync(electronNode, ['-e', child], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, LOCALAPPDATA: tempRoot, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
    });
    const result = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));

    assert.equal(result.freeAt14.period, 'month');
    assert.equal(result.freeAt14.used, 14);
    assert.equal(result.freeAt14.remaining, 1);
    assert.equal(result.freeAt15.used, 15);
    assert.equal(result.freeAt15.remaining, 0);
    assert.equal(result.freeAt15.allowed, false);
    assert.equal(result.freeNextMonth.used, 0);
    assert.equal(result.freeNextMonth.remaining, 15);

    assert.equal(result.monthlyToday.period, 'day');
    assert.equal(result.monthlyToday.limit, 30);
    assert.equal(result.monthlyToday.used, 2);
    assert.equal(result.monthlyToday.remaining, 28);

    assert.equal(result.fifteenth.used, 15);
    assert.equal(result.fifteenth.remaining, 0);
    assert.equal(result.sixteenthError, 'quota_exceeded');
    assert.equal(result.normalizedType, 'step');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('main STEP workspace gates quota once per newly loaded file, not again on Calculate', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'CNC_Costify_AI_V6.html'), 'utf8');
  const stepQuotaChecks = html.match(/quotaCheck\(1,\s*['"]step['"]\)/g) || [];
  assert.equal(stepQuotaChecks.length, 1);

  const calculateStart = html.indexOf("document.getElementById('calculateBtn').addEventListener");
  const calculateEnd = html.indexOf('// Show popup when backend is offline', calculateStart);
  assert.ok(calculateStart >= 0 && calculateEnd > calculateStart);
  assert.doesNotMatch(html.slice(calculateStart, calculateEnd), /quotaCheck/);
  assert.match(html.slice(calculateStart, calculateEnd), /getSession/);
});

test('Free activation uses website auth without an unlock file and stays website-backed', () => {
  const activation = fs.readFileSync(path.join(__dirname, '..', 'electron', 'activation.html'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');

  assert.match(activation, /ไม่ต้องขอรหัสหรือไฟล์ปลดล็อก/);
  assert.match(activation, /launchAfterWebSignIn/);
  assert.match(activation, /await launchAfterWebSignIn\(\)/);
  assert.match(activation, /Yearly \/ Lifetime — ใช้ไฟล์ License แบบ Offline/);

  assert.match(main, /const me = await webAuth\.me\(\)/);
  assert.match(main, /setInterval\([\s\S]*30 \* 1000/);
  assert.match(main, /win\.on\('focus',[\s\S]*enforceWebsiteBackedSession/);
  assert.match(main, /แพ็กเกจ Free และ Monthly ต้องตรวจสอบสถานะกับเว็บไซต์ตลอดการใช้งาน/);
  assert.doesNotMatch(main, /tray\.on\('click',\s*\(\)\s*=>\s*createWindow\(\)\)/);
});

test('desktop analysis continues without renderer throttling when minimized', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  assert.match(main, /webPreferences:\s*\{[\s\S]*?backgroundThrottling:\s*false/);
});
