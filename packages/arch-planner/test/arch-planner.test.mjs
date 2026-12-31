import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera2D, aciToCss, DARK_THEME, LIGHT_THEME } from '../dist/index.js';

test('Camera2D: toWorld / toScreen round-trip and Y-axis inversion', () => {
	const cam = new Camera2D();
	cam.setViewport(1000, 600);
	cam.centerX = 2500;
	cam.centerY = 1500;
	cam.pxPerMm = 0.1;

	const screen = cam.toScreen([3500, 2500]);
	assert.ok(Math.abs(screen[0] - 600) < 1e-6);
	assert.ok(Math.abs(screen[1] - 200) < 1e-6);

	const back = cam.toWorld(screen[0], screen[1]);
	assert.ok(Math.abs(back[0] - 3500) < 1e-6);
	assert.ok(Math.abs(back[1] - 2500) < 1e-6);
});

test('Camera2D: zoomAt preserves world point under cursor', () => {
	const cam = new Camera2D();
	cam.setViewport(800, 600);
	const cursorX = 275;
	const cursorY = 410;
	const before = cam.toWorld(cursorX, cursorY);

	cam.zoomAt(cursorX, cursorY, 1.5);
	const after = cam.toWorld(cursorX, cursorY);

	assert.ok(Math.abs(after[0] - before[0]) < 1e-5);
	assert.ok(Math.abs(after[1] - before[1]) < 1e-5);
});

test('Camera2D: zoomExtents centers bounds with padding', () => {
	const cam = new Camera2D();
	cam.setViewport(1000, 500);
	cam.zoomExtents({ minX: 0, minY: 0, maxX: 10000, maxY: 4000 }, 50);

	assert.ok(Math.abs(cam.centerX - 5000) < 1e-6);
	assert.ok(Math.abs(cam.centerY - 2000) < 1e-6);
	const tl = cam.toScreen([0, 4000]);
	const br = cam.toScreen([10000, 0]);
	assert.ok(tl[0] >= 49.9 && tl[1] >= 49.9);
	assert.ok(br[0] <= 950.1 && br[1] <= 450.1);
});

test('aciToCss and themes return distinct dark/light readable colors', () => {
	assert.notEqual(aciToCss(7, false), aciToCss(7, true));
	assert.notEqual(DARK_THEME.background, LIGHT_THEME.background);
	assert.equal(aciToCss(2, false), '#facc15');
	assert.equal(aciToCss(2, true), '#d97706');
});
