'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function findPythonExcelRuntime() {
  const candidates = [
    process.env.OCC_PYTHON,
    path.join(os.homedir(), 'miniconda3', 'envs', 'cnc', 'python.exe'),
    path.join(os.homedir(), 'Miniconda3-occt', 'envs', 'occ', 'python.exe'),
    'python'
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const result = spawnSync(candidate, ['-c', 'import flask, openpyxl, PIL'], {
      encoding: 'utf8', windowsHide: true
    });
    if (!result.error && result.status === 0) return candidate;
  }
  return null;
}

// Extract the real Home writer without importing server.py: importing the
// complete backend would initialize user settings, logging and native OCC.
const PYTHON_ROUNDTRIP = String.raw`
import ast, base64, hashlib, io, json, os, re, sys, threading, uuid, zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET
from flask import Flask, jsonify, request
from openpyxl import Workbook, load_workbook
from openpyxl.drawing.image import Image as ExcelImage
from PIL import Image

root, temporary, scenario = sys.argv[1:4]
source = ast.parse((Path(root) / 'server.py').read_text(encoding='utf-8-sig'))
first = next(node.lineno for node in source.body
             if isinstance(node, ast.FunctionDef) and node.name == '_excel_column_letters_to_number')
last = next(node.end_lineno for node in source.body
            if isinstance(node, ast.FunctionDef) and node.name == 'api_save_excel')
nodes = []
for node in source.body:
    if not (first <= node.lineno <= last):
        continue
    if isinstance(node, (ast.FunctionDef, ast.ClassDef)):
        if isinstance(node, ast.FunctionDef):
            node.decorator_list = []
        nodes.append(node)
    elif isinstance(node, ast.Assign):
        names = [target.id for target in node.targets if isinstance(target, ast.Name)]
        if names and all(name.startswith(('_MAIN_', '_MISSING_MAIN_', '_excel_path_locks')) for name in names):
            nodes.append(node)
app = Flask('home-excel-layout-regression')
namespace = dict(globals(), app=app)
exec(compile(ast.Module(body=nodes, type_ignores=[]), 'server.py', 'exec'), namespace)
app.add_url_rule('/api/save-excel', view_func=namespace['api_save_excel'], methods=['POST'])
client = app.test_client()

image_stream = io.BytesIO()
Image.new('RGBA', (120, 60), (30, 70, 110, 170)).save(image_stream, format='PNG')
png = image_stream.getvalue()
url = 'data:image/png;base64,' + base64.b64encode(png).decode('ascii')
target = str(Path(temporary) / 'home-layout.xlsx')
headers = [value for index, value in enumerate(namespace['_MAIN_COMPACT_EXCEL_HEADERS']) if index != 1]
row = ['now', 'PART-01', 'A5083', '19 x 220 x 410', 1050.25, 2140.75, 12, 38292, 'Includes material', 'Anodize']

def post(width, height, *, session=True, custom=False):
    payload = dict(filePath=target, headers=headers, row=row, thumbnailHeader='Image',
                   thumbnail=dict(dataUrl=url, width=width, height=height))
    if custom:
        payload['headers'] = ['Date', 'Workpiece Name', 'Material', 'Customer Field']
        payload['row'] = ['new', 'PART-CUSTOM', 'A5083', 123.45]
    if session:
        payload['sheetSessionId'] = '11111111-1111-4111-8111-111111111111'
    response = client.post('/api/save-excel', json=payload)
    assert response.status_code == 200, response.get_data(as_text=True)
    result = response.get_json()
    assert result.get('ok') is True, result
    return result['sheetName']

def inspect(sheet_name):
    book = load_workbook(target)
    sheet = book[sheet_name]
    with zipfile.ZipFile(target) as archive:
        drawing_names = [name for name in archive.namelist()
                         if re.fullmatch(r'xl/drawings/drawing\d+\.xml', name)]
        assert len(drawing_names) == 1, drawing_names
        drawing = ET.fromstring(archive.read(drawing_names[0]))
        ns = {'d': 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'}
        dimensions = []
        for anchor in drawing.findall('d:oneCellAnchor', ns):
            ext = anchor.find('d:ext', ns)
            dimensions.append([int(ext.attrib['cx']) / 9525, int(ext.attrib['cy']) / 9525])
        images = [archive.read(name) for name in archive.namelist()
                  if re.fullmatch(r'xl/media/image\d+\.png', name)]
        assert images and all(value == png for value in images), 'PNG source bytes must be retained'
    return book, sheet, dimensions

if scenario == 'fresh':
    name = post(120, 60)
    assert post(60, 60) == name
    assert post(60, 120) == name
    book, sheet, dimensions = inspect(name)
    assert sheet.column_dimensions['B'].width == 13.65
    assert [sheet.row_dimensions[index].height for index in (2, 3, 4)] == [68.25] * 3
    assert [sheet.cell(2, index).value for index in range(1, 12)] == [row[0], None] + row[1:]
    for index in (2, 3, 4):
        assert sheet.cell(index, 6).value == 1050.25
        assert sheet.cell(index, 7).value == 2140.75
        assert sheet.cell(index, 8).value == 12
        assert sheet.cell(index, 9).value == 38292
    assert len(dimensions) == 3
    assert Path(target + '.bak').exists()
    print(json.dumps(dict(dimensions=dimensions, column=sheet.column_dimensions['B'].width,
                          heights=[sheet.row_dimensions[index].height for index in (2, 3, 4)])))
else:
    book = Workbook()
    sheet = book.active
    sheet.title = 'Data'
    custom = scenario == 'custom'
    sheet.append(['Date', 'Image', 'Workpiece Name', 'Material', 'Customer Field'] if custom
                 else list(namespace['_MAIN_COMPACT_EXCEL_HEADERS']))
    old_row = ['old', None, 'OLD-PART', 'S45C', '=LEN(C2)'] if custom else [row[0], None] + row[1:]
    sheet.append(old_row)
    sheet.column_dimensions['B'].width = 25 if custom else 19.5
    sheet.row_dimensions[2].height = 123 if custom else 97.5
    image = ExcelImage(io.BytesIO(png))
    image.width, image.height = 117, 58.5
    sheet.add_image(image, 'B2')
    other = book.create_sheet('PDF Existing')
    other.append(['CUSTOMER', 876.5, '=B1*2'])
    other.column_dimensions['A'].width = 38
    other.row_dimensions[1].height = 55
    book.save(target)
    assert post(60, 120, session=False, custom=custom) == 'Data'
    reopened, result, dimensions = inspect('Data')
    assert result.column_dimensions['B'].width == (25 if custom else 19.5)
    assert result.row_dimensions[2].height == (123 if custom else 97.5)
    assert result.row_dimensions[3].height == 68.25
    assert [result.cell(2, index).value for index in range(1, len(old_row) + 1)] == old_row
    if custom:
        assert result['E3'].value == 123.45
    else:
        assert result['F3'].value == 1050.25 and result['G3'].value == 2140.75
        assert result['H3'].value == 12 and result['I3'].value == 38292
    preserved = reopened['PDF Existing']
    assert [preserved.cell(1, index).value for index in (1, 2, 3)] == ['CUSTOMER', 876.5, '=B1*2']
    assert preserved.column_dimensions['A'].width == 38
    assert preserved.row_dimensions[1].height == 55
    assert len(dimensions) == 2
    print(json.dumps(dict(dimensions=dimensions, column=result.column_dimensions['B'].width,
                          oldHeight=result.row_dimensions[2].height, newHeight=result.row_dimensions[3].height)))
`;

function runRoundtrip(scenario) {
  const python = findPythonExcelRuntime();
  assert.ok(python, 'a Python runtime with Flask, openpyxl and Pillow is required');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-home-thumbnail-layout-'));
  try {
    const stdout = execFileSync(python, ['-c', PYTHON_ROUNDTRIP, ROOT, directory, scenario], {
      cwd: directory,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        USERPROFILE: directory,
        LOCALAPPDATA: path.join(directory, 'LocalAppData'),
        ProgramData: path.join(directory, 'ProgramData')
      }
    });
    return JSON.parse(stdout.trim());
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function assertDimensions(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (const [index, dimensions] of actual.entries()) {
    for (let axis = 0; axis < 2; axis += 1) {
      assert.ok(Math.abs(dimensions[axis] - expected[index][axis]) < 1 / 9525,
        `image ${index + 1}, axis ${axis}: expected ${expected[index][axis]} px, got ${dimensions[axis]} px`);
    }
  }
}

test('Python Home Excel fallback saves 30% smaller wide, square and tall images without altering source PNG or prices', () => {
  const result = runRoundtrip('fresh');
  assertDimensions(result.dimensions, [[81.9, 40.95], [81.9, 81.9], [40.95, 81.9]]);
  assert.equal(result.column, 13.65);
  assert.deepEqual(result.heights, [68.25, 68.25, 68.25]);
});

test('Python Home Excel fallback preserves older larger images, rows and image-column space', () => {
  const result = runRoundtrip('older');
  assertDimensions(result.dimensions, [[117, 58.5], [40.95, 81.9]]);
  assert.equal(result.column, 19.5);
  assert.equal(result.oldHeight, 97.5);
  assert.equal(result.newHeight, 68.25);
});

test('Python Home Excel fallback preserves custom layout, formulas and unrelated worksheets', () => {
  const result = runRoundtrip('custom');
  assertDimensions(result.dimensions, [[117, 58.5], [40.95, 81.9]]);
  assert.equal(result.column, 25);
  assert.equal(result.oldHeight, 123);
  assert.equal(result.newHeight, 68.25);
});
