/**
 * Layer 0 — Static & Sanity Checks (Zero external dependencies)
 *
 * Verifies:
 *   1. JS syntax (`node --check`) across js/, api/, api/_lib/
 *   2. Python syntax (`python3 -m py_compile`) for launcher.py and sync.py
 *   3. Local ES module relative imports resolve to real files
 *   4. Static DOM ID contract: getElementById('...') calls in js/ exist in index.html or are dynamically created in js/
 *   5. Public score fixture integrity (scores/sample.abc only — never reads personal scores)
 *   6. Feature matrix links marked "Covered" point to existing test files
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
let passed = 0;
let failed = 0;

function pass(label) {
    passed++;
    console.log(`  ✓ ${label}`);
}

function fail(label, details) {
    failed++;
    console.error(`  ✗ ${label}`);
    if (details) {
        for (const line of details) {
            console.error(`      ${line}`);
        }
    }
}

function listJsFiles(dir) {
    const absDir = path.join(ROOT, dir);
    if (!fs.existsSync(absDir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...listJsFiles(rel));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            results.push(rel);
        }
    }
    return results.sort();
}

console.log('Layer 0 — Piano Studio Sanity Checks\n');

// 1. JS syntax checks
const jsFiles = [...listJsFiles('js'), ...listJsFiles('api')];
const jsErrors = [];
for (const file of jsFiles) {
    try {
        execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
    } catch (err) {
        jsErrors.push(`${file}: ${err.stderr?.toString().trim() || err.message}`);
    }
}
if (jsErrors.length === 0) {
    pass(`JS syntax valid across ${jsFiles.length} files`);
} else {
    fail(`JS syntax check failed (${jsErrors.length} file(s))`, jsErrors);
}

// 2. Python syntax checks
const pyFiles = ['launcher.py', 'sync.py'].filter(f => fs.existsSync(path.join(ROOT, f)));
const pyErrors = [];
for (const file of pyFiles) {
    try {
        execFileSync('python3', ['-m', 'py_compile', path.join(ROOT, file)], { stdio: 'pipe' });
    } catch (err) {
        pyErrors.push(`${file}: ${err.stderr?.toString().trim() || err.message}`);
    }
}
if (pyErrors.length === 0) {
    pass(`Python syntax valid across ${pyFiles.length} files`);
} else {
    fail(`Python syntax check failed`, pyErrors);
}

// 3. Local ES module import resolution check
const importErrors = [];
const importRegex = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;
for (const file of jsFiles) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const dir = path.dirname(path.join(ROOT, file));
    let match;
    while ((match = importRegex.exec(content)) !== null) {
        const spec = match[1] || match[2];
        const resolved = path.resolve(dir, spec);
        if (!fs.existsSync(resolved)) {
            importErrors.push(`${file} imports missing module "${spec}"`);
        }
    }
}
if (importErrors.length === 0) {
    pass('All relative ES module imports resolve to existing files');
} else {
    fail('Broken relative ES module imports detected', importErrors);
}

// 4. DOM ID contract check
const htmlPath = path.join(ROOT, 'index.html');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');
const htmlIds = new Set();
for (const m of htmlContent.matchAll(/\bid=["']([^"']+)["']/g)) {
    htmlIds.add(m[1]);
}

const dynamicIds = new Set();
const jsAppFiles = listJsFiles('js');
for (const file of jsAppFiles) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of content.matchAll(/\.id\s*=\s*['"]([^'"]+)['"]/g)) {
        dynamicIds.add(m[1]);
    }
    for (const m of content.matchAll(/\bid=["']([^"'${}]+)["']/g)) {
        dynamicIds.add(m[1]);
    }
    for (const m of content.matchAll(/setAttribute\(\s*['"]id['"]\s*,\s*['"]([^'"]+)['"]\s*\)/g)) {
        dynamicIds.add(m[1]);
    }
}

// Null-checked optional hooks for focus toolbar controls that may be absent in index.html
const OPTIONAL_DOM_IDS = new Set(['btn-focus-keys', 'btn-focus-wait']);

const missingDomIds = [];
for (const file of jsAppFiles) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of content.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const id = m[1];
        if (!htmlIds.has(id) && !dynamicIds.has(id) && !OPTIONAL_DOM_IDS.has(id)) {
            missingDomIds.push(`${file}: getElementById('${id}') not found in index.html or JS creators`);
        }
    }
}
if (missingDomIds.length === 0) {
    pass('All static getElementById() references exist in index.html or JS creators');
} else {
    fail('Missing DOM ID references detected', missingDomIds);
}

// 5. Public score fixture integrity (scores/sample.abc only)
const samplePath = path.join(ROOT, 'scores', 'sample.abc');
const sampleErrors = [];
if (!fs.existsSync(samplePath)) {
    sampleErrors.push('scores/sample.abc is missing');
} else {
    const sample = fs.readFileSync(samplePath, 'utf8').trim();
    if (!sample) sampleErrors.push('scores/sample.abc is empty');
    if (!/^X:\s*\d+/m.test(sample)) sampleErrors.push('scores/sample.abc missing X: header');
    if (!/^T:\s*\S+/m.test(sample)) sampleErrors.push('scores/sample.abc missing T: title header');
}
if (sampleErrors.length === 0) {
    pass('Public fixture scores/sample.abc is valid');
} else {
    fail('Public fixture scores/sample.abc failed integrity check', sampleErrors);
}

// 6. Feature Matrix link check for Covered rows
const matrixPath = path.join(ROOT, 'tests', 'FEATURE_MATRIX.md');
const matrixErrors = [];
let coveredRows = 0;
if (!fs.existsSync(matrixPath)) {
    matrixErrors.push('tests/FEATURE_MATRIX.md is missing');
} else {
    const lines = fs.readFileSync(matrixPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
        if (!line.startsWith('|') || !line.includes('| Covered |')) continue;
        coveredRows++;
        const matches = [...line.matchAll(/`(tests\/[^`]+)`/g)];
        if (matches.length === 0) {
            matrixErrors.push(`Covered row missing test file path: ${line}`);
        }
        for (const m of matches) {
            const relTest = m[1];
            if (!fs.existsSync(path.join(ROOT, relTest))) {
                matrixErrors.push(`Missing test file referenced by FEATURE_MATRIX.md: ${relTest}`);
            }
        }
    }
}
if (matrixErrors.length === 0) {
    pass(`FEATURE_MATRIX.md links valid (${coveredRows} Covered rows checked)`);
} else {
    fail('FEATURE_MATRIX.md link check failed', matrixErrors);
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
    process.exit(1);
}
