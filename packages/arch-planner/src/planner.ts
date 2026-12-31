/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	ArchDoorInput,
	ArchWallInput,
	ArchWindowInput,
	AutoDimensionItem,
	Bounds2D,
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
	CalloutMarker,
	CardinalDirection,
	clampWindowSill,
	computeMiteredWalls,
	createDefaultDrawingSet,
	DEFAULT_SNAP_SETTINGS,
	DetectedRoom,
	detectRooms,
	DrawingSheet,
	ExplicitGridInput,
	DoorTypeSpec,
	dot2D,
	drawingTempDimension,
	exportDrawingSetToPdf,
	exportSheetToDxf,
	exportSheetToPdf,
	MiteredWallSegment,
	moveWallNode,
	offsetWallSegment,
	openingTempDimensions,
	parseLengthInput,
	Point2D,
	ResolvedOpening,
	resolveOpenings,
	resolveSnap,
	SheetConfig,
	SheetGeometryInput,
	SheetSchedules,
	slideOpeningAlongWall,
	SnapResult,
	SnapSettings,
	StructuralGridAxis,
	sub2D,
	TempDimension,
	WallTopologyGraph,
	wallTempDimensions,
	WallTypeSpec,
	WindowTypeSpec,
} from '../../bim-kernel/dist/index.js';
import { Camera2D } from './camera.js';
import {
	DimPillHitbox,
	GripHandle,
	OverlayDrawing,
	renderBuildingElevationFrame,
	renderElevationFrame,
	renderPlanFrame,
	renderSectionFrame,
} from './renderer.js';
import { renderSheetFrame } from './sheetRenderer.js';
import { ArchPlannerTheme, DARK_THEME, LIGHT_THEME } from './theme.js';

export type PlannerViewMode = 'plan' | 'elevation' | 'section' | 'sectionB' | 'elevN' | 'elevS' | 'elevE' | 'elevW' | 'sheet';

export interface ArchPlannerStoryInput {
	readonly id: string;
	readonly name: string;
	readonly elevationMm: number;
	readonly heightMm: number;
	readonly walls: readonly ArchWallInput[];
	readonly doors: readonly ArchDoorInput[];
	readonly windows: readonly ArchWindowInput[];
}

export interface ArchPlannerModelInput {
	readonly walls: readonly ArchWallInput[];
	readonly doors: readonly ArchDoorInput[];
	readonly windows: readonly ArchWindowInput[];
	readonly wallTypes: readonly WallTypeSpec[];
	readonly doorTypes: readonly DoorTypeSpec[];
	readonly windowTypes: readonly WindowTypeSpec[];
	readonly storyHeightMm?: number;
	readonly stories?: readonly ArchPlannerStoryInput[];
	readonly gridPoints?: readonly Point2D[];
	readonly explicitGrids?: ExplicitGridInput;
	/** Strict site boundary polygon in local project mm imported from 01 Soil Report. */
	readonly siteBoundaryMm?: readonly Point2D[];
}

export interface ArchPlannerCallbacks {
	/** Called when the user drags a wall corner node (all connected walls stretch together). */
	readonly onWallsChanged?: (walls: readonly ArchWallInput[]) => void;
	/** Called when the user slides a door or window along its host wall. */
	readonly onOpeningSlide?: (kind: 'door' | 'window', id: string, newWallOffsetMm: number) => void;
	/** Called when the user flips a door's swing direction. */
	readonly onOpeningFlip?: (doorId: string) => void;
	/** Called when the user drags a window's sill height in Wall Elevation view. */
	readonly onWindowSillChange?: (windowId: string, newSillMm: number) => void;
	/** Called on a plain canvas click (not a pan or grip drag). */
	readonly onClick?: (worldPoint: Point2D, doubleClick: boolean) => void;
	/** Called on pointer hover with the snapped world coordinate. */
	readonly onHover?: (worldPoint: Point2D, snap: SnapResult) => void;
	/** Called when the user edits a temporary dimension pill inline. */
	readonly onDimensionEdit?: (dim: TempDimension, newValueMm: number) => void;
	/** Called when the user drags the Section A–A cut line in 2D Plan view. */
	readonly onSectionCutChange?: (cutYMm: number) => void;
	/** Called when the user drags the vertical Section B–B cut line in 2D Plan view. */
	readonly onSectionCutBChange?: (cutXMm: number) => void;
	/** Called when the user clicks an N / S / E / W Exterior Elevation callout marker in 2D Plan view. */
	readonly onElevationCalloutClick?: (direction: CardinalDirection) => void;
}

export interface ArchPlannerOptions {
	readonly container: HTMLElement;
	readonly light?: boolean;
	readonly unitSystem?: 'si' | 'imperial';
	readonly callbacks?: ArchPlannerCallbacks;
}

export interface ArchPlannerDisplayOptions {
	readonly showHatch?: boolean;
	readonly showAutoDims?: boolean;
	readonly showRooms?: boolean;
	readonly showAnnotations?: boolean;
	readonly showSchedules?: boolean;
}

export interface ArchPlanner {
	setModel(model: ArchPlannerModelInput): void;
	setGenerated(drawing: OverlayDrawing): void;
	setPreview(drawing: OverlayDrawing | undefined): void;
	setSelection(selection: { readonly wallId?: string; readonly openingId?: string }): void;
	setDrawingBase(basePoint: Point2D | undefined): void;
	setMode(mode: PlannerViewMode, wallId?: string): void;
	getMode(): PlannerViewMode;
	setSectionCutY(yMm: number | undefined): void;
	getSectionCutY(): number | undefined;
	setSectionCutX(xMm: number | undefined): void;
	getSectionCutX(): number | undefined;
	setSheetConfig(patch: Partial<SheetConfig>): void;
	getSheetConfig(): SheetConfig;
	getDrawingSet(): readonly DrawingSheet[];
	setDrawingSet(sheets: readonly DrawingSheet[], activeId?: string): void;
	getActiveSheetId(): string;
	selectSheet(sheetId: string): boolean;
	addSheet(preset?: Partial<SheetConfig>): DrawingSheet;
	duplicateActiveSheet(): DrawingSheet;
	moveSheet(sheetId: string, delta: -1 | 1): boolean;
	removeSheet(sheetId: string): boolean;
	exportSheetPdf(): Uint8Array;
	exportDrawingSetPdf(): Uint8Array;
	exportSheetDxf(): string;
	setDisplayOptions(patch: ArchPlannerDisplayOptions): void;
	setTheme(light: boolean): void;
	setBackground(rgbHex: number): void;
	setSnapSettings(patch: Partial<SnapSettings>): void;
	zoomExtents(): void;
	toWorld(clientX: number, clientY: number): Point2D;
	unitsPerPixel(): number;
	layout(): void;
	dispose(): void;
}

type ActiveDrag =
	| { readonly kind: 'pan'; lastX: number; lastY: number }
	| { readonly kind: 'grip'; readonly grip: GripHandle; readonly startWorld: Point2D; currentWorld: Point2D; moved: boolean };

/**
 * Creates a standalone, multi-instance, Trusted-Types-safe 2D Architectural Plan & Wall Elevation
 * editor backed by `@saengine/bim-kernel`.
 */
export function createArchPlanner(options: ArchPlannerOptions): ArchPlanner {
	const { container, callbacks } = options;
	const doc = container.ownerDocument;
	const win = doc.defaultView ?? window;

	const root = doc.createElement('div');
	root.style.position = 'relative';
	root.style.width = '100%';
	root.style.height = '100%';
	root.style.overflow = 'hidden';
	root.style.userSelect = 'none';
	container.appendChild(root);

	const canvas = doc.createElement('canvas');
	canvas.style.display = 'block';
	canvas.style.width = '100%';
	canvas.style.height = '100%';
	canvas.style.cursor = 'crosshair';
	root.appendChild(canvas);

	const ctx = canvas.getContext('2d');
	if (!ctx) {
		throw new Error('Could not acquire 2D canvas context for ArchPlanner');
	}

	// Floating inline input for clicking & editing a temporary dimension pill (zero innerHTML)
	const dimInput = doc.createElement('input');
	dimInput.type = 'text';
	dimInput.style.position = 'absolute';
	dimInput.style.display = 'none';
	dimInput.style.zIndex = '10';
	dimInput.style.width = '92px';
	dimInput.style.height = '22px';
	dimInput.style.padding = '0 6px';
	dimInput.style.borderRadius = '4px';
	dimInput.style.border = '1.5px solid #38bdf8';
	dimInput.style.background = '#0f172a';
	dimInput.style.color = '#f8fafc';
	dimInput.style.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
	dimInput.style.textAlign = 'center';
	dimInput.style.outline = 'none';
	root.appendChild(dimInput);

	const cam = new Camera2D();
	let light = !!options.light;
	let theme: ArchPlannerTheme = light ? LIGHT_THEME : DARK_THEME;
	const unitSystem = options.unitSystem ?? 'si';

	let mode: PlannerViewMode = 'plan';
	let elevationWallId: string | undefined;
	let sectionCutY: number | undefined;
	let sectionCutX: number | undefined;
	let drawingSet: DrawingSheet[] = createDefaultDrawingSet();
	let activeSheetId = drawingSet[0].id;
	let sheetConfig: SheetConfig = drawingSet[0].config;
	let nextCustomSheetSeq = 1;

	let model: ArchPlannerModelInput = {
		walls: [],
		doors: [],
		windows: [],
		wallTypes: [],
		doorTypes: [],
		windowTypes: [],
		storyHeightMm: 3000,
	};
	let wallTypeMap = new Map<string, WallTypeSpec>();
	let doorTypeMap = new Map<string, DoorTypeSpec>();
	let windowTypeMap = new Map<string, WindowTypeSpec>();

	let graph: WallTopologyGraph = buildWallGraph([], wallTypeMap);
	let openings: readonly ResolvedOpening[] = [];
	let miteredWalls: readonly MiteredWallSegment[] = [];
	let autoDims: readonly AutoDimensionItem[] = [];
	let detectedRooms: readonly DetectedRoom[] = [];
	let gridAxes: readonly StructuralGridAxis[] = [];
	let callouts: readonly CalloutMarker[] = [];
	let schedules: SheetSchedules = buildSheetSchedules([], [], unitSystem);
	let showHatch = true;
	let showAutoDims = true;
	let showRooms = true;
	let showAnnotations = true;
	let showSchedules = true;

	let underlay: OverlayDrawing | undefined;
	let preview: OverlayDrawing | undefined;
	let selectedWallId: string | undefined;
	let selectedOpeningId: string | undefined;
	let drawingBase: Point2D | undefined;
	let snapSettings: SnapSettings = { ...DEFAULT_SNAP_SETTINGS };
	let lastSnap: SnapResult | undefined;

	let lastGrips: readonly GripHandle[] = [];
	let lastDimPills: readonly DimPillHitbox[] = [];
	let lastToElevMm: ((sx: number, sy: number) => Point2D) | undefined;
	let hoveredGripId: string | undefined;
	let activeDrag: ActiveDrag | undefined;
	let pendingClick: { readonly x: number; readonly y: number } | undefined;
	let editingDim: TempDimension | undefined;
	let spaceDown = false;
	let rafPending = false;
	let disposed = false;

	// Temporary working copy while dragging a grip so the user gets smooth 60fps feedback
	let dragPreviewWalls: readonly ArchWallInput[] | undefined;
	let dragPreviewOpenings: { readonly id: string; readonly kind: 'door' | 'window'; readonly offset?: number; readonly sill?: number } | undefined;

	function recomputeGeometry(): void {
		const wallsToUse = dragPreviewWalls ?? model.walls;
		const doorsToUse = dragPreviewOpenings?.kind === 'door'
			? model.doors.map(d => (d.id === dragPreviewOpenings!.id && dragPreviewOpenings!.offset !== undefined ? { ...d, offset: dragPreviewOpenings!.offset } : d))
			: model.doors;
		const windowsToUse = dragPreviewOpenings?.kind === 'window'
			? model.windows.map(w => (w.id === dragPreviewOpenings!.id
				? {
					...w,
					offset: dragPreviewOpenings!.offset ?? w.offset,
					sill: dragPreviewOpenings!.sill ?? w.sill,
				}
				: w))
			: model.windows;

		graph = buildWallGraph(wallsToUse, wallTypeMap);
		const resolved = resolveOpenings(graph, doorsToUse, windowsToUse, doorTypeMap, windowTypeMap);
		openings = resolved.openings;
		miteredWalls = computeMiteredWalls(graph, resolved.cutoutsBySegment);
		let wMinX = Infinity, wMinY = Infinity, wMaxX = -Infinity, wMaxY = -Infinity;
		for (const mw of miteredWalls) {
			for (const [x, y] of mw.outline) {
				if (x < wMinX) { wMinX = x; }
				if (y < wMinY) { wMinY = y; }
				if (x > wMaxX) { wMaxX = x; }
				if (y > wMaxY) { wMaxY = y; }
			}
		}
		const wallBounds = Number.isFinite(wMinX) ? { minX: wMinX, minY: wMinY, maxX: wMaxX, maxY: wMaxY } : undefined;
		autoDims = buildAutoDimensionChains(graph, openings, wallBounds, unitSystem);
		const roomHints = underlay?.entities
			.filter((e): e is Extract<OverlayDrawing['entities'][number], { readonly kind: 'text' }> => e.kind === 'text' && e.text.trim().length > 0 && !/^\d+(\.\d+)?\s*(m²|ft²|mm|m)$/i.test(e.text.trim()))
			.map(e => ({ name: e.text.trim(), position: e.position }));
		detectedRooms = detectRooms(graph, unitSystem, roomHints);
		gridAxes = buildStructuralGridBubbles(graph, wallBounds, model.explicitGrids);
		callouts = buildDefaultCalloutMarkers(wallBounds, sectionCutY, sectionCutX);
		schedules = buildSheetSchedules(openings, detectedRooms, unitSystem, doorTypeMap, windowTypeMap);
	}

	function computeBounds(): Bounds2D | undefined {
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		const include = (pt: Point2D) => {
			if (pt[0] < minX) { minX = pt[0]; }
			if (pt[1] < minY) { minY = pt[1]; }
			if (pt[0] > maxX) { maxX = pt[0]; }
			if (pt[1] > maxY) { maxY = pt[1]; }
		};

		for (const mw of miteredWalls) {
			for (const pt of mw.outline) { include(pt); }
		}
		if (underlay) {
			for (const ent of underlay.entities) {
				if (ent.kind === 'line') { include(ent.start); include(ent.end); }
				else if (ent.kind === 'circle') { include([ent.center[0] - ent.radius, ent.center[1] - ent.radius]); include([ent.center[0] + ent.radius, ent.center[1] + ent.radius]); }
				else if (ent.kind === 'polyline') { for (const p of ent.points) { include(p); } }
				else if (ent.kind === 'text') { include(ent.position); }
			}
		}
		return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : undefined;
	}

	function activeTempDims(): readonly TempDimension[] {
		const dims: TempDimension[] = [];
		if (drawingBase && lastSnap) {
			const d = drawingTempDimension(drawingBase, lastSnap.point, unitSystem);
			if (d) { dims.push(d); }
		}
		if (selectedOpeningId) {
			const op = openings.find(o => o.id === selectedOpeningId);
			const seg = op ? graph.segments.find(s => s.wallId === op.wallId && s.segmentIndex === op.segmentIndex) : undefined;
			if (op && seg) {
				dims.push(...openingTempDimensions(op, seg, unitSystem));
			}
		} else if (selectedWallId) {
			for (const seg of graph.segments) {
				if (seg.wallId === selectedWallId) {
					dims.push(...wallTempDimensions(seg, unitSystem));
				}
			}
		}
		return dims;
	}

	function scheduleRender(): void {
		if (rafPending || disposed) {
			return;
		}
		rafPending = true;
		win.requestAnimationFrame(() => {
			rafPending = false;
			if (!disposed) {
				renderNow();
			}
		});
	}

	function resizeCanvas(): void {
		const rect = root.getBoundingClientRect();
		const w = Math.max(1, Math.floor(rect.width));
		const h = Math.max(1, Math.floor(rect.height));
		const dpr = Math.min(3, win.devicePixelRatio || 1);
		if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
			canvas.width = Math.floor(w * dpr);
			canvas.height = Math.floor(h * dpr);
		}
		ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
		cam.setViewport(w, h);
	}

	function buildActiveSection(axis: 'A' | 'B' = 'A') {
		const bounds = computeBounds();
		const grids = showAnnotations ? gridAxes : [];
		const cutPos = axis === 'B' ? sectionCutX : sectionCutY;
		if (model.stories && model.stories.length > 1) {
			const storyInputs = model.stories.map(st => {
				const stGraph = buildWallGraph(st.walls, wallTypeMap);
				const stOpenings = resolveOpenings(stGraph, st.doors, st.windows, doorTypeMap, windowTypeMap).openings;
				return {
					id: st.id,
					name: st.name,
					elevationMm: st.elevationMm,
					heightMm: st.heightMm,
					graph: stGraph,
					openings: stOpenings,
				};
			});
			return buildMultiStoryBuildingSection(storyInputs, bounds, cutPos, grids, axis);
		}
		return buildBuildingSection(graph, openings, bounds, model.storyHeightMm ?? 3000, cutPos, grids, axis);
	}

	function buildActiveElevation(direction: CardinalDirection) {
		const bounds = computeBounds();
		const grids = showAnnotations ? gridAxes : [];
		if (model.stories && model.stories.length > 1) {
			const storyInputs = model.stories.map(st => {
				const stGraph = buildWallGraph(st.walls, wallTypeMap);
				const stOpenings = resolveOpenings(stGraph, st.doors, st.windows, doorTypeMap, windowTypeMap).openings;
				return {
					id: st.id,
					name: st.name,
					elevationMm: st.elevationMm,
					heightMm: st.heightMm,
					graph: stGraph,
					openings: stOpenings,
				};
			});
			return buildMultiStoryBuildingElevation(storyInputs, bounds, direction, grids);
		}
		return buildBuildingElevation(graph, openings, bounds, model.storyHeightMm ?? 3000, direction, grids);
	}

	function buildSheetGeometry(): SheetGeometryInput {
		const gridLines: (readonly [Point2D, Point2D])[] = [];
		const roomLabels: { readonly text: string; readonly position: Point2D }[] = [];
		if (underlay) {
			for (const ent of underlay.entities) {
				if (ent.kind === 'line' && /grid/i.test(ent.layer)) {
					gridLines.push([ent.start, ent.end]);
				} else if (ent.kind === 'text' && ent.text.trim()) {
					roomLabels.push({ text: ent.text.trim(), position: ent.position });
				}
			}
		}
		const bounds = computeBounds();
		const section = buildActiveSection('A');
		const sectionB = buildActiveSection('B');
		const elevations = {
			N: buildActiveElevation('N'),
			S: buildActiveElevation('S'),
			E: buildActiveElevation('E'),
			W: buildActiveElevation('W'),
		};
		return {
			miteredWalls,
			openings,
			bounds,
			section,
			sectionB,
			elevations,
			sheetIndex: buildSheetIndexRows(drawingSet),
			unitSystem,
			gridLines,
			gridAxes: showAnnotations ? gridAxes : [],
			callouts: showAnnotations ? callouts : [],
			roomLabels,
			detectedRooms: showRooms ? detectedRooms : [],
			autoDims: showAutoDims ? autoDims : [],
			schedules: showSchedules ? schedules : undefined,
			showHatch,
			showRooms,
			showAnnotations,
			showSchedules,
		};
	}

	function renderNow(): void {
		resizeCanvas();
		if (mode === 'sheet') {
			renderSheetFrame(ctx!, cam.widthPx, cam.heightPx, sheetConfig, buildSheetGeometry(), theme);
			lastGrips = [];
			lastDimPills = [];
			lastToElevMm = undefined;
			return;
		}
		if (mode === 'section' || mode === 'sectionB') {
			const sec = buildActiveSection(mode === 'sectionB' ? 'B' : 'A');
			renderSectionFrame(ctx!, cam.widthPx, cam.heightPx, sec, theme, unitSystem, showHatch);
			lastGrips = [];
			lastDimPills = [];
			lastToElevMm = undefined;
			return;
		}
		if (mode === 'elevN' || mode === 'elevS' || mode === 'elevE' || mode === 'elevW') {
			const dir: CardinalDirection = mode === 'elevN' ? 'N' : mode === 'elevS' ? 'S' : mode === 'elevE' ? 'E' : 'W';
			const elev = buildActiveElevation(dir);
			renderBuildingElevationFrame(ctx!, cam.widthPx, cam.heightPx, elev, theme, unitSystem);
			lastGrips = [];
			lastDimPills = [];
			lastToElevMm = undefined;
			return;
		}
		if (mode === 'elevation') {
			const wall = (dragPreviewWalls ?? model.walls).find(w => w.id === (elevationWallId ?? selectedWallId)) ?? model.walls[0];
			if (wall) {
				const elev = buildWallElevation(wall, openings, model.storyHeightMm ?? 3000);
				const res = renderElevationFrame(ctx!, cam.widthPx, cam.heightPx, elev, selectedOpeningId, hoveredGripId, theme, unitSystem);
				lastGrips = res.grips;
				lastDimPills = [];
				lastToElevMm = res.toElevMm;
				return;
			}
		}
		lastToElevMm = undefined;
		const res = renderPlanFrame(ctx!, cam, {
			miteredWalls,
			openings,
			nodes: graph.nodes,
			selectedWallId,
			selectedOpeningId,
			underlay,
			preview,
			tempDims: activeTempDims(),
			autoDims: showAutoDims ? autoDims : [],
			detectedRooms: showRooms ? detectedRooms : [],
			gridAxes: showAnnotations ? gridAxes : [],
			callouts: showAnnotations ? callouts : [],
			siteBoundaryMm: model.siteBoundaryMm,
			showHatch,
			snap: lastSnap,
			hoveredGripId,
			light,
		}, theme);
		lastGrips = res.grips;
		lastDimPills = res.dimPills;
	}

	function screenPos(e: MouseEvent | PointerEvent | WheelEvent): Point2D {
		const rect = canvas.getBoundingClientRect();
		return [e.clientX - rect.left, e.clientY - rect.top];
	}

	function hitGrip(sx: number, sy: number): GripHandle | undefined {
		for (const g of lastGrips) {
			if (Math.hypot(sx - g.screen[0], sy - g.screen[1]) <= g.radiusPx + 4) {
				return g;
			}
		}
		return undefined;
	}

	function hitDimPill(sx: number, sy: number): DimPillHitbox | undefined {
		for (const p of lastDimPills) {
			if (sx >= p.x && sx <= p.x + p.w && sy >= p.y && sy <= p.y + p.h) {
				return p;
			}
		}
		return undefined;
	}

	function closeDimInput(): void {
		editingDim = undefined;
		dimInput.style.display = 'none';
	}

	function openDimInput(pill: DimPillHitbox): void {
		editingDim = pill.dim;
		dimInput.style.left = `${Math.max(4, pill.x + pill.w / 2 - 46)}px`;
		dimInput.style.top = `${Math.max(4, pill.y - 1)}px`;
		dimInput.style.background = theme.dimPillBg;
		dimInput.style.color = theme.dimPillText;
		dimInput.style.borderColor = theme.dimPillBorder;
		dimInput.value = `${Math.round(pill.dim.valueMm)}`;
		dimInput.style.display = 'block';
		dimInput.focus();
		dimInput.select();
	}

	const onDimKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			closeDimInput();
			return;
		}
		if (e.key === 'Enter' && editingDim) {
			e.preventDefault();
			const parsed = parseLengthInput(dimInput.value);
			const dim = editingDim;
			closeDimInput();
			if (parsed !== undefined) {
				callbacks?.onDimensionEdit?.(dim, parsed);
			}
		}
	};
	const onDimBlur = () => closeDimInput();
	dimInput.addEventListener('keydown', onDimKeyDown);
	dimInput.addEventListener('blur', onDimBlur);

	const onWheel = (e: WheelEvent) => {
		if (mode === 'elevation' || mode === 'section' || mode === 'sheet') {
			return;
		}
		e.preventDefault();
		closeDimInput();
		const [sx, sy] = screenPos(e);
		const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
		cam.zoomAt(sx, sy, factor);
		scheduleRender();
	};

	const onPointerDown = (e: PointerEvent) => {
		closeDimInput();
		const [sx, sy] = screenPos(e);

		// Middle button or Space+left drag -> pan
		if (e.button === 1 || (e.button === 0 && spaceDown)) {
			e.preventDefault();
			canvas.setPointerCapture(e.pointerId);
			activeDrag = { kind: 'pan', lastX: e.clientX, lastY: e.clientY };
			canvas.style.cursor = 'grabbing';
			return;
		}

		if (e.button !== 0) {
			return;
		}

		// Clicking a temporary dimension pill opens inline editor
		const pill = hitDimPill(sx, sy);
		if (pill) {
			e.preventDefault();
			e.stopPropagation();
			openDimInput(pill);
			return;
		}

		// Clicking or dragging a direct grip handle
		const grip = hitGrip(sx, sy);
		if (grip) {
			e.preventDefault();
			e.stopPropagation();
			if (grip.kind === 'openingFlip') {
				callbacks?.onOpeningFlip?.(grip.targetId);
				return;
			}
			if (grip.kind === 'elevCallout' && grip.direction) {
				callbacks?.onElevationCalloutClick?.(grip.direction);
				return;
			}
			canvas.setPointerCapture(e.pointerId);
			const startWorld = mode === 'elevation' && lastToElevMm ? lastToElevMm(sx, sy) : cam.toWorld(sx, sy);
			activeDrag = { kind: 'grip', grip, startWorld, currentWorld: startWorld, moved: false };
			canvas.style.cursor = grip.kind === 'sectionCut' ? 'ns-resize' : grip.kind === 'sectionCutB' ? 'ew-resize' : 'move';
			return;
		}

		if (mode === 'plan') {
			pendingClick = { x: e.clientX, y: e.clientY };
		}
	};

	const onPointerMove = (e: PointerEvent) => {
		const [sx, sy] = screenPos(e);

		if (activeDrag?.kind === 'pan') {
			cam.panByPixels(e.clientX - activeDrag.lastX, e.clientY - activeDrag.lastY);
			activeDrag.lastX = e.clientX;
			activeDrag.lastY = e.clientY;
			scheduleRender();
			return;
		}

		if (activeDrag?.kind === 'grip') {
			activeDrag.moved = true;
			const g = activeDrag.grip;
			if (mode === 'elevation' && lastToElevMm) {
				const pt = lastToElevMm(sx, sy);
				activeDrag.currentWorld = pt;
				const op = openings.find(o => o.id === g.targetId);
				const wall = model.walls.find(w => w.id === g.wallId);
				if (op && wall) {
					if (g.kind === 'elevSill') {
						const newSill = clampWindowSill(pt[1], op.height, wall.height ?? model.storyHeightMm ?? 3000);
						dragPreviewOpenings = { id: op.id, kind: 'window', sill: newSill };
					} else if (g.kind === 'elevSlide') {
						const newOff = Math.round(Math.max(op.width / 2 + 50, pt[0]));
						dragPreviewOpenings = { id: op.id, kind: op.kind, offset: newOff };
					}
					recomputeGeometry();
					scheduleRender();
				}
				return;
			}

			const rawWorld = cam.toWorld(sx, sy);
			if (g.kind === 'sectionCut') {
				const b = computeBounds();
				const snappedY = Math.round(rawWorld[1] / 50) * 50;
				const clampedY = b ? Math.max(b.minY - 500, Math.min(b.maxY + 500, snappedY)) : snappedY;
				if (sectionCutY !== clampedY) {
					sectionCutY = clampedY;
					recomputeGeometry();
					callbacks?.onSectionCutChange?.(clampedY);
				}
				activeDrag.currentWorld = [rawWorld[0], clampedY];
				scheduleRender();
				return;
			}
			if (g.kind === 'sectionCutB') {
				const b = computeBounds();
				const snappedX = Math.round(rawWorld[0] / 50) * 50;
				const clampedX = b ? Math.max(b.minX - 500, Math.min(b.maxX + 500, snappedX)) : snappedX;
				if (sectionCutX !== clampedX) {
					sectionCutX = clampedX;
					recomputeGeometry();
					callbacks?.onSectionCutBChange?.(clampedX);
				}
				activeDrag.currentWorld = [clampedX, rawWorld[1]];
				scheduleRender();
				return;
			}
			const rawSnap = resolveSnap(rawWorld, {
				graph: buildWallGraph(model.walls, wallTypeMap),
				gridPoints: model.gridPoints,
				basePoint: g.world,
			}, { ...snapSettings, radiusMm: 18 * cam.unitsPerPixel() });
			const bounded = enforceSiteBoundary(rawSnap.point, model.siteBoundaryMm, 14 * cam.unitsPerPixel());
			const snap: SnapResult = bounded.clamped
				? { ...rawSnap, point: bounded.point, kind: 'endpoint', label: 'SITE BOUNDARY' }
				: bounded.edgeSnapped
					? { ...rawSnap, point: bounded.point, kind: 'perpendicular', label: 'BOUNDARY EDGE' }
					: rawSnap;
			lastSnap = snap;
			activeDrag.currentWorld = snap.point;

			const baseGraph = buildWallGraph(model.walls, wallTypeMap);
			if (g.kind === 'wallNode') {
				dragPreviewWalls = moveWallNode(model.walls, baseGraph, g.targetId, snap.point);
			} else if (g.kind === 'wallOffset') {
				const seg = baseGraph.segments.find(s => s.id === g.targetId);
				if (seg) {
					const deltaNormal = dot2D(sub2D(snap.point, activeDrag.startWorld), seg.normal);
					dragPreviewWalls = offsetWallSegment(model.walls, baseGraph, g.targetId, Math.round(deltaNormal));
				}
			} else if (g.kind === 'openingSlide' && g.wallId && g.openingKind) {
				const op = openings.find(o => o.id === g.targetId);
				if (op) {
					const newOff = slideOpeningAlongWall(baseGraph, g.wallId, op.width, rawWorld);
					if (newOff !== undefined) {
						dragPreviewOpenings = { id: g.targetId, kind: g.openingKind, offset: newOff };
					}
				}
			}
			recomputeGeometry();
			scheduleRender();
			return;
		}

		// Hover feedback
		const grip = hitGrip(sx, sy);
		const nextHover = grip?.id;
		if (nextHover !== hoveredGripId) {
			hoveredGripId = nextHover;
			canvas.style.cursor = grip ? (grip.kind === 'sectionCut' ? 'ns-resize' : grip.kind === 'sectionCutB' ? 'ew-resize' : 'pointer') : spaceDown ? 'grab' : 'crosshair';
			scheduleRender();
		}

		if (mode === 'plan') {
			const rawWorld = cam.toWorld(sx, sy);
			const rawSnap = resolveSnap(rawWorld, {
				graph,
				gridPoints: model.gridPoints,
				basePoint: drawingBase,
			}, { ...snapSettings, radiusMm: 18 * cam.unitsPerPixel() });
			const bounded = enforceSiteBoundary(rawSnap.point, model.siteBoundaryMm, 14 * cam.unitsPerPixel());
			const snap: SnapResult = bounded.clamped
				? { ...rawSnap, point: bounded.point, kind: 'endpoint', label: 'SITE BOUNDARY' }
				: bounded.edgeSnapped
					? { ...rawSnap, point: bounded.point, kind: 'perpendicular', label: 'BOUNDARY EDGE' }
					: rawSnap;
			lastSnap = snap;
			callbacks?.onHover?.(snap.point, snap);
			scheduleRender();
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (!activeDrag) {
			const start = pendingClick;
			pendingClick = undefined;
			if (e.button === 0 && start && mode === 'plan' && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) {
				const [sx, sy] = screenPos(e);
				const rawPt = cam.toWorld(sx, sy);
				const bounded = enforceSiteBoundary(rawPt, model.siteBoundaryMm, 14 * cam.unitsPerPixel());
				callbacks?.onClick?.(bounded.point, e.detail >= 2);
			}
			return;
		}
		pendingClick = undefined;
		if (canvas.hasPointerCapture(e.pointerId)) {
			canvas.releasePointerCapture(e.pointerId);
		}
		const finished = activeDrag;
		activeDrag = undefined;
		canvas.style.cursor = spaceDown ? 'grab' : 'crosshair';

		if (finished.kind === 'grip' && finished.moved) {
			const committedWalls = dragPreviewWalls;
			const committedOpening = dragPreviewOpenings;
			dragPreviewWalls = undefined;
			dragPreviewOpenings = undefined;
			if (committedWalls) {
				callbacks?.onWallsChanged?.(committedWalls);
			}
			if (committedOpening) {
				if (committedOpening.sill !== undefined && committedOpening.kind === 'window') {
					callbacks?.onWindowSillChange?.(committedOpening.id, committedOpening.sill);
				} else if (committedOpening.offset !== undefined) {
					callbacks?.onOpeningSlide?.(committedOpening.kind, committedOpening.id, committedOpening.offset);
				}
			}
			recomputeGeometry();
			scheduleRender();
		}
	};

	const onKeyDown = (e: KeyboardEvent) => {
		if (e.code === 'Space' && !editingDim) {
			if (selectedOpeningId) {
				const op = openings.find(o => o.id === selectedOpeningId);
				if (op?.kind === 'door') {
					e.preventDefault();
					callbacks?.onOpeningFlip?.(op.id);
					return;
				}
			}
			spaceDown = true;
			canvas.style.cursor = 'grab';
		}
	};

	const onKeyUp = (e: KeyboardEvent) => {
		if (e.code === 'Space') {
			spaceDown = false;
			if (!activeDrag) {
				canvas.style.cursor = 'crosshair';
			}
		}
	};

	canvas.addEventListener('wheel', onWheel, { passive: false });
	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	win.addEventListener('keydown', onKeyDown);
	win.addEventListener('keyup', onKeyUp);

	const resizeObserver = new ResizeObserver(() => scheduleRender());
	resizeObserver.observe(root);

	scheduleRender();

	return {
		setModel(next: ArchPlannerModelInput): void {
			model = next;
			wallTypeMap = new Map(next.wallTypes.map(t => [t.id, t]));
			doorTypeMap = new Map(next.doorTypes.map(t => [t.id, t]));
			windowTypeMap = new Map(next.windowTypes.map(t => [t.id, t]));
			recomputeGeometry();
			scheduleRender();
		},
		setGenerated(drawing: OverlayDrawing): void {
			underlay = drawing;
			recomputeGeometry();
			scheduleRender();
		},
		setPreview(drawing: OverlayDrawing | undefined): void {
			preview = drawing;
			scheduleRender();
		},
		setSelection(sel: { readonly wallId?: string; readonly openingId?: string }): void {
			selectedWallId = sel.wallId;
			selectedOpeningId = sel.openingId;
			if (sel.wallId) {
				elevationWallId = sel.wallId;
			}
			scheduleRender();
		},
		setDrawingBase(pt: Point2D | undefined): void {
			drawingBase = pt;
			scheduleRender();
		},
		setMode(nextMode: PlannerViewMode, wallId?: string): void {
			mode = nextMode;
			if (wallId) {
				elevationWallId = wallId;
			}
			scheduleRender();
		},
		getMode(): PlannerViewMode {
			return mode;
		},
		setSectionCutY(yMm: number | undefined): void {
			sectionCutY = yMm;
			recomputeGeometry();
			scheduleRender();
		},
		getSectionCutY(): number | undefined {
			return sectionCutY;
		},
		setSectionCutX(xMm: number | undefined): void {
			sectionCutX = xMm;
			recomputeGeometry();
			scheduleRender();
		},
		getSectionCutX(): number | undefined {
			return sectionCutX;
		},
		setSheetConfig(patch: Partial<SheetConfig>): void {
			sheetConfig = {
				...sheetConfig,
				...patch,
				titleBlock: patch.titleBlock ? { ...sheetConfig.titleBlock, ...patch.titleBlock } : sheetConfig.titleBlock,
			};
			drawingSet = drawingSet.map(s => s.id === activeSheetId ? { ...s, config: sheetConfig } : s);
			if (mode === 'sheet') {
				scheduleRender();
			}
		},
		getSheetConfig(): SheetConfig {
			return sheetConfig;
		},
		getDrawingSet(): readonly DrawingSheet[] {
			return drawingSet;
		},
		setDrawingSet(sheets: readonly DrawingSheet[], activeId?: string): void {
			drawingSet = sheets.length > 0
				? sheets.map(s => ({ id: s.id, config: { ...s.config, titleBlock: { ...s.config.titleBlock } } }))
				: createDefaultDrawingSet();
			const match = activeId ? drawingSet.find(s => s.id === activeId) : undefined;
			const active = match ?? drawingSet[0];
			activeSheetId = active.id;
			sheetConfig = active.config;
			if (mode === 'sheet') {
				scheduleRender();
			}
		},
		getActiveSheetId(): string {
			return activeSheetId;
		},
		selectSheet(sheetId: string): boolean {
			const found = drawingSet.find(s => s.id === sheetId);
			if (!found) {
				return false;
			}
			activeSheetId = found.id;
			sheetConfig = found.config;
			if (mode === 'sheet') {
				scheduleRender();
			}
			return true;
		},
		addSheet(preset?: Partial<SheetConfig>): DrawingSheet {
			const existingNums = new Set(drawingSet.map(s => s.config.titleBlock.sheetNumber.toUpperCase()));
			let num = 101 + drawingSet.length;
			let sheetNumber = preset?.titleBlock?.sheetNumber ?? `A-${num}`;
			while (existingNums.has(sheetNumber.toUpperCase())) {
				num++;
				sheetNumber = `A-${num}`;
			}
			const id = `sheet-custom-${nextCustomSheetSeq++}`;
			const config: SheetConfig = {
				...sheetConfig,
				...preset,
				titleBlock: {
					...sheetConfig.titleBlock,
					...preset?.titleBlock,
					sheetNumber,
				},
			};
			const created: DrawingSheet = { id, config };
			drawingSet = [...drawingSet, created];
			activeSheetId = id;
			sheetConfig = config;
			if (mode === 'sheet') {
				scheduleRender();
			}
			return created;
		},
		duplicateActiveSheet(): DrawingSheet {
			const existingNums = new Set(drawingSet.map(s => s.config.titleBlock.sheetNumber.toUpperCase()));
			const curNum = sheetConfig.titleBlock.sheetNumber.trim() || 'A-101';
			const m = /^(.*?)(\d+)$/.exec(curNum);
			let sheetNumber = curNum;
			if (m) {
				const prefix = m[1];
				const padLen = m[2].length;
				let n = parseInt(m[2], 10) + 1;
				sheetNumber = `${prefix}${String(n).padStart(padLen, '0')}`;
				while (existingNums.has(sheetNumber.toUpperCase())) {
					n++;
					sheetNumber = `${prefix}${String(n).padStart(padLen, '0')}`;
				}
			} else {
				let suffix = 2;
				sheetNumber = `${curNum}-${suffix}`;
				while (existingNums.has(sheetNumber.toUpperCase())) {
					suffix++;
					sheetNumber = `${curNum}-${suffix}`;
				}
			}
			const id = `sheet-custom-${nextCustomSheetSeq++}`;
			const config: SheetConfig = {
				...sheetConfig,
				titleBlock: {
					...sheetConfig.titleBlock,
					sheetNumber,
				},
			};
			const created: DrawingSheet = { id, config };
			const activeIdx = drawingSet.findIndex(s => s.id === activeSheetId);
			const insertAt = activeIdx >= 0 ? activeIdx + 1 : drawingSet.length;
			drawingSet = [...drawingSet.slice(0, insertAt), created, ...drawingSet.slice(insertAt)];
			activeSheetId = id;
			sheetConfig = config;
			if (mode === 'sheet') {
				scheduleRender();
			}
			return created;
		},
		moveSheet(sheetId: string, delta: -1 | 1): boolean {
			const idx = drawingSet.findIndex(s => s.id === sheetId);
			const target = idx + delta;
			if (idx < 0 || target < 0 || target >= drawingSet.length) {
				return false;
			}
			const next = [...drawingSet];
			[next[idx], next[target]] = [next[target], next[idx]];
			drawingSet = next;
			return true;
		},
		removeSheet(sheetId: string): boolean {
			if (drawingSet.length <= 1) {
				return false;
			}
			const idx = drawingSet.findIndex(s => s.id === sheetId);
			if (idx < 0) {
				return false;
			}
			drawingSet = [...drawingSet.slice(0, idx), ...drawingSet.slice(idx + 1)];
			if (activeSheetId === sheetId) {
				const next = drawingSet[Math.min(idx, drawingSet.length - 1)];
				activeSheetId = next.id;
				sheetConfig = next.config;
			}
			if (mode === 'sheet') {
				scheduleRender();
			}
			return true;
		},
		exportSheetPdf(): Uint8Array {
			return exportSheetToPdf(sheetConfig, buildSheetGeometry());
		},
		exportDrawingSetPdf(): Uint8Array {
			return exportDrawingSetToPdf(drawingSet, buildSheetGeometry());
		},
		exportSheetDxf(): string {
			return exportSheetToDxf(sheetConfig, buildSheetGeometry());
		},
		setDisplayOptions(patch: ArchPlannerDisplayOptions): void {
			if (patch.showHatch !== undefined) {
				showHatch = patch.showHatch;
			}
			if (patch.showAutoDims !== undefined) {
				showAutoDims = patch.showAutoDims;
			}
			if (patch.showRooms !== undefined) {
				showRooms = patch.showRooms;
			}
			if (patch.showAnnotations !== undefined) {
				showAnnotations = patch.showAnnotations;
			}
			if (patch.showSchedules !== undefined) {
				showSchedules = patch.showSchedules;
			}
			scheduleRender();
		},
		setTheme(isLight: boolean): void {
			light = isLight;
			theme = light ? LIGHT_THEME : DARK_THEME;
			scheduleRender();
		},
		setBackground(rgbHex: number): void {
			const r = (rgbHex >> 16) & 0xff;
			const g = (rgbHex >> 8) & 0xff;
			const b = rgbHex & 0xff;
			const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
			light = lum > 0.5;
			const hex = `#${rgbHex.toString(16).padStart(6, '0')}`;
			theme = { ...(light ? LIGHT_THEME : DARK_THEME), background: hex };
			scheduleRender();
		},
		setSnapSettings(patch: Partial<SnapSettings>): void {
			snapSettings = { ...snapSettings, ...patch };
		},
		zoomExtents(): void {
			resizeCanvas();
			cam.zoomExtents(computeBounds());
			scheduleRender();
		},
		toWorld(clientX: number, clientY: number): Point2D {
			const rect = canvas.getBoundingClientRect();
			return cam.toWorld(clientX - rect.left, clientY - rect.top);
		},
		unitsPerPixel(): number {
			return cam.unitsPerPixel();
		},
		layout(): void {
			scheduleRender();
		},
		dispose(): void {
			disposed = true;
			resizeObserver.disconnect();
			canvas.removeEventListener('wheel', onWheel);
			canvas.removeEventListener('pointerdown', onPointerDown);
			canvas.removeEventListener('pointermove', onPointerMove);
			canvas.removeEventListener('pointerup', onPointerUp);
			dimInput.removeEventListener('keydown', onDimKeyDown);
			dimInput.removeEventListener('blur', onDimBlur);
			win.removeEventListener('keydown', onKeyDown);
			win.removeEventListener('keyup', onKeyUp);
			root.remove();
		},
	};
}

function closestPointOnSegment2D(p: Point2D, a: Point2D, b: Point2D): Point2D {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const len2 = dx * dx + dy * dy;
	if (len2 < 1e-9) {
		return a;
	}
	const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
	return [a[0] + t * dx, a[1] + t * dy];
}

function isPointInsidePolygon2D(p: Point2D, poly: readonly Point2D[]): boolean {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const xi = poly[i][0], yi = poly[i][1];
		const xj = poly[j][0], yj = poly[j][1];
		if ((yi > p[1]) !== (yj > p[1])) {
			const xInt = xi + ((p[1] - yi) * (xj - xi)) / (yj - yi);
			if (p[0] < xInt) {
				inside = !inside;
			}
		}
	}
	return inside;
}

/**
 * Enforces the strict Soil site boundary polygon in 2D Plan view:
 * - Snaps points near angled boundary edges onto the edge (edge-parallel snapping)
 * - Strictly clamps any point outside the polygon back onto the nearest boundary edge.
 */
function enforceSiteBoundary(
	pt: Point2D,
	poly: readonly Point2D[] | undefined,
	edgeSnapTolMm: number,
): { readonly point: Point2D; readonly clamped: boolean; readonly edgeSnapped: boolean } {
	if (!poly || poly.length < 3) {
		return { point: pt, clamped: false, edgeSnapped: false };
	}
	let bestPt: Point2D = pt;
	let bestDist = Infinity;
	for (let i = 0; i < poly.length; i++) {
		const c = closestPointOnSegment2D(pt, poly[i], poly[(i + 1) % poly.length]);
		const d = Math.hypot(pt[0] - c[0], pt[1] - c[1]);
		if (d < bestDist) {
			bestDist = d;
			bestPt = c;
		}
	}
	if (!isPointInsidePolygon2D(pt, poly)) {
		return { point: bestPt, clamped: true, edgeSnapped: false };
	}
	if (bestDist <= edgeSnapTolMm) {
		return { point: bestPt, clamped: false, edgeSnapped: true };
	}
	return { point: pt, clamped: false, edgeSnapped: false };
}
