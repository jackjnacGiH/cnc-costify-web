'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pythonServer = ['server.py', 'step_geometry.py'].map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
const assembly = fs.readFileSync(path.join(root, 'Assembly_File.html'), 'utf8');

test('STEP stock and XCAF geometry expose exact finished-part surface area', () => {
    assert.match(pythonServer, /finished_surface_area\s*=\s*abs\(float\(area_props\.Mass\(\)\)\)/);
    assert.match(pythonServer, /'finished_volume_mm3': finished_volume,\s*'surface_area_mm2': finished_surface_area,/);
    assert.match(pythonServer, /def _assembly_shape_geometry\(shape\):[\s\S]*'surface_area_mm2': round\(float\(result\['surface_area_mm2'\]\), 3\)/);
    assert.match(pythonServer, /'units': \{'length': 'mm', 'volume': 'mm\^3', 'area': 'mm\^2', 'removal': 'percent'\}/);
});

test('Multi-Assembly maps, caches, restores, and invalidates exact STEP surface area', () => {
    assert.match(assembly, /finishedSurfaceAreaMm2:g\.surface_area_mm2/);
    assert.match(assembly, /finishedSurfaceAreaMm2:row\.finishedSurfaceAreaMm2/);
    assert.match(assembly, /finishedSurfaceAreaMm2:cached\.finishedSurfaceAreaMm2/);
    assert.match(assembly, /geometryManuallyEdited[\s\S]*next\.finishedSurfaceAreaMm2=null/);
    assert.match(assembly, /geometrySource:'pending'[\s\S]{0,180}finishedSurfaceAreaMm2:null/);
});

test('Multi-Assembly uses exact area only for current STEP geometry and falls back to stock area', () => {
    assert.match(assembly, /hasExactStepGeometry=row\.geometrySource==='step_exact'/);
    assert.match(assembly, /hasExactStepSurface=row\.geometrySource==='step_exact'/);
    assert.match(assembly, /machiningSurfaceAreaMm2=hasExactStepSurface\?exactFinishedSurfaceArea:stock\.area/);
    assert.match(assembly, /machiningSurfaceAreaSource=hasExactStepSurface\?'step_part':'stock_estimate'/);
    assert.match(assembly, /partSurfaceAreaMm2:hasExactStepSurface\?exactFinishedSurfaceArea:0/);
    assert.match(assembly, /stockSurfaceAreaMm2:stock\.area/);
});
