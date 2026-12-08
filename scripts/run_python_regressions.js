'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const conda = path.join(os.homedir(), 'miniconda3', 'envs', 'cnc', 'python.exe');
const python = process.env.OCC_PYTHON || (process.platform === 'win32' && fs.existsSync(conda) ? conda : 'python');
const env = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
if (process.platform === 'win32' && path.isAbsolute(python)) {
  const runtimeDirectory = path.dirname(python);
  const libraryBin = path.join(runtimeDirectory, 'Library', 'bin');
  if (fs.existsSync(libraryBin)) {
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
    env[pathKey] = [libraryBin, runtimeDirectory, env[pathKey] || ''].join(path.delimiter);
  }
}
const suites = [
  'step_stock_regression_test.py', 'python_local_api_security_test.py',
  'step_worker_admission_test.py', 'step_worker_geometry_test.py',
  'step_primary_body_selection_test.py', 'step_preview_contract_test.py',
  'assembly_xcaf_identity_test.py', 'python_chat_provider_test.py',
  'assembly_part_preview_test.py',
  'python_excel_sheet_order_test.py',
];
for (const suite of suites) {
  console.log(`Python regression: ${suite}`);
  const run = spawnSync(python, ['-B', path.join(root, 'tests', suite)], {
    cwd: root, stdio: 'inherit', windowsHide: true, timeout: 120000,
    env,
  });
  if (run.error || run.status !== 0) {
    console.error(`Python regression failed: ${suite}${run.error ? ` (${run.error.message})` : ''}`);
    process.exit(1);
  }
}
console.log(`Python regressions passed: ${suites.length}/${suites.length} suites`);
