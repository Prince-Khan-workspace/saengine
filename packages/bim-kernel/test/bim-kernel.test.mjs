import assert from 'node:assert/strict';
import test from 'node:test';
import {
	buildAutoDimensionChains,
	buildBuildingElevation,
	buildBuildingSection,
	buildMultiStoryBuildingElevation,
	buildMultiStoryBuildingSection,
	buildDefaultCalloutMarkers,
	buildSheetIndexRows,
	buildSheetSchedules,
	buildStructuralGridBubbles,
	buildWallElevation,
	buildWallGraph,
	buildWalls3DGeometry,
	clampWindowSill,
	classifyWallHatch,
	computeMiteredWalls,
	createDefaultDrawingSet,
	DEFAULT_SHEET_CONFIG,
	DEFAULT_SNAP_SETTINGS,
	detectRooms,
	exportDrawingSetToPdf,
	exportSheetToDxf,
	exportSheetToPdf,
	formatAreaM2,
	generatePolygonHatchSegments,
	modelToPaperMm,
	moveWallNode,
	offsetWallSegment,
	openingTempDimensions,
	parseCadCommand,
	parseLengthInput,
	resolveOpenings,
	resolveSheetLayout,
	resolveSnap,
	sanitizePersistedDrawingSet,
	slideOpeningAlongWall,
	wallTempDimensions,
} from '../dist/index.js';

const wallTypes = new Map([
	['W250', {
		id: 'W250',
		name: '250mm Brick + Plaster',
		layers: [
			{ material: 'Cement Plaster', thickness: 12.5 },
			{ material: 'Clay Brick', thickness: 225 },
			{ material: 'Cement Plaster', thickness: 12.5 },
		],
	}],
	['W125', {
		id: 'W125',
		name: '125mm Partition',
		layers: [
			{ material: 'Gypsum Plaster', thickness: 12.5 },
			{ material: 'Brick', thickness: 100 },
			{ material: 'Gypsum Plaster', thickness: 12.5 },
		],
	}],
]);

const doorTypes = new Map([
	['D900', { id: 'D900', name: 'Single 900', style: 'single', width: 900, height: 2100, frame: 50, swing: 'left' }],
]);

const windowTypes = new Map([
	['WIN1200', { id: 'WIN1200', name: 'Casement 1200', style: 'casement', width: 1200, height: 1200, sill: 900, frame: 50 }],
]);

test('L-corner wall mitering computes exact outer/inner corners and 3 layer polygons', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[4000, 0], [4000, 3000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	assert.equal(graph.nodes.length, 3, 'shared corner should weld into one node');
	assert.equal(graph.segments.length, 2);

	const mitered = computeMiteredWalls(graph);
	const w1 = mitered[0];
	assert.equal(w1.layerPolygons.length, 3);
	assert.equal(w1.layerPolygons[0].role, 'finish');
	assert.equal(w1.layerPolygons[1].role, 'core');
	assert.equal(w1.layerPolygons[2].role, 'finish');

	// At (4000, 0), W1 goes East (normal +Y, left=+125, right=-125) and W2 goes North (normal -X, left=-125, right=+125).
	// Inner corner (W1 endLeft) should miter to (3875, 125); outer corner (W1 endRight) to (4125, -125).
	const [, endLeft, endRight] = w1.outline;
	assert.ok(Math.abs(endLeft[0] - 3875) < 1e-3 && Math.abs(endLeft[1] - 125) < 1e-3, `got ${endLeft}`);
	assert.ok(Math.abs(endRight[0] - 4125) < 1e-3 && Math.abs(endRight[1] - (-125)) < 1e-3, `got ${endRight}`);
});

test('connected corner drag stretches both walls meeting at the node', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[4000, 0], [4000, 3000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	const corner = graph.nodes.find(n => n.point[0] === 4000 && n.point[1] === 0);
	assert.ok(corner);

	const moved = moveWallNode(walls, graph, corner.id, [4500, 200]);
	assert.deepEqual(moved[0].path[1], [4500, 200]);
	assert.deepEqual(moved[1].path[0], [4500, 200]);
});

test('parallel wall offset shifts segment perpendicular and stretches connected walls', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[4000, 0], [4000, 3000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	// W1 normal is (0, 1); offsetting by +500 moves W1 to Y=500 and adjusts W2 start to (4000, 500)
	const next = offsetWallSegment(walls, graph, 'W1:0', 500);
	assert.deepEqual(next[0].path, [[0, 500], [4000, 500]]);
	assert.deepEqual(next[1].path[0], [4000, 500]);
});

test('openings cut wall solid spans, compute jamb distances, and slide safely', () => {
	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] }];
	const doors = [{ id: 'D1', type: 'D900', wall: 'W1', offset: 1500, flip: false }];
	const windows = [{ id: 'WIN1', type: 'WIN1200', wall: 'W1', offset: 3000 }];

	const graph = buildWallGraph(walls, wallTypes);
	const { openings, cutoutsBySegment } = resolveOpenings(graph, doors, windows, doorTypes, windowTypes);
	assert.equal(openings.length, 2);

	const mitered = computeMiteredWalls(graph, cutoutsBySegment);
	// Solid spans: [0, 1050], [1950, 2400], [3600, 4000]
	assert.deepEqual(mitered[0].solidSpans, [[0, 1050], [1950, 2400], [3600, 4000]]);

	const d1 = openings.find(o => o.id === 'D1');
	assert.equal(d1.distFromStart, 1050);
	assert.equal(d1.distFromEnd, 2050);

	const dims = openingTempDimensions(d1, graph.segments[0]);
	assert.equal(dims.length, 2);
	assert.equal(dims[0].valueMm, 1050);

	// Sliding past the start clamps to halfWidth + 50mm margin = 500mm
	const clamped = slideOpeningAlongWall(graph, 'W1', 900, [-500, 0]);
	assert.equal(clamped, 500);

	// Elevation projection
	const elev = buildWallElevation(walls[0], openings, 3000);
	assert.equal(elev.lengthMm, 4000);
	assert.equal(elev.openings.length, 2);
	assert.equal(elev.openings[1].yBottomMm, 900);
	assert.equal(elev.openings[1].yTopMm, 2100);
	assert.equal(clampWindowSill(2500, 1200, 3000), 1750);
});

test('snapping resolves endpoints, polar angles, and OTRACK guides', () => {
	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] }];
	const graph = buildWallGraph(walls, wallTypes);

	const endSnap = resolveSnap([3950, 40], { graph }, { ...DEFAULT_SNAP_SETTINGS, radiusMm: 100 });
	assert.equal(endSnap.kind, 'endpoint');
	assert.deepEqual(endSnap.point, [4000, 0]);

	const polarSnap = resolveSnap([1000, 980], { graph, basePoint: [0, 0] }, { ...DEFAULT_SNAP_SETTINGS, radiusMm: 100, polar: true, polarStepDeg: 45, otrack: false });
	assert.equal(polarSnap.kind, 'polar');
	assert.ok(Math.abs(polarSnap.point[0] - polarSnap.point[1]) < 1e-2);

	const trackSnap = resolveSnap([3990, 2000], { graph, basePoint: [0, 2000] }, { ...DEFAULT_SNAP_SETTINGS, radiusMm: 100, polar: false, otrack: true });
	assert.equal(trackSnap.kind, 'otrack');
	assert.equal(trackSnap.point[0], 4000);
	assert.ok(trackSnap.guides.length >= 1);
});

test('parseLengthInput handles metric and imperial formats', () => {
	assert.equal(parseLengthInput('3500'), 3500);
	assert.equal(parseLengthInput('3.5m'), 3500);
	assert.equal(parseLengthInput('350 cm'), 3500);
	assert.equal(parseLengthInput("10'"), 3048);
	assert.equal(parseLengthInput("10'6\""), 3200.4);
	assert.equal(parseLengthInput(''), undefined);
	assert.equal(parseLengthInput('-500'), undefined);

	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [4000, 0]] }];
	const graph = buildWallGraph(walls, wallTypes);
	const wDims = wallTempDimensions(graph.segments[0]);
	assert.equal(wDims[0].label, '4000 mm');
});

test('buildWalls3DGeometry generates wall faces with polygonal door and window cutouts', () => {
	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [5000, 0]] }];
	const doors = [{ id: 'D1', type: 'D900', wall: 'W1', offset: 1200 }];
	const windows = [{ id: 'WIN1', type: 'WIN1200', wall: 'W1', offset: 3500, sill: 900 }];
	const elevations = new Map([['GF', 0], ['1F', 3200]]);

	const geom = buildWalls3DGeometry({
		walls,
		doors,
		windows,
		wallTypes,
		doorTypes,
		windowTypes,
		elevations,
	});

	const wallFaces = geom.faces.filter(f => f.entityKind === 'walls');
	assert.equal(wallFaces.length, 3);
	const sideFaces = wallFaces.filter(f => !f.id.endsWith(':top'));
	assert.equal(sideFaces.length, 2);
	assert.equal(sideFaces[0].openings.length, 2);
	assert.equal(sideFaces[1].openings.length, 2);
	assert.equal(sideFaces[0].outline[2][2], 3200);

	assert.equal(geom.faces.filter(f => f.entityKind === 'doors').length, 1);
	assert.equal(geom.faces.filter(f => f.entityKind === 'windows').length, 1);
});

test('parseCadCommand parses tool aliases, actions, coordinates, polar, and direct distances', () => {
	assert.deepEqual(parseCadCommand('W'), { kind: 'tool', tool: 'wall' });
	assert.deepEqual(parseCadCommand('door'), { kind: 'tool', tool: 'door' });
	assert.deepEqual(parseCadCommand('3d'), { kind: 'action', action: 'toggle3d' });
	assert.deepEqual(parseCadCommand('ze'), { kind: 'action', action: 'zoomExtents' });
	assert.deepEqual(parseCadCommand('4000,3000'), { kind: 'point', mode: 'absolute', xMm: 4000, yMm: 3000 });
	assert.deepEqual(parseCadCommand('@3.5m,-2m'), { kind: 'point', mode: 'relative', xMm: 3500, yMm: -2000 });
	assert.deepEqual(parseCadCommand('@4000<45'), { kind: 'polar', distanceMm: 4000, angleDeg: 45 });
	assert.deepEqual(parseCadCommand("10'"), { kind: 'distance', distanceMm: 3048 });
	assert.equal(parseCadCommand('notacommand').kind, 'unknown');
});

test('paperSpace resolves 1:N scale, projects exact mm, and exports valid vector PDF & DXF', () => {
	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000]] }];
	const doors = [{ id: 'D1', type: 'D900', wall: 'W1', offset: 1500 }];
	const windows = [{ id: 'WIN1', type: 'WIN1200', wall: 'W1', offset: 4000, sill: 900 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, doors, windows, doorTypes, windowTypes);
	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };

	const cfg = { ...DEFAULT_SHEET_CONFIG, paperSize: 'A3', scale: 100 };
	const layout = resolveSheetLayout(cfg, bounds);
	assert.equal(layout.widthMm, 420);
	assert.equal(layout.heightMm, 297);
	assert.equal(layout.scaleDenominator, 100);

	// 1000 mm in model space must measure exactly 10.0 mm on paper at 1:100
	const p0 = modelToPaperMm([0, 0], layout);
	const p1 = modelToPaperMm([1000, 0], layout);
	assert.ok(Math.abs((p1[0] - p0[0]) - 10) < 1e-6);

	const pdfBytes = exportSheetToPdf(cfg, { miteredWalls, openings: resolved.openings, bounds });
	const pdfText = new TextDecoder().decode(pdfBytes);
	assert.ok(pdfText.startsWith('%PDF-1.4'));
	assert.ok(pdfText.includes('%%EOF'));
	assert.ok(pdfText.includes('SCALE 1:100'));
	assert.ok(pdfText.includes('A-101'));

	const dxfText = exportSheetToDxf(cfg, { miteredWalls, openings: resolved.openings, bounds });
	assert.ok(dxfText.includes('AC1009'));
	assert.ok(dxfText.includes('A-WALL'));
	assert.ok(dxfText.includes('A-DOOR'));
	assert.ok(dxfText.includes('A-GLAZ'));
	assert.ok(dxfText.includes('A-ANNO-TBLK'));
	assert.ok(dxfText.trimEnd().endsWith('EOF'));
});

test('detailing classifies wall hatches, clips hatch lines inside polygons, and builds exterior dimension chains', () => {
	assert.equal(classifyWallHatch('Clay Brick'), 'brick');
	assert.equal(classifyWallHatch('Reinforced Concrete'), 'concrete');
	assert.equal(classifyWallHatch('Mineral Wool Insulation'), 'insulation');
	assert.equal(classifyWallHatch('Cement Plaster', 'finish'), 'none');

	const rect = [[0, 0], [2000, 0], [2000, 250], [0, 250]];
	const brickHatch = generatePolygonHatchSegments(rect, 'brick', 100);
	const concHatch = generatePolygonHatchSegments(rect, 'concrete', 100);
	assert.ok(brickHatch.length >= 10);
	assert.ok(concHatch.length > brickHatch.length);
	for (const seg of brickHatch) {
		assert.ok(seg.a[0] >= -1e-3 && seg.a[0] <= 2000.001);
		assert.ok(seg.a[1] >= -1e-3 && seg.a[1] <= 250.001);
	}

	const walls = [{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] }];
	const doors = [{ id: 'D1', type: 'D900', wall: 'W1', offset: 1800 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, doors, [], doorTypes, windowTypes);
	const dims = buildAutoDimensionChains(graph, resolved.openings, { minX: 0, minY: 0, maxX: 6000, maxY: 4000 });
	assert.ok(dims.some(d => d.id === 'autodims:south:overall' && d.valueMm === 6000));
	assert.ok(dims.some(d => d.id === 'autodims:west:overall' && d.valueMm === 4000));
	assert.ok(dims.some(d => d.tier === 1 && d.orientation === 'horizontal'));
});

test('detectRooms extracts multi-room polygons across T-junctions with clear areas (m2/ft2) and interior clear dims', () => {
	// 6000x4000 perimeter split by an interior T-junction partition at X=3500
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	const rooms = detectRooms(graph, 'si', [
		{ name: 'Living Room', position: [1500, 2000] },
		{ name: 'Bedroom', position: [4800, 2000] },
	]);
	assert.equal(rooms.length, 2);
	const living = rooms.find(r => r.name === 'Living Room');
	const bedroom = rooms.find(r => r.name === 'Bedroom');
	assert.ok(living && bedroom);
	// Gross centerline areas: 3.5*4 = 14.0 m2 and 2.5*4 = 10.0 m2
	assert.ok(Math.abs(living.grossAreaM2 - 14.0) < 0.05);
	assert.ok(Math.abs(bedroom.grossAreaM2 - 10.0) < 0.05);
	// Clear interior width subtracts 250 mm (125 mm on each side): 3500 - 250 = 3250, 2500 - 250 = 2250
	assert.equal(living.clearWidthMm, 3250);
	assert.equal(living.clearDepthMm, 3750);
	assert.equal(bedroom.clearWidthMm, 2250);
	assert.ok(living.areaLabel.endsWith('m²'));
	assert.ok(formatAreaM2(10, 'imperial').endsWith('ft²'));

	const miteredWalls = computeMiteredWalls(graph, new Map());
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const pdfText = new TextDecoder().decode(exportSheetToPdf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: [], bounds, detectedRooms: rooms }));
	assert.ok(pdfText.includes('Living Room'));
	assert.ok(pdfText.includes('Bedroom'));
	const dxfText = exportSheetToDxf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: [], bounds, detectedRooms: rooms });
	assert.ok(dxfText.includes('A-AREA-IDEN'));
	assert.ok(dxfText.includes('Living Room'));
});

test('annotations build structural grid bubbles (A,B,C / 1,2,3) and Section/Elevation callouts for PDF & DXF', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const gridAxes = buildStructuralGridBubbles(graph, bounds);
	const xLabels = gridAxes.filter(g => g.orientation === 'x').map(g => g.label);
	const yLabels = gridAxes.filter(g => g.orientation === 'y').map(g => g.label);
	assert.deepEqual(xLabels, ['A', 'B', 'C']);
	assert.deepEqual(yLabels, ['1', '2']);

	const callouts = buildDefaultCalloutMarkers(bounds);
	assert.equal(callouts.length, 6);
	assert.ok(callouts.some(c => c.kind === 'section' && c.label === 'A' && c.sheetRef === 'A-301'));
	assert.ok(callouts.some(c => c.kind === 'section' && c.label === 'B' && c.sheetRef === 'A-302'));
	assert.ok(callouts.some(c => c.kind === 'elevation' && c.label === 'N' && c.sheetRef === 'A-201'));

	const miteredWalls = computeMiteredWalls(graph, new Map());
	const pdfText = new TextDecoder().decode(exportSheetToPdf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: [], bounds, gridAxes, callouts }));
	assert.ok(pdfText.includes('(A-301)'));
	assert.ok(pdfText.includes('(A-201)'));
	const dxfText = exportSheetToDxf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: [], bounds, gridAxes, callouts });
	assert.ok(dxfText.includes('A-ANNO-SYMB'));
	assert.ok(dxfText.includes('CIRCLE'));
});

test('schedules aggregate doors, windows, and room areas and plot tables into PDF & DXF', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const doors = [
		{ id: 'D1', type: 'D900', wall: 'W1', offset: 1200 },
		{ id: 'D2', type: 'D900', wall: 'W2', offset: 1500 },
	];
	const windows = [{ id: 'WN1', type: 'WN1200', wall: 'W1', offset: 4500, sill: 900 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, doors, windows, doorTypes, windowTypes);
	const rooms = detectRooms(graph, 'si', [{ name: 'Living', position: [1500, 2000] }, { name: 'Bed', position: [4800, 2000] }]);
	const schedules = buildSheetSchedules(resolved.openings, rooms, 'si', doorTypes, windowTypes);
	assert.equal(schedules.totalDoorCount, 2);
	assert.equal(schedules.totalWindowCount, 1);
	assert.equal(schedules.openings.length, 2);
	assert.equal(schedules.openings[0].mark, 'D1');
	assert.equal(schedules.openings[0].count, 2);
	assert.equal(schedules.openings[1].mark, 'W1');
	assert.equal(schedules.rooms.length, 2);
	assert.ok(schedules.totalClearAreaM2 > 18);

	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const pdfText = new TextDecoder().decode(exportSheetToPdf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: resolved.openings, bounds, detectedRooms: rooms, schedules }));
	assert.ok(pdfText.includes('(ROOM AREA SCHEDULE)'));
	assert.ok(pdfText.includes('(DOOR & WINDOW SCHEDULE)'));
	const dxfText = exportSheetToDxf(DEFAULT_SHEET_CONFIG, { miteredWalls, openings: resolved.openings, bounds, detectedRooms: rooms, schedules });
	assert.ok(dxfText.includes('A-ANNO-SCHD'));
	assert.ok(dxfText.includes('ROOM AREA SCHEDULE'));
	assert.ok(dxfText.includes('DOOR & WINDOW SCHEDULE'));
});

test('buildBuildingSection slices walls along Section A-A and projects north openings & grid markers', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const windows = [{ id: 'WN1', type: 'WN1200', wall: 'W1', offset: 12000, sill: 900 }]; // North wall
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, [], windows, doorTypes, windowTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const gridAxes = buildStructuralGridBubbles(graph, bounds);
	const sec = buildBuildingSection(graph, resolved.openings, bounds, 3000, 2000, gridAxes);
	assert.equal(sec.label, 'SECTION A-A');
	assert.equal(sec.cutWalls.length, 3); // Left exterior, center partition, right exterior
	assert.equal(sec.gridMarkers.length, 3); // A, B, C
	assert.equal(sec.openings.length, 1);
	assert.equal(sec.openings[0].sillMm, 900);
	assert.equal(sec.openings[0].headMm, 2100);
	assert.equal(parseCadCommand('SEC').action, 'toggleSection');
});

test('paperSpace plots Section A-A as a scaled viewport in plan+section and section-only PDF & DXF', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const windows = [{ id: 'WN1', type: 'WN1200', wall: 'W1', offset: 12000, sill: 900 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, [], windows, doorTypes, windowTypes);
	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const gridAxes = buildStructuralGridBubbles(graph, bounds);
	const section = buildBuildingSection(graph, resolved.openings, bounds, 3000, 2000, gridAxes);

	const splitCfg = { ...DEFAULT_SHEET_CONFIG, viewportMode: 'plan+section' };
	const splitLayout = resolveSheetLayout(splitCfg, bounds, false, section);
	assert.ok(splitLayout.sectionViewport);
	assert.ok(splitLayout.viewport.y >= splitLayout.sectionViewport.y + splitLayout.sectionViewport.h);

	const splitPdf = new TextDecoder().decode(exportSheetToPdf(splitCfg, { miteredWalls, openings: resolved.openings, bounds, gridAxes, section }));
	assert.ok(splitPdf.startsWith('%PDF-1.4'));
	assert.ok(splitPdf.includes('FLOOR PLAN'));
	assert.ok(splitPdf.includes('SECTION A-A'));
	assert.ok(splitPdf.includes('FFL'));

	const splitDxf = exportSheetToDxf(splitCfg, { miteredWalls, openings: resolved.openings, bounds, gridAxes, section });
	assert.ok(splitDxf.includes('A-SECT-WALL'));
	assert.ok(splitDxf.includes('A-SECT-SLAB'));
	assert.ok(splitDxf.includes('A-SECT-OPEN'));
	assert.ok(splitDxf.includes('SECTION A-A'));

	const secOnlyCfg = { ...DEFAULT_SHEET_CONFIG, viewportMode: 'section' };
	const secOnlyPdf = new TextDecoder().decode(exportSheetToPdf(secOnlyCfg, { miteredWalls, openings: resolved.openings, bounds, gridAxes, section }));
	assert.ok(secOnlyPdf.includes('SECTION A-A'));
	assert.ok(!secOnlyPdf.includes('1  FLOOR PLAN'));
});

test('buildMultiStoryBuildingSection stacks all stories with floor-to-floor slabs, datums, and openings', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 4000]] },
	];
	const windows = [{ id: 'WN1', type: 'WN1200', wall: 'W1', offset: 12000, sill: 900 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, [], windows, doorTypes, windowTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const gridAxes = buildStructuralGridBubbles(graph, bounds);

	const multi = buildMultiStoryBuildingSection([
		{ id: 'GF', name: 'GF', elevationMm: 0, heightMm: 3000, graph, openings: resolved.openings },
		{ id: 'L2', name: 'L2', elevationMm: 3000, heightMm: 3000, graph, openings: resolved.openings },
		{ id: 'L3', name: 'L3', elevationMm: 6000, heightMm: 3000, graph, openings: resolved.openings },
	], bounds, 2000, gridAxes);

	assert.equal(multi.storyCount, 3);
	assert.equal(multi.slabs.length, 4);
	assert.equal(multi.datums.length, 5);
	assert.equal(multi.cutWalls.length, 9);
	assert.equal(multi.openings.length, 3);
	assert.equal(multi.openings[0].sillMm, 900);
	assert.equal(multi.openings[1].sillMm, 3900);
	assert.equal(multi.openings[2].sillMm, 6900);
	assert.equal(multi.roofElevationMm, 9150);

	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const secCfg = { ...DEFAULT_SHEET_CONFIG, viewportMode: 'section' };
	const pdf = new TextDecoder().decode(exportSheetToPdf(secCfg, { miteredWalls, openings: resolved.openings, bounds, gridAxes, section: multi }));
	assert.ok(pdf.includes('GF'));
	assert.ok(pdf.includes('L2'));
	assert.ok(pdf.includes('L3'));
	assert.ok(pdf.includes('ROOF'));
});

test('custom sectionCutY repositions Section A-A callout markers and updates sliced section geometry', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[3500, 0], [3500, 2000]] }, // Half-depth partition only in lower half
	];
	const graph = buildWallGraph(walls, wallTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };

	const calloutsLow = buildDefaultCalloutMarkers(bounds, 1000);
	const secCallout = calloutsLow.find(c => c.kind === 'section');
	assert.ok(secCallout);
	assert.equal(secCallout.cutStart[1], 1000);
	assert.equal(secCallout.center[1], 1000);
	assert.equal(secCallout.secondaryCenter[1], 1000);

	const secLow = buildBuildingSection(graph, [], bounds, 3000, 1000);
	assert.equal(secLow.cutWalls.length, 3); // Cuts left, partition W2, and right

	const secHigh = buildBuildingSection(graph, [], bounds, 3000, 3200);
	assert.equal(secHigh.cutWalls.length, 2); // Above W2, cuts only left & right exterior walls
});

test('vertical Section B-B callout, slicing, CAD alias, and Paper Space PDF/DXF plotting', () => {
	const walls = [
		{ id: 'W1', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0], [6000, 4000], [0, 4000], [0, 0]] },
		{ id: 'W2', type: 'W250', base: 'GF', path: [[0, 2000], [2500, 2000]] }, // Horizontal partition only in left half
	];
	const graph = buildWallGraph(walls, wallTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const grids = buildStructuralGridBubbles(graph, bounds);

	const callouts = buildDefaultCalloutMarkers(bounds, 1000, 1500);
	const secB = callouts.find(c => c.id === 'callout:section:B');
	assert.ok(secB);
	assert.equal(secB.label, 'B');
	assert.equal(secB.sheetRef, 'A-302');
	assert.equal(secB.cutStart[0], 1500);
	assert.equal(secB.cutEnd[0], 1500);
	assert.deepEqual(secB.viewDir, [1, 0]);

	const projLeft = buildBuildingSection(graph, [], bounds, 3000, 1500, grids, 'B');
	assert.equal(projLeft.axis, 'B');
	assert.equal(projLeft.label, 'SECTION B-B');
	assert.equal(projLeft.viewDirectionLabel, 'Looking East');
	assert.equal(projLeft.cutWalls.length, 3); // South, mid partition W2, and North
	assert.ok(projLeft.gridMarkers.some(g => g.label === '1'));

	const projRight = buildBuildingSection(graph, [], bounds, 3000, 4500, grids, 'B');
	assert.equal(projRight.cutWalls.length, 2); // Right of W2, cuts only South & North walls

	assert.deepEqual(parseCadCommand('BB'), { kind: 'action', action: 'toggleSectionB' });
	assert.deepEqual(parseCadCommand('SECB'), { kind: 'action', action: 'toggleSectionB' });

	const miteredWalls = computeMiteredWalls(graph);
	const pdfBytes = exportSheetToPdf(
		{ ...DEFAULT_SHEET_CONFIG, viewportMode: 'plan+sectionB' },
		{ miteredWalls, openings: [], bounds, sectionB: projLeft, gridAxes: grids, callouts },
	);
	const pdfText = new TextDecoder('latin1').decode(pdfBytes);
	assert.ok(pdfText.includes('SECTION B-B'));

	const dxf = exportSheetToDxf(
		{ ...DEFAULT_SHEET_CONFIG, viewportMode: 'sectionB' },
		{ miteredWalls, openings: [], bounds, sectionB: projLeft, gridAxes: grids, callouts },
	);
	assert.ok(dxf.includes('A-SECT-WALL'));
	assert.ok(dxf.includes('SECTION B-B'));
});

test('Building Elevations (N/S/E/W) project multi-story facades, openings, grids, CAD aliases, and PDF/DXF sheets', () => {
	const walls = [
		{ id: 'W_S', type: 'W250', base: 'GF', path: [[0, 0], [6000, 0]] },
		{ id: 'W_E', type: 'W250', base: 'GF', path: [[6000, 0], [6000, 4000]] },
		{ id: 'W_N', type: 'W250', base: 'GF', path: [[6000, 4000], [0, 4000]] },
		{ id: 'W_W', type: 'W250', base: 'GF', path: [[0, 4000], [0, 0]] },
	];
	const doors = [{ id: 'D1', type: 'D900', wall: 'W_S', offset: 3000 }];
	const windows = [{ id: 'WIN1', type: 'WIN1200', wall: 'W_E', offset: 2000, sill: 900 }];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, doors, windows, doorTypes, windowTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const grids = buildStructuralGridBubbles(graph, bounds);

	const stories = [
		{ id: 'GF', name: 'GF', elevationMm: 0, heightMm: 3000, graph, openings: resolved.openings },
		{ id: 'L2', name: 'L2', elevationMm: 3000, heightMm: 3000, graph, openings: resolved.openings },
	];
	const elevN = buildMultiStoryBuildingElevation(stories, bounds, 'N', grids);
	const elevS = buildMultiStoryBuildingElevation(stories, bounds, 'S', grids);
	const elevE = buildMultiStoryBuildingElevation(stories, bounds, 'E', grids);
	const elevW = buildMultiStoryBuildingElevation(stories, bounds, 'W', grids);

	assert.equal(elevN.label, 'NORTH ELEVATION');
	assert.equal(elevN.sheetRef, 'A-201');
	assert.equal(elevS.storyCount, 2);
	assert.deepEqual(elevS.gridMarkers.map(g => g.label), ['A', 'B']);
	assert.deepEqual(elevN.gridMarkers.map(g => g.label), ['B', 'A']);
	assert.deepEqual(elevE.gridMarkers.map(g => g.label), ['1', '2']);
	assert.deepEqual(elevW.gridMarkers.map(g => g.label), ['2', '1']);
	assert.ok(elevS.openings.some(o => o.id === 'D1'));
	assert.ok(elevE.openings.some(o => o.id === 'WIN1'));

	assert.deepEqual(parseCadCommand('NORTH'), { kind: 'action', action: 'elevN' });
	assert.deepEqual(parseCadCommand('ELEVS'), { kind: 'action', action: 'elevS' });
	assert.deepEqual(parseCadCommand('EAST'), { kind: 'action', action: 'elevE' });
	assert.deepEqual(parseCadCommand('ELEVW'), { kind: 'action', action: 'elevW' });

	const elevations = { N: elevN, S: elevS, E: elevE, W: elevW };
	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const pdfQuad = new TextDecoder('latin1').decode(exportSheetToPdf(
		{ ...DEFAULT_SHEET_CONFIG, viewportMode: 'elevations4' },
		{ miteredWalls, openings: resolved.openings, bounds, elevations },
	));
	assert.ok(pdfQuad.includes('NORTH ELEVATION'));
	assert.ok(pdfQuad.includes('SOUTH ELEVATION'));
	assert.ok(pdfQuad.includes('EAST ELEVATION'));
	assert.ok(pdfQuad.includes('WEST ELEVATION'));

	const dxfSingle = exportSheetToDxf(
		{ ...DEFAULT_SHEET_CONFIG, viewportMode: 'elevS' },
		{ miteredWalls, openings: resolved.openings, bounds, elevations },
	);
	assert.ok(dxfSingle.includes('A-ELEV-WALL'));
	assert.ok(dxfSingle.includes('A-ELEV-OPEN'));
	assert.ok(dxfSingle.includes('SOUTH ELEVATION'));

	const singleStory = buildBuildingElevation(graph, resolved.openings, bounds, 3000, 'S', grids);
	assert.equal(singleStory.storyCount, 1);
});

test('multi-sheet drawing set creates 4 standard sheets and exports valid multi-page vector PDF', () => {
	const walls = [
		{ id: 'wN', type: 'W250', base: 'GF', path: [[0, 4000], [6000, 4000]] },
		{ id: 'wE', type: 'W250', base: 'GF', path: [[6000, 4000], [6000, 0]] },
		{ id: 'wS', type: 'W250', base: 'GF', path: [[6000, 0], [0, 0]] },
		{ id: 'wW', type: 'W250', base: 'GF', path: [[0, 0], [0, 4000]] },
	];
	const graph = buildWallGraph(walls, wallTypes);
	const resolved = resolveOpenings(graph, [{ id: 'D1', type: 'D900', wall: 'wS', offset: 2500 }], [{ id: 'W1', type: 'WIN1200', wall: 'wN', offset: 2000, sill: 900 }], doorTypes, windowTypes);
	const bounds = { minX: 0, minY: 0, maxX: 6000, maxY: 4000 };
	const miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
	const grids = buildStructuralGridBubbles(graph, bounds);
	const section = buildBuildingSection(graph, resolved.openings, bounds, 3000, 2000, grids, 'A');
	const sectionB = buildBuildingSection(graph, resolved.openings, bounds, 3000, 3000, grids, 'B');
	const elevations = {
		N: buildBuildingElevation(graph, resolved.openings, bounds, 3000, 'N', grids),
		S: buildBuildingElevation(graph, resolved.openings, bounds, 3000, 'S', grids),
		E: buildBuildingElevation(graph, resolved.openings, bounds, 3000, 'E', grids),
		W: buildBuildingElevation(graph, resolved.openings, bounds, 3000, 'W', grids),
	};

	const sheets = createDefaultDrawingSet({ projectName: 'Villa Horizon', revision: '2' });
	assert.equal(sheets.length, 4);
	assert.deepEqual(sheets.map(s => s.config.titleBlock.sheetNumber), ['A-101', 'A-200', 'A-301', 'A-302']);
	assert.deepEqual(sheets.map(s => s.config.viewportMode), ['plan', 'elevations4', 'section', 'sectionB']);

	const pdfBytes = exportDrawingSetToPdf(sheets, { miteredWalls, openings: resolved.openings, bounds, section, sectionB, elevations });
	const pdf = new TextDecoder('latin1').decode(pdfBytes);
	assert.ok(pdf.startsWith('%PDF-1.4'));
	assert.ok(pdf.includes('/Type /Pages /Kids [5 0 R 7 0 R 9 0 R 11 0 R] /Count 4'));
	assert.ok(pdf.includes('A-101'));
	assert.ok(pdf.includes('A-200'));
	assert.ok(pdf.includes('A-301'));
	assert.ok(pdf.includes('A-302'));
	assert.ok(pdf.includes('Villa Horizon'));
	assert.ok(pdf.includes('%%EOF'));

	// Round-trip persistence sanitization & backward-compatible fallback
	assert.equal(sanitizePersistedDrawingSet(undefined), undefined);
	assert.equal(sanitizePersistedDrawingSet({ sheets: [] }), undefined);
	const persisted = sanitizePersistedDrawingSet({
		activeSheetId: 'sheet-a301',
		sheets: [
			{ id: 'sheet-a101', config: { paperSize: 'A1', orientation: 'portrait', scale: 50, viewportMode: 'plan', titleBlock: { projectName: 'Tower A', sheetTitle: 'GROUND PLAN', sheetNumber: 'A-101', revision: '3' } } },
			{ id: 'sheet-a301', config: { paperSize: 'BAD_SIZE', orientation: 'landscape', scale: -5, viewportMode: 'section', titleBlock: { projectName: 'Tower A', sheetTitle: 'SECTION A-A', sheetNumber: 'A-301', revision: '3' } } },
		],
	});
	assert.ok(persisted);
	assert.equal(persisted.activeSheetId, 'sheet-a301');
	assert.equal(persisted.sheets.length, 2);
	assert.equal(persisted.sheets[0].config.paperSize, 'A1');
	assert.equal(persisted.sheets[0].config.scale, 50);
	assert.equal(persisted.sheets[1].config.paperSize, 'A3');
	assert.equal(persisted.sheets[1].config.scale, 'auto');

	// Monochrome plot style & lineweight scaling in PDF and DXF
	const monoConfig = { ...DEFAULT_SHEET_CONFIG, plotStyle: 'monochrome', lineweightScale: 1.5 };
	const monoPdf = new TextDecoder('latin1').decode(exportSheetToPdf(monoConfig, { miteredWalls, openings: resolved.openings, bounds, section, sectionB, elevations }));
	assert.ok(monoPdf.includes('1.80 w')); // 1.2 * 1.5 outer border lineweight
	assert.ok(!monoPdf.includes('0.05 0.4 0.65 RG')); // colored window stroke converted to monochrome

	const monoDxf = exportSheetToDxf(monoConfig, { miteredWalls, openings: resolved.openings, bounds, section, sectionB, elevations });
	assert.ok(monoDxf.includes('$LWDISPLAY'));
	assert.ok(monoDxf.includes('\n370\n53\n')); // A-WALL 35 * 1.5 -> 53 (0.53mm)
	assert.ok(!monoDxf.includes('A-DOOR\n70\n0\n62\n30\n')); // A-DOOR mapped from ACI 30 to monochrome ACI 7

	// Drawing Sheet Index table on PDF and DXF
	const indexRows = buildSheetIndexRows(sheets);
	assert.equal(indexRows.length, 4);
	const indexCfg = { ...DEFAULT_SHEET_CONFIG, showSheetIndex: true };
	const indexPdf = new TextDecoder('latin1').decode(exportSheetToPdf(indexCfg, { miteredWalls, openings: resolved.openings, bounds, sheetIndex: indexRows }));
	assert.ok(indexPdf.includes('DRAWING SHEET INDEX'));
	assert.ok(indexPdf.includes('4 SHEETS IN SET'));
	const indexDxf = exportSheetToDxf(indexCfg, { miteredWalls, openings: resolved.openings, bounds, sheetIndex: indexRows });
	assert.ok(indexDxf.includes('DRAWING SHEET INDEX'));
	assert.ok(indexDxf.includes('4 SHEETS IN SET'));
});
