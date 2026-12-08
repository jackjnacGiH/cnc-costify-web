'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ExcelJS = require('exceljs');
const AssemblyExport = require('../vendor/cnc-assembly-export.js');
const {
    formatMainExcelSessionSheetName,
    MAIN_SESSION_MANIFEST_MARKER,
    MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX,
    MAIN_EXCEL_IMAGE_ROW_HEIGHT,
    MAIN_EXCEL_IMAGE_COLUMN_WIDTH
} = require('../lib/mainExcelExport');

const projectRoot = path.resolve(__dirname, '..');
const packageVersion = require(path.join(projectRoot, 'package.json')).version;
const versionParts = packageVersion.split('.');
const displayVersion = `V${versionParts[0]}.${Number(versionParts[0]) >= 6 ? versionParts[1].padStart(2, '0') : versionParts[1]}`;
const versionPattern = new RegExp(displayVersion.replace('.', '\\.'));
const sentinel = `KEEP-ME-${displayVersion.replace('.', '')}`;
const appExeFlagIndex = process.argv.indexOf('--app-exe');
const appExePath = appExeFlagIndex >= 0 && process.argv[appExeFlagIndex + 1]
    ? path.resolve(projectRoot, process.argv[appExeFlagIndex + 1])
    : null;

function fileHash(filePath) {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.unref();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            server.close(() => resolve(address.port));
        });
    });
}

async function waitForUrl(url, child, getLogs) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`Export server exited early (${child.exitCode}).\n${getLogs()}`);
        }
        try {
            const response = await fetch(url, { cache: 'no-store' });
            if (response.ok) return response;
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(`Timed out waiting for ${url}.\n${getLogs()}`);
}

async function stopChild(child) {
    if (child.exitCode !== null) return;
    child.kill();
    await Promise.race([
        new Promise(resolve => child.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 3000))
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
}

async function main() {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-pdf-export-smoke-'));
    const profileRoot = path.join(tempRoot, 'Profile');
    const appDataRoot = path.join(tempRoot, 'AppData');
    const localAppDataRoot = path.join(tempRoot, 'LocalAppData');
    const programDataRoot = path.join(tempRoot, 'ProgramData');
    const userDataRoot = path.join(tempRoot, 'UserData');
    const workbookPath = path.join(tempRoot, 'Cost Data smoke.xlsx');
    const mainWorkbookPath = path.join(tempRoot, 'Main Data smoke.xlsx');
    const conflictMainWorkbookPath = path.join(tempRoot, 'Main Data conflict smoke.xlsx');
    const orphanMainWorkbookPath = path.join(tempRoot, 'Main Data orphan smoke.xlsx');
    const assemblyWorkbookPath = path.join(tempRoot, 'Assembly Images smoke.xlsx');
    [profileRoot, appDataRoot, localAppDataRoot, programDataRoot, userDataRoot]
        .forEach(dir => fs.mkdirSync(dir, { recursive: true }));

    if (appExePath && !fs.existsSync(appExePath)) {
        throw new Error(`Packaged app not found: ${appExePath}`);
    }

    const port = await getFreePort();
    const logs = [];
    const runtime = appExePath || process.execPath;
    const runtimeArgs = appExePath
        ? [path.join(path.dirname(appExePath), 'resources', 'app.asar', 'server.js')]
        : [path.join(projectRoot, 'server.js')];
    const child = spawn(runtime, runtimeArgs, {
        cwd: tempRoot,
        env: {
            ...process.env,
            PORT: String(port),
            SKIP_FLASK: '1',
            USERPROFILE: profileRoot,
            APPDATA: appDataRoot,
            LOCALAPPDATA: localAppDataRoot,
            ProgramData: programDataRoot,
            ...(appExePath ? { ELECTRON_RUN_AS_NODE: '1' } : {})
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
    });
    const capture = chunk => {
        logs.push(String(chunk));
        if (logs.length > 80) logs.shift();
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);

    try {
        const pageResponse = await waitForUrl(`http://127.0.0.1:${port}/aey`, child, () => logs.join(''));
        // Local filesystem/AI operations must reject web-origin and proxy access.
        const baseUrl = `http://127.0.0.1:${port}`;
        for (const sensitive of ['/server.js', '/package.json', '/api_config.json', '/lib/orderManager.js', '/uploads/slips/not-public.png']) {
            assert.equal((await fetch(baseUrl + sensitive)).status, 404, `private path exposed: ${sensitive}`);
        }
        for (const headers of [{Origin:'https://untrusted.example'}, {'X-Forwarded-For':'198.51.100.1'}]) {
            for (const apiPath of ['/api/config/ai','/API/CONFIG/AI']) {
                const denied = await fetch(baseUrl + apiPath, {headers});
                assert.equal(denied.status,403,`local configuration must reject foreign origin/proxy/host: ${JSON.stringify(headers)} ${apiPath}`);
            }
        }
        // Node fetch normalizes Host; use raw HTTP to exercise DNS-rebinding protection.
        const reboundStatus = await new Promise((resolve, reject) => {
            require('node:http').get(baseUrl + '/api/config/ai', {headers:{Host:'rebind.example'}}, response => {
                response.resume(); resolve(response.statusCode);
            }).on('error', reject);
        });
        assert.equal(reboundStatus,403,'local configuration must reject untrusted Host');
        const pageHtml = await pageResponse.text();
        assert.match(pageHtml, versionPattern, `runtime page must be ${displayVersion}`);
        assert.match(pageHtml, /confirmRowsForExport/, 'runtime page must include the one-click export fix');
        assert.match(pageHtml, /cnc-assembly-export\.js/, 'PDF/JPG runtime must load the shared customer export policy');
        assert.match(pageHtml, /CncAssemblyExport\.buildPdfTable\(exportResults/,
            'PDF/JPG runtime must build its workbook through the shared customer export policy');
        const assemblyResponse = await fetch(`http://127.0.0.1:${port}/assembly-file`, { cache: 'no-store' });
        assert.equal(assemblyResponse.status, 200);
        const assemblyHtml = await assemblyResponse.text();
        assert.match(assemblyHtml, versionPattern, `assembly runtime page must be ${displayVersion}`);
        assert.match(assemblyHtml, /cnc-assembly-export\.js/, 'assembly runtime must load the compact export policy');
        assert.match(assemblyHtml, /id="bulkTypeSelect"/, 'assembly runtime must include the bulk type menu');
        assert.match(assemblyHtml, /function applyBulkType\(type\)/,
            'assembly runtime must apply bulk type changes immediately');
        assert.doesNotMatch(assemblyHtml, /applyBulkTypeBtn/,
            'assembly runtime must not reintroduce a redundant bulk confirmation button');
        const exportPolicyResponse = await fetch(`http://127.0.0.1:${port}/vendor/cnc-assembly-export.js`, { cache: 'no-store' });
        assert.equal(exportPolicyResponse.status, 200);
        const exportPolicySource = await exportPolicyResponse.text();
        assert.match(exportPolicySource, /root\.CncAssemblyExport = factory\(\)/,
            'runtime must serve the compact export module');
        assert.match(exportPolicySource, /function buildTable\(records, options\)/,
            'runtime compact export module must include its table builder');
        assert.match(exportPolicySource, /function buildPdfTable\(records, options\)/,
            'runtime compact export module must include its PDF/JPG adapter');
        const sourcePolicyHash = crypto.createHash('sha256')
            .update(fs.readFileSync(path.join(projectRoot, 'vendor', 'cnc-assembly-export.js'))).digest('hex');
        const runtimePolicyHash = crypto.createHash('sha256').update(exportPolicySource).digest('hex');
        assert.equal(runtimePolicyHash, sourcePolicyHash, 'runtime compact export module must exactly match source');

        const thumbnailDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ic8AAAAASUVORK5CYII=';
        const mainBaseline = new ExcelJS.Workbook();
        const mainData = mainBaseline.addWorksheet('Data');
        mainData.addRow(['Date', 'Workpiece Name', 'Material', 'Customer Field']);
        mainData.addRow(['legacy', 'LEGACY-PART', 'S45C', sentinel]);
        await mainBaseline.xlsx.writeFile(mainWorkbookPath);

        const orphanHistorySessionId = '33333333-3333-4333-8333-333333333333';
        const orphanCurrentSessionId = '44444444-4444-4444-8444-444444444444';
        const orphanHistorySheetName = formatMainExcelSessionSheetName(
            new Date(2026, 8, 5, 12, 7),
            orphanHistorySessionId
        );
        const orphanBaseline = new ExcelJS.Workbook();
        orphanBaseline.addWorksheet('PDF CURRENT').addRow(['CUSTOMER-SHEET', sentinel]);
        const orphanManifest = orphanBaseline.addWorksheet('__CNC_MAIN_SESSIONS', { state: 'veryHidden' });
        orphanManifest.state = 'veryHidden';
        orphanManifest.getCell('A1').value = MAIN_SESSION_MANIFEST_MARKER;
        orphanManifest.getRow(2).values = ['Session ID', 'Worksheet Name', 'Worksheet ID'];
        orphanManifest.addRow([orphanHistorySessionId, orphanHistorySheetName, 99]);
        await orphanBaseline.xlsx.writeFile(orphanMainWorkbookPath);
        const orphanCurrentHashBeforeRepair = fileHash(orphanMainWorkbookPath);

        const recoveryBaseline = new ExcelJS.Workbook();
        recoveryBaseline.addWorksheet('Data').addRow(['RECOVERY-DATA']);
        recoveryBaseline.addWorksheet('STEP PREVIOUS').addRow(['RECOVERY-STEP']);
        await recoveryBaseline.xlsx.writeFile(`${orphanMainWorkbookPath}.bak`);
        const orphanBackupHashBeforeRepair = fileHash(`${orphanMainWorkbookPath}.bak`);

        const mainEndpoint = `http://127.0.0.1:${port}/api/save-excel`;
        const mainSessionId = '11111111-1111-4111-8111-111111111111';
        const nextMainSessionId = '22222222-2222-4222-8222-222222222222';
        const mainCompactHeaders = [
            'Date', 'Workpiece Name', 'Material', 'Stock Mat Size (mm)',
            'Material Cost (THB)', 'CNC+Process/ชิ้น (THB)', 'Quantity',
            'Total Price (THB)', 'Price Note', 'Condition Note'
        ];
        const saveMainRow = async (thumbnail, sheetSessionId, workpieceName, targetPath = mainWorkbookPath) => {
            const response = await fetch(mainEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filePath: targetPath,
                    headers: mainCompactHeaders,
                    row: [
                        'now', workpieceName, 'A6061', '5.00 x 145.00 x 195.00',
                        100, 550, 1, 550, "ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'", ''
                    ],
                    thumbnailHeader: 'รูป',
                    thumbnail,
                    sheetSessionId
                })
            });
            const data = await response.json();
            assert.equal(response.status, 200);
            assert.equal(data.ok, true);
            assert.match(data.sheetName, /^STEP \d{2}-\d{2}-\d{2} \d{2}\.\d{2} [0-9A-F]{6}(?: \(\d+\))?$/);
            return data;
        };

        const firstMainSave = await saveMainRow(
            { dataUrl: thumbnailDataUrl, width: 120, height: 60 },
            mainSessionId,
            '3D-PART'
        );
        const sameMainRound = await saveMainRow(null, mainSessionId, 'NO-PREVIEW');
        const nextMainRound = await saveMainRow(null, nextMainSessionId, 'NEXT-ROUND');
        assert.equal(sameMainRound.sheetName, firstMainSave.sheetName,
            'the same quote-session UUID must append to its existing worksheet');
        assert.notEqual(nextMainRound.sheetName, firstMainSave.sheetName,
            'a Start New UUID must create a different worksheet');

        const beforeInvalidMainHash = fileHash(mainWorkbookPath);
        const invalidMainResponse = await fetch(mainEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                filePath: mainWorkbookPath,
                headers: ['Date', 'Workpiece Name'],
                row: ['now', 'MUST-NOT-SAVE'],
                sheetSessionId: 'Data'
            })
        });
        const invalidMainData = await invalidMainResponse.json();
        assert.equal(invalidMainResponse.status, 400);
        assert.equal(invalidMainData.ok, false);
        assert.equal(invalidMainData.error, 'INVALID_EXCEL_SESSION');
        assert.equal(fileHash(mainWorkbookPath), beforeInvalidMainHash,
            'an explicitly invalid session id must not mutate the workbook');

        const legacyMainResponse = await fetch(mainEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                filePath: mainWorkbookPath,
                headers: ['Date', 'Workpiece Name', 'Material', 'Customer Field'],
                row: ['legacy-now', 'LEGACY-COMPAT', 'A5052', 'kept']
            })
        });
        const legacyMainData = await legacyMainResponse.json();
        assert.equal(legacyMainResponse.status, 200);
        assert.equal(legacyMainData.ok, true);
        assert.equal(legacyMainData.sheetName, 'Data',
            'omitting sheetSessionId must retain the legacy Data-sheet path');

        const verifiedMain = new ExcelJS.Workbook();
        await verifiedMain.xlsx.readFile(mainWorkbookPath);
        assert.equal(verifiedMain.worksheets[0].name, nextMainRound.sheetName,
            'the newest STEP session stays first even after appending to the older Data sheet');
        assert.equal(verifiedMain.views[0].firstSheet, 0);
        assert.equal(verifiedMain.views[0].activeTab, 0);
        const verifiedLegacySheet = verifiedMain.getWorksheet('Data');
        assert.deepEqual(verifiedLegacySheet.getRow(1).values.slice(1),
            ['Date', 'Workpiece Name', 'Material', 'Customer Field']);
        assert.deepEqual(verifiedLegacySheet.getRow(2).values.slice(1),
            ['legacy', 'LEGACY-PART', 'S45C', sentinel]);
        assert.deepEqual(verifiedLegacySheet.getRow(3).values.slice(1),
            ['legacy-now', 'LEGACY-COMPAT', 'A5052', 'kept']);
        assert.equal(verifiedLegacySheet.rowCount, 3);

        const verifiedMainSheet = verifiedMain.getWorksheet(firstMainSave.sheetName);
        assert.deepEqual(verifiedMainSheet.getRow(1).values.slice(1),
            [
                'Date', 'รูป', 'Workpiece Name', 'Material', 'Stock Mat Size (mm)',
                'Material Cost (THB)', 'CNC+Process/ชิ้น (THB)', 'Quantity',
                'Total Price (THB)', 'Price Note', 'Condition Note'
            ]);
        assert.deepEqual(verifiedMainSheet.getRow(2).values.slice(1),
            [
                'now', , '3D-PART', 'A6061', '5.00 x 145.00 x 195.00',
                100, 550, 1, 550, "ราคาที่เสนอ เฉพาะค่า CNC+Process ไม่รวม Mat'"
            ]);
        assert.equal(verifiedMainSheet.getCell('K2').value, null);
        assert.equal(verifiedMainSheet.columnCount, 11);
        assert.equal(verifiedMainSheet.getCell('B2').value, null);
        assert.equal(verifiedMainSheet.getCell('C2').value, '3D-PART');
        assert.equal(verifiedMainSheet.getCell('F2').value, 100);
        assert.equal(verifiedMainSheet.getCell('G2').value, 550);
        assert.equal(verifiedMainSheet.getCell('I2').value, 550);
        assert.equal(verifiedMainSheet.getCell('B3').value, null);
        assert.equal(verifiedMainSheet.getCell('C3').value, 'NO-PREVIEW');
        assert.equal(verifiedMainSheet.getColumn(2).width, 13.65);
        assert.equal(verifiedMainSheet.getRow(2).height, 68.25);
        assert.equal(verifiedMainSheet.getCell('A1').fill.fgColor.argb, 'FF227ACB');
        assert.equal(verifiedMainSheet.getCell('A1').font.color.argb, 'FFFFFFFF');
        assert.equal(verifiedMainSheet.getCell('A1').font.bold, true);
        assert.equal(verifiedMainSheet.getCell('A1').alignment.horizontal, 'center');
        assert.equal(verifiedMainSheet.getCell('F2').numFmt || 'General', 'General');
        assert.equal(verifiedMainSheet.getCell('G2').numFmt || 'General', 'General');
        assert.equal(verifiedMainSheet.getCell('H2').numFmt, '0');
        assert.equal(verifiedMainSheet.getCell('I2').numFmt || 'General', 'General');
        assert.equal(verifiedMainSheet.views[0].state, 'frozen');
        assert.equal(verifiedMainSheet.views[0].ySplit, 1);
        assert.equal(verifiedMainSheet.getImages().length, 1);
        // This image is reserialized by several subsequent transactional saves.
        // ExcelJS truncates fractional EMUs on write (2 EMUs < 0.00021 px).
        assert.ok(Math.abs(verifiedMainSheet.getImages()[0].range.ext.width - 81.9) < 2 / 9525,
            'Home image width remains 70% of V5.98 within two DrawingML EMUs after repeated saves');
        assert.ok(Math.abs(verifiedMainSheet.getImages()[0].range.ext.height - 40.95) < 1 / 9525,
            'Home image height preserves its aspect ratio within one DrawingML EMU');
        const verifiedNextRoundSheet = verifiedMain.getWorksheet(nextMainRound.sheetName);
        assert.equal(verifiedNextRoundSheet.getCell('C2').value, 'NEXT-ROUND');
        assert.equal(verifiedNextRoundSheet.rowCount, 2);
        const sessionManifest = verifiedMain.worksheets.find(
            sheet => sheet.getCell('A1').value === 'CNC_COSTIFY_MAIN_EXCEL_SESSIONS_V1'
        );
        assert.ok(sessionManifest, 'main session ownership manifest must persist in the workbook');
        assert.equal(sessionManifest.state, 'veryHidden');
        assert.equal(sessionManifest.getCell('A3').value, mainSessionId);
        assert.equal(sessionManifest.getCell('B3').value, firstMainSave.sheetName);
        assert.equal(sessionManifest.getCell('A4').value, nextMainSessionId);
        assert.equal(sessionManifest.getCell('B4').value, nextMainRound.sheetName);
        assert.equal(fs.existsSync(`${mainWorkbookPath}.bak`), true);

        // Corrupt a copy only: two UUIDs now claim the same target and the
        // first UUID points at a sheet carrying the second UUID's hash. The
        // API must reject the ambiguous manifest without touching the file.
        sessionManifest.getCell('B3').value = nextMainRound.sheetName;
        await verifiedMain.xlsx.writeFile(conflictMainWorkbookPath);
        fs.copyFileSync(mainWorkbookPath, `${conflictMainWorkbookPath}.bak`);
        const conflictHashBeforeRequest = fileHash(conflictMainWorkbookPath);
        const conflictBackupHashBeforeRequest = fileHash(`${conflictMainWorkbookPath}.bak`);
        const conflictResponse = await fetch(mainEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                filePath: conflictMainWorkbookPath,
                headers: ['Date', 'Workpiece Name'],
                row: ['now', 'MUST-NOT-SAVE-CONFLICT'],
                sheetSessionId: mainSessionId
            })
        });
        const conflictData = await conflictResponse.json();
        assert.equal(conflictResponse.status, 409);
        assert.equal(conflictData.ok, false);
        assert.equal(conflictData.error, 'SESSION_MANIFEST_CONFLICT');
        assert.equal(fileHash(conflictMainWorkbookPath), conflictHashBeforeRequest,
            'a conflicting session manifest must fail before the API mutates the workbook');
        assert.equal(fileHash(`${conflictMainWorkbookPath}.bak`), conflictBackupHashBeforeRequest,
            'a conflicting session manifest must not rotate or replace the existing backup');
        assert.equal(fs.readdirSync(tempRoot).some(name =>
            name.includes('Main Data conflict smoke.xlsx') && name.endsWith('.pending.xlsx')), false,
        'a rejected conflict must not leave a pending workbook beside the target');

        const repairedOrphan = await saveMainRow(
            null,
            orphanCurrentSessionId,
            'ORPHAN-RECOVERY',
            orphanMainWorkbookPath
        );
        const recoverySnapshots = fs.readdirSync(tempRoot)
            .filter(name => /^Main Data orphan smoke\.session-recovery(?: \(\d+\))?\.xlsx$/i.test(name));
        assert.equal(recoverySnapshots.length, 1);
        const recoverySnapshotPath = path.join(tempRoot, recoverySnapshots[0]);
        assert.equal(fileHash(recoverySnapshotPath), orphanBackupHashBeforeRepair,
            'orphan recovery must preserve the existing valid backup in a durable snapshot');
        assert.equal(fileHash(`${orphanMainWorkbookPath}.bak`), orphanCurrentHashBeforeRepair,
            'the rolling backup must retain the pre-repair current workbook');
        const verifiedOrphan = new ExcelJS.Workbook();
        await verifiedOrphan.xlsx.readFile(orphanMainWorkbookPath);
        assert.deepEqual(verifiedOrphan.getWorksheet('PDF CURRENT').getRow(1).values.slice(1),
            ['CUSTOMER-SHEET', sentinel]);
        const repairedOrphanSheet = verifiedOrphan.getWorksheet(repairedOrphan.sheetName);
        assert.ok(repairedOrphanSheet);
        assert.equal(repairedOrphanSheet.getCell('C2').value, 'ORPHAN-RECOVERY');
        const verifiedOrphanManifest = verifiedOrphan.worksheets.find(
            sheet => sheet.getCell('A1').value === MAIN_SESSION_MANIFEST_MARKER
        );
        assert.deepEqual(verifiedOrphanManifest.getRow(3).values.slice(1), [],
            'the missing historical target must clear only its stale manifest mapping');
        assert.equal(verifiedOrphanManifest.getCell('A4').value, orphanCurrentSessionId);
        assert.equal(verifiedOrphanManifest.getCell('B4').value, repairedOrphan.sheetName);
        const orphanHashAfterFirstRepair = fileHash(orphanMainWorkbookPath);

        const repairedOrphanAgain = await saveMainRow(
            null,
            orphanCurrentSessionId,
            'ORPHAN-RECOVERY-SECOND-SAVE',
            orphanMainWorkbookPath
        );
        assert.equal(repairedOrphanAgain.sheetName, repairedOrphan.sheetName);
        assert.equal(fileHash(`${orphanMainWorkbookPath}.bak`), orphanHashAfterFirstRepair,
            'later saves must continue advancing the rolling backup');
        assert.equal(fileHash(recoverySnapshotPath), orphanBackupHashBeforeRepair,
            'the dedicated pre-repair recovery snapshot must remain unchanged');

        const baseline = new ExcelJS.Workbook();
        const baselineSheet = baseline.addWorksheet('Baseline');
        baselineSheet.getCell('A1').value = sentinel;
        await baseline.xlsx.writeFile(workbookPath);
        const baselineHash = fileHash(workbookPath);

        const makeUnitCncBeforeDiscount = 456.78;
        const makeDiscountPercent = 7;
        const makeUnitCnc = Math.round(makeUnitCncBeforeDiscount * (1 - makeDiscountPercent / 100) * 100) / 100;
        const makeUnitSetup = 123.45;
        const makeUnitCoating = 75.55;
        const makeUnitSurface = 40.25;
        const makeUnitWireCut = 35.10;
        const makeUnitMaterial = 250.25;
        const makeCncProcess = makeUnitCnc + makeUnitSetup + makeUnitCoating + makeUnitSurface + makeUnitWireCut;
        const makePriceEa = makeUnitMaterial + makeCncProcess;
        const makeQty = 2;
        const makeTotal = makePriceEa * makeQty;
        const secondPriceEa = 20;
        const secondQty = 4;
        const secondTotal = secondPriceEa * secondQty;
        const expectedHeaders = [
            'No.', 'ไฟล์', 'ชื่องาน', 'Part No', 'Drawing No', 'วัสดุ', 'ขนาดวัสดุ (Size Mat)', 'จำนวน',
            'ค่าวัสดุ/Ea. (THB)', 'CNC+Process/ชิ้น (THB)', 'ราคา/Ea. (THB)', 'รวม (Total THB)', 'หมายเหตุ'
        ];
        const expectedKeys = [
            'no', 'fileName', 'partName', 'partNo', 'drawingNo', 'material', 'stockSize', 'qty',
            'unitMaterial', 'cncProcessEa', 'priceEa', 'total', 'notes'
        ];
        const compactTable = AssemblyExport.buildPdfTable([
            {
                fileName: 'fixture-1.jpg', partName: 'PDF Fixture 1', drawingNo: 'DWG-001',
                partNo: `${displayVersion}-PDF-1`, material: 'A6061', sizeMat: '160x200x10',
                qty: makeQty, unitMaterial: makeUnitMaterial,
                unitCncBeforeDiscount: makeUnitCncBeforeDiscount,
                cncEffectiveDiscountPercent: makeDiscountPercent,
                unitCnc: makeUnitCnc, unitSetup: makeUnitSetup,
                coating: 'Hard Anodize Type III', unitCoating: makeUnitCoating,
                surface: 'sandblasting', unitSurface: makeUnitSurface,
                wireCut: 'wireCut_edm_drawing', unitWireCut: makeUnitWireCut,
                priceEa: makePriceEa, totalCost: makeTotal,
                technicalNotesTH: 'Tolerance checked', sourceFingerprint: 'DO-NOT-EXPORT'
            },
            {
                partNo: `${displayVersion}-PDF-2`, material: '', sizeMat: '',
                qty: secondQty, unitMaterial: 0, unitCnc: secondPriceEa, unitSetup: 0,
                unitCoating: 0, unitSurface: 0, unitWireCut: 0,
                priceEa: secondPriceEa, totalCost: secondTotal,
                technicalNotesTH: 'Second PDF/JPG row'
            }
        ], { language: 'th' });
        assert.equal(makeUnitCnc, 424.81, 'discounted CNC must use the final two-decimal amount');
        assert.equal(makeCncProcess, 699.16, 'fixture must include net CNC, setup, anodize, sandblasting and Wire Cut/EDM');
        assert.equal(makePriceEa, 949.41, 'fixture final price must reconcile after final rounding');
        assert.deepEqual(compactTable.keys, expectedKeys, 'PDF/JPG export must use the exact fixed 13-column policy');
        assert.deepEqual(compactTable.headers, expectedHeaders, 'Thai export headers must exactly match the approved table');
        assert.equal(compactTable.columnCount, 13);
        assert.ok(compactTable.rows.every(row => row.length === 13), 'every PDF/JPG row must have exactly 13 cells');
        const materialColumn = compactTable.keys.indexOf('material');
        const unitMaterialColumn = compactTable.keys.indexOf('unitMaterial');
        const cncProcessColumn = compactTable.keys.indexOf('cncProcessEa');
        const priceColumn = compactTable.keys.indexOf('priceEa');
        const totalColumn = compactTable.keys.indexOf('total');
        const notesColumn = compactTable.keys.indexOf('notes');
        assert.equal(compactTable.rows[0][unitMaterialColumn], makeUnitMaterial);
        assert.equal(compactTable.rows[0][cncProcessColumn], makeCncProcess,
            'CNC+Process must reconcile to final price after material and include every priced process');
        assert.equal(compactTable.rows[0][priceColumn], makePriceEa);
        assert.equal(compactTable.rows[0][totalColumn], makeTotal);
        assert.match(compactTable.rows[0][notesColumn], /รวมอโนไดซ์แล้ว/, 'notes must state that anodizing is included');
        assert.match(compactTable.rows[0][notesColumn], /รวมยิงทรายแล้ว/, 'notes must state that sandblasting is included');
        assert.match(compactTable.rows[0][notesColumn], /รวม Wire Cut\/EDM แล้ว/, 'notes must state that Wire Cut/EDM is included');
        assert.equal(compactTable.rows[1][materialColumn], '', 'blank PDF/JPG material must remain blank');
        assert.equal(compactTable.rows[1][unitMaterialColumn], '', 'zero PDF/JPG material cost must remain blank');
        assert.equal(compactTable.rows[1][cncProcessColumn], secondPriceEa,
            'PDF/JPG rows are Make jobs, so final price after material belongs to CNC+Process');
        assert.equal(JSON.stringify(compactTable).includes('DO-NOT-EXPORT'), false, 'internal audit data must not be exported');
        const thumbnailHeader = 'รูป';
        const expectedExcelHeaders = expectedHeaders.slice();
        expectedExcelHeaders.splice(1, 0, thumbnailHeader);
        const payload = {
            filePath: workbookPath,
            headers: compactTable.headers,
            rows: compactTable.rows,
            thumbnailHeader,
            thumbnails: [
                { dataUrl: thumbnailDataUrl, width: 120, height: 60 },
                null
            ]
        };
        const endpoint = `http://127.0.0.1:${port}/api/save-excel-pdf`;
        const exportOnce = async () => {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await response.json();
            assert.equal(response.status, 200);
            assert.equal(data.ok, true);
            assert.equal(data.rowCount, compactTable.rows.length);
            assert.match(data.sheetName, /^PDF /);
            return data;
        };

        const first = await exportOnce();
        const backupPath = `${workbookPath}.bak`;
        assert.equal(fs.existsSync(backupPath), true, 'backup workbook must be created');
        assert.equal(fileHash(backupPath), baselineHash, 'backup must exactly match the original workbook');

        const afterFirst = new ExcelJS.Workbook();
        await afterFirst.xlsx.readFile(workbookPath);
        assert.equal(afterFirst.worksheets.length, 2);
        assert.equal(afterFirst.worksheets[0].name, first.sheetName, 'new PDF/JPG exports must be the leftmost worksheet');
        assert.equal(afterFirst.views[0].firstSheet, 0);
        assert.equal(afterFirst.views[0].activeTab, 0);
        assert.equal(afterFirst.getWorksheet('Baseline').getCell('A1').value, sentinel);
        const firstSheet = afterFirst.getWorksheet(first.sheetName);
        assert.equal(firstSheet.rowCount, compactTable.rows.length + 1);
        assert.equal(firstSheet.columnCount, compactTable.headers.length + 1);
        assert.deepEqual(firstSheet.getRow(1).values.slice(1), expectedExcelHeaders);
        const excelColumnNumber = compactIndex => compactIndex < 1 ? compactIndex + 1 : compactIndex + 2;
        const excelMaterialColumn = excelColumnNumber(materialColumn);
        const excelUnitMaterialColumn = excelColumnNumber(unitMaterialColumn);
        const excelCncProcessColumn = excelColumnNumber(cncProcessColumn);
        const excelPriceColumn = excelColumnNumber(priceColumn);
        const excelTotalColumn = excelColumnNumber(totalColumn);
        const excelNotesColumn = excelColumnNumber(notesColumn);
        const excelThumbnailColumn = 2;
        const grandTotalRow = compactTable.rows.length + 1;
        assert.equal(firstSheet.getCell(1, excelThumbnailColumn).value, thumbnailHeader);
        assert.equal(firstSheet.getCell(2, excelThumbnailColumn).value, null);
        assert.equal(firstSheet.getCell(3, excelThumbnailColumn).value, null);
        assert.equal(firstSheet.getColumn(excelThumbnailColumn).width, 19.5);
        assert.equal(firstSheet.getRow(2).height, 97.5);
        const firstSheetImages = firstSheet.getImages();
        assert.equal(firstSheetImages.length, 1, 'the first exported row must contain one embedded thumbnail');
        assert.equal(firstSheetImages[0].range.ext.width, 117);
        assert.ok(Math.abs(firstSheetImages[0].range.ext.height - 58.5) < 1 / 9525,
            'thumbnail must preserve its 2:1 aspect ratio inside the 117 px box');
        assert.equal(firstSheet.getCell(2, excelUnitMaterialColumn).value, makeUnitMaterial);
        assert.equal(firstSheet.getCell(2, excelCncProcessColumn).value, makeCncProcess);
        assert.equal(firstSheet.getCell(2, excelPriceColumn).value, makePriceEa);
        assert.equal(firstSheet.getCell(2, excelTotalColumn).value, makeTotal);
        assert.match(firstSheet.getCell(2, excelNotesColumn).value, /รวมอโนไดซ์แล้ว/);
        assert.match(firstSheet.getCell(2, excelNotesColumn).value, /รวมยิงทรายแล้ว/);
        assert.match(firstSheet.getCell(2, excelNotesColumn).value, /รวม Wire Cut\/EDM แล้ว/);
        assert.equal(firstSheet.getCell(3, excelMaterialColumn).value, null, 'blank PDF/JPG material must be a truly empty Excel cell');
        assert.equal(firstSheet.getCell(3, excelUnitMaterialColumn).value, null, 'zero PDF/JPG material cost must be a truly empty Excel cell');
        assert.equal(firstSheet.getCell(3, excelCncProcessColumn).value, secondPriceEa);
        for (const columnNumber of [excelCncProcessColumn, excelPriceColumn, excelTotalColumn]) {
            assert.equal(firstSheet.getCell(2, columnNumber).numFmt, '#,##0.00');
            assert.equal(firstSheet.getCell(2, columnNumber).alignment.horizontal, 'right');
        }
        assert.equal(firstSheet.getCell(3, excelPriceColumn).value, secondPriceEa);
        assert.equal(firstSheet.getCell(3, excelTotalColumn).value, secondTotal);
        assert.equal(firstSheet.getCell(grandTotalRow, excelPriceColumn).value, 'ยอดรวมทั้งหมด');
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).value, 1978.82);
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).numFmt, '#,##0.00');
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).alignment.horizontal, 'right');
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).fill.fgColor.argb, 'FFFFFF00');
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).border.top.style, 'thin');
        assert.equal(firstSheet.getCell(grandTotalRow, excelTotalColumn).border.bottom.style, 'double');

        const concurrent = await Promise.all([exportOnce(), exportOnce()]);
        const concurrentNames = concurrent.map(item => item.sheetName);
        assert.equal(new Set([first.sheetName, ...concurrentNames]).size, 3, 'concurrent exports must each receive a unique sheet');
        const afterConcurrent = new ExcelJS.Workbook();
        await afterConcurrent.xlsx.readFile(workbookPath);
        assert.equal(afterConcurrent.worksheets.length, 4, 'no concurrent export may be overwritten');
        const newestBatchNames = concurrentNames.slice().sort((a, b) => afterConcurrent.getWorksheet(b).id - afterConcurrent.getWorksheet(a).id);
        assert.deepEqual(afterConcurrent.worksheets.map(sheet => sheet.name), [...newestBatchNames, first.sheetName, 'Baseline'],
            'each new concurrent sheet must be prepended without reversing existing history');
        assert.equal(afterConcurrent.views[0].firstSheet, 0);
        assert.equal(afterConcurrent.views[0].activeTab, 0);
        assert.equal(afterConcurrent.getWorksheet('Baseline').getCell('A1').value, sentinel);
        for (const sheetName of concurrentNames) {
            const sheet = afterConcurrent.getWorksheet(sheetName);
            assert.deepEqual(sheet.getRow(1).values.slice(1), expectedExcelHeaders,
                'every concurrent PDF/JPG sheet must add exactly one image column to the compact customer table');
            assert.equal(sheet.getImages().length, 1);
            assert.equal(sheet.getCell(2, excelCncProcessColumn).value, makeCncProcess);
            assert.equal(sheet.getCell(grandTotalRow, excelTotalColumn).value, 1978.82);
        }

        // Multi-Assembly adds the actual STEP image payload under an explicit
        // Home layout. Use a separate isolated workbook so PDF fixtures above
        // also prove that the default sizing stays unchanged.
        const assemblyTable = AssemblyExport.buildTable([
            { partNo: 'STEP-WIDE', type: 'manufacture', material: 'A5083', sizeMat: '12x35x120', qty: 2, unitMaterial: 150, priceEa: 450, totalCost: 900 },
            { partNo: 'PURCHASE-NO-STEP', type: 'purchase', qty: 3, purchasePrice: 200, priceEa: 200, totalCost: 600 },
            { partNo: 'STEP-TALL', type: 'manufacture', material: 'SUS304', sizeMat: '10x105x120', qty: 2, unitMaterial: 150, priceEa: 450, totalCost: 900 }
        ], { language: 'th' });
        const assemblyPayload = {
            filePath: assemblyWorkbookPath,
            headers: assemblyTable.headers,
            rows: assemblyTable.rows,
            thumbnailLayout: 'main',
            thumbnailHeader: 'รูป',
            thumbnails: [
                { dataUrl: thumbnailDataUrl, width: 120, height: 60 },
                null,
                { dataUrl: thumbnailDataUrl, width: 60, height: 120 }
            ]
        };
        const assemblyHistory = new ExcelJS.Workbook();
        assemblyHistory.addWorksheet('Assembly history').addRow(['KEEP-ASSEMBLY-HISTORY', 123.45]);
        await assemblyHistory.xlsx.writeFile(assemblyWorkbookPath);
        const assemblyExportResponse = await fetch(endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(assemblyPayload)
        });
        const assemblyResult = await assemblyExportResponse.json();
        assert.equal(assemblyExportResponse.status, 200);
        assert.equal(assemblyResult.ok, true);
        const assemblyWorkbook = new ExcelJS.Workbook();
        await assemblyWorkbook.xlsx.readFile(assemblyWorkbookPath);
        const assemblySheet = assemblyWorkbook.getWorksheet(assemblyResult.sheetName);
        assert.equal(assemblyWorkbook.worksheets[0], assemblySheet, 'new Multi-Assembly exports must be first');
        assert.equal(assemblyWorkbook.worksheets[1].name, 'Assembly history');
        assert.deepEqual(assemblyWorkbook.getWorksheet('Assembly history').getRow(1).values.slice(1), ['KEEP-ASSEMBLY-HISTORY', 123.45]);
        assert.equal(assemblyWorkbook.views[0].firstSheet, 0);
        assert.equal(assemblyWorkbook.views[0].activeTab, 0);
        const assemblyHeaders = assemblyTable.headers.slice();
        assemblyHeaders.splice(1, 0, 'รูป');
        assert.deepEqual(assemblySheet.getRow(1).values.slice(1), assemblyHeaders);
        assert.equal(assemblySheet.getColumn(2).width, MAIN_EXCEL_IMAGE_COLUMN_WIDTH);
        assert.equal(assemblySheet.getRow(2).height, MAIN_EXCEL_IMAGE_ROW_HEIGHT);
        assert.equal(assemblySheet.getRow(3).height, undefined, 'non-STEP rows do not gain an oversized image row');
        assert.equal(assemblySheet.getRow(4).height, MAIN_EXCEL_IMAGE_ROW_HEIGHT);
        const assemblyImages = assemblySheet.getImages();
        assert.equal(assemblyImages.length, 2);
        assert.ok(Math.abs(assemblyImages[0].range.ext.width - MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX) < 1 / 9525);
        assert.ok(Math.abs(assemblyImages[0].range.ext.height - MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX / 2) < 1 / 9525);
        assert.ok(Math.abs(assemblyImages[1].range.ext.width - MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX / 2) < 1 / 9525);
        assert.ok(Math.abs(assemblyImages[1].range.ext.height - MAIN_EXCEL_IMAGE_MAX_DISPLAY_PX) < 1 / 9525);
        assert.equal(Math.floor(assemblyImages[0].range.tl.row), 1);
        assert.equal(Math.floor(assemblyImages[1].range.tl.row), 3);
        assemblyTable.rows.forEach((row, rowIndex) => {
            const values = row.map((_, column) => assemblySheet.getCell(rowIndex + 2, column + 1 + (column >= 1 ? 1 : 0)).value);
            assert.deepEqual(values, row.map(value => value === '' ? null : value));
        });
        const assemblyHash = fileHash(assemblyWorkbookPath);
        const invalidLayoutResponse = await fetch(endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...assemblyPayload, thumbnailLayout: 'untrusted-custom-size' })
        });
        assert.equal(invalidLayoutResponse.status, 400);
        assert.equal(fileHash(assemblyWorkbookPath), assemblyHash, 'invalid layouts must not mutate the workbook');

        console.log(JSON.stringify({
            ok: true,
            version: displayVersion,
            runtime: appExePath ? 'packaged-electron-node' : 'source-server',
            executable: appExePath,
            port,
            mainWorkbookPath,
            conflictMainWorkbookPath,
            orphanMainWorkbookPath,
            assemblyWorkbookPath,
            workbookPath,
            backupPath,
            newSheetsLeftmost: true,
            mainSheets: verifiedMain.worksheets.map(sheet => sheet.name),
            assemblySheets: assemblyWorkbook.worksheets.map(sheet => sheet.name),
            sheets: afterConcurrent.worksheets.map(sheet => sheet.name)
        }, null, 2));
    } finally {
        await stopChild(child);
    }
}

main().catch(error => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
});
