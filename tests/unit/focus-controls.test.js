import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv } from '../helpers/browser-env.js';

installBrowserEnv();
const {
    getTouchDistance,
    getTouchMidpoint,
    computePinchZoom
} = await import('../../js/focus-controls.js');

test('getTouchDistance and getTouchMidpoint compute exact 2-finger geometry', () => {
    const t1 = { clientX: 100, clientY: 200 };
    const t2 = { clientX: 160, clientY: 280 };

    assert.equal(getTouchDistance(t1, t2), 100);
    assert.deepEqual(getTouchMidpoint(t1, t2), { clientX: 130, clientY: 240 });
});

test('computePinchZoom scales proportionally and clamps within [0.5, 3.0]', () => {
    // Pinch out (fingers spread 100 -> 150) zooms in 1.0 -> 1.5
    assert.equal(computePinchZoom(1.0, 100, 150), 1.5);

    // Pinch in (fingers close 200 -> 100) zooms out 1.4 -> 0.7
    assert.equal(computePinchZoom(1.4, 200, 100), 0.7);

    // Clamps to bounds [0.5, 3.0]
    assert.equal(computePinchZoom(1.0, 100, 500), 3.0);
    assert.equal(computePinchZoom(1.0, 200, 20), 0.5);

    // Guards tiny (< 10px) or invalid distances
    assert.equal(computePinchZoom(1.25, 5, 100), 1.25);
    assert.equal(computePinchZoom(1.25, 100, 0), 1.25);
});
