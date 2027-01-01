/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/cadEditor.css';
import type { CadDraftingHit, CadEditor as CadEditorApi, CadEntitySpec, CadLayerSpec, CadPoint } from '@saengine/cad-editor';
import { $, addDisposableListener, append, clearNode, Dimension, EventType, getWindow, isEditableElement, isHTMLElement, isHTMLInputElement } from '../../../../base/browser/dom.js';
import { InputBox } from '../../../../base/browser/ui/inputbox/inputBox.js';
import { SelectBox } from '../../../../base/browser/ui/selectBox/selectBox.js';
import { Action, IAction, Separator } from '../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { DisposableStore, IReference, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { basename, dirname, isEqual, joinPath, relativePath } from '../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IContextMenuService, IContextViewService } from '../../../../platform/contextview/browser/contextView.js';
import { IDialogService, IFileDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { IEditorOptions } from '../../../../platform/editor/common/editor.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem, IQuickPickSeparator } from '../../../../platform/quickinput/common/quickInput.js';
import { newGridSystem } from '../../../services/saengineProject/common/gridSystems.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { defaultInputBoxStyles, defaultSelectBoxStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IUndoRedoService } from '../../../../platform/undoRedo/common/undoRedo.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '../../../common/editor.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService, SIDE_GROUP } from '../../../services/editor/common/editorService.js';
import { feetInches, isConverted, parseList } from '../../../services/saengineProject/common/displayUnits.js';
import { ISaengineCoEditingPresenceService } from '../../../services/saengineProject/common/coEditingPresence.js';
import { ISaengineModelSelectionService, ModelSelection } from '../../../services/saengineProject/common/modelSelection.js';
import { newFloorPlan } from '../../../services/saengineProject/common/partSources.js';
import { PROJECT_PARTS } from '../../../services/saengineProject/common/saengineProject.js';
import { ACTIONS_RUN_COMMAND, describeFailure, IActionsOutcome, IActionStep, ISaengineActionsService } from '../../../services/saengineProject/common/saengineActions.js';
import { confirmDelete, needsBulkConfirmation } from '../../../services/saengineProject/common/confirmDelete.js';
import { ISaenginePartStatusService } from '../../../services/saengineProject/common/partStatus.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { IPlotCheckRequest, IPlotCheckResult, IPlotWarning, SOIL_PLOT_CHECK_COMMAND } from '../../saengineProject/common/siteCommands.js';
import { IProjectDocuments, PropertyAction, propertySheet } from '../../saengineModel/browser/modelData.js';
import { openOwner } from '../../saengineModel/browser/projectDocuments.js';
import { propertyLink, renderPropertySheet } from '../../saengineModel/browser/propertySheetView.js';
import { editNotice, IMemberRef as IModifierMemberRef, memberTargets, modifiersView, readCodeStiffness, resetMembersGroup, setMembersField } from '../../saengineModel/browser/modifiersModel.js';
import { renderModifiers } from '../../saengineModel/browser/modifiersPanel.js';
import { appendPropertyHeading, appendPropertyNote, appendPropertyRow, applyPropertyOnCommit, EditorFrame, IEditorFrameIconButton } from '../../saengineProject/browser/editorFrame.js';
import { RibbonElementControl, RibbonSelectModel } from '../../saengineRibbon/browser/ribbonControls.js';
import { CLEAN_DXF_COMMAND, DWG_TO_DXF_COMMAND, OPEN_DXF_IN_CAD_UI_COMMAND, PDF_TO_DXF_COMMAND, POINT_CLOUD_TO_DXF_COMMAND, WORKBOOK_EXPORT_COMMAND, WORKBOOK_IMPORT_COMMAND } from '../../saengineProject/browser/projectArchiveModel.js';
import { COMPONENTS_ADD_COMMAND } from '../../saengineUpdate/common/components.js';
import { acquireCadEditor, cadBackground, forCanvas, isLightCanvas, releaseCadEditor } from './cadHost.js';
import { CAD_COMMAND_LINE_STORAGE_KEY, ICadEditorPane, notifyActiveCadEditorChanged } from './activeCadEditor.js';
import { appendCommandHistoryLine, dockCadCommandLine } from './cadCommandLineDock.js';
import { aciToCss, FloorPlanCadBar, OSNAP_MODES, STANDARD_COLORS, STANDARD_LINETYPES } from './floorPlanCadBar.js';
import { FloorPlanDraftProperties } from './floorPlanDraftProperties.js';
import { storiesOf } from '../../../services/saengineProject/common/floorPlanMembers.js';
import { floorPlanDrawing, gridsOf, IFloorPlan, IMemberShape, ISlabSplit, MemberGroup, PLAN_ANNOTATION_LAYERS, storyOfSelection, withoutLayers } from './floorPlanDrawing.js';
import { presenceDrawing } from './floorPlanPresence.js';
import { anchor, basePoint, bayAt, changeMemberType, EditResult, footingsOwnedMessage, notRotatableMessage, IGridNode, moveMember, parseAngle, pickMember, pickMembersAll, placeColumn, placeLinear, placePolygonSlab, placeSlab, PlacementTool, removeMember, rotateMember, setMembersType, snapPoint, snapToGrid, splitSlab, TOOL_GROUP, TOOL_KINDS } from './floorPlanEdits.js';
import { FloorPlanEditorInput, siblingPartFile, storyDraftingFile } from './floorPlanEditorInput.js';
import { ISnap, ISnapSegment, nearMisses, SNAP_NAMES, snapLinear, snapMarker, squareMarker, typedEnd, unsupportedBeams } from './floorPlanSnap.js';
import { alignAngle, calibrated, cloudSlice, DEFAULT_CLOUD_CUT, DEFAULT_CLOUD_SCALE, DEFAULT_CLOUD_THICKNESS, diffLines, diffSummary, firstPdfPlacement, gridCentre, isPdf, isPointCloud, IUnderlayPlacement, IWorkbookImport, moved, placementFields, placementOf, planSegments, readWorkbookImport, rotated, segmentsNear, storyFloor } from './floorPlanUnderlay.js';
import { addObjectType, NEW_TYPE_PROMPTS, NewTypeKind, validateSize } from './floorPlanTypes.js';
import { FloorPlanLoadsFile, FloorPlanLoadsPanel, ILoadsWrite, IMemberLoads, LOAD_LAYER_SPECS, loadsDrawing } from './floorPlanLoads.js';
import { copyStory, familyDiffersMessage, familyNote, familyOf, inSync, masterOf, repeatFamily, setSimilar, typicalLosses } from './floorPlanTypical.js';
import { BulkResult, bulkNotice, BulkVerb, COMMAND_HELP, copyMembers, copyToClipboard, copyToStories, deleteMembers, fill, FillDirection, FillKind, FloorPlanCommand, IFloorPlanClipboard, mirrorMembers, moveMembers, parseCommand, paste, rotateMembers } from './floorPlanBulk.js';
import { combine, commonFields, countByGroup, groupCount, IMemberRef, IRect, prune, rectOf, sameMember, selectAll, selectByType, isFreehandLasso, lassoMode, selectInPolygon, selectInWindow, selectionSummary, typesOnPlan, windowMode } from './floorPlanSelection.js';
import { SelectionCyclePopup } from './floorPlanSelectionCycle.js';
import { conversionSteps } from './floorPlanDrafting.js';

/** W4A-30: a story's level as the story lists show it: "+3658" (mm) in SI, `+12'-0"` in US units. */
function storyLevel(elevation: number): string {
	const sign = elevation >= 0 ? '+' : '-';
	return isConverted('mm') ? `${sign}${feetInches(Math.abs(elevation))}` : `${elevation >= 0 ? '+' : ''}${elevation}`;
}

const FLOOR_PLAN_SCHEMA_ID = 'saengine.floorPlan/1';

/** The grids and stories form for the same file (registered by the library editors). */
const GRIDS_EDITOR_ID = 'workbench.editor.saengine.grids';

/** Below this editor width [px] the toolbar keeps the tools and moves the rest to its "..." menu. */
const COMPACT_WIDTH = 950;
/** Below this width [px] Move, Rotate and Delete go to "..." too. */
const NARROW_WIDTH = 700;

/** Screen distances: how close a click must be to a grid intersection or member, and marker size [px]. */
const SNAP_PIXELS = 24;
const PICK_PIXELS = 6;
const MARKER_PIXELS = 8;
/** Linetype scale of a crossing window's dashes per screen pixel. */
const WINDOW_DASH_PIXELS = 20;
/** Mouse travel below which a press counts as a click rather than a pan [px]. */
const CLICK_PIXELS = 5;

export type FloorPlanTool = 'select' | PlacementTool | 'polygonSlab' | 'fill' | 'move' | 'rotate' | 'delete';
type Tool = FloorPlanTool;

/** The gestures on the architect's underlay, each clicked on the plan (see `underlayClick`). */
type UnderlayPick = 'calibrate' | 'move' | 'rotate' | 'align';

const TOOLS: readonly { readonly tool: Tool; readonly label: string; readonly icon: ThemeIcon; readonly hint: string }[] = [
	{ tool: 'select', label: localize('tool.select', "Select"), icon: Codicon.inspect, hint: localize('hint.select', "Click to select, Ctrl+click to add or remove; drag a window left to right for members inside it, right to left for members it touches.") },
	{ tool: 'column', label: localize('tool.column', "Column"), icon: Codicon.primitiveSquare, hint: localize('hint.column', "Click a grid intersection to place a column rising to this story.") },
	{ tool: 'beam', label: localize('tool.beam', "Beam"), icon: Codicon.dash, hint: localize('hint.beam', "Click the start and end: they snap to grid intersections, columns, beam ends, midpoints, intersections, perpendiculars and any point on a beam (secondary beams); elsewhere is a free end (cantilevers). Type a length for the end. Beams chain until Esc or right-click.") },
	{ tool: 'wall', label: localize('tool.wall', "Wall"), icon: Codicon.splitHorizontal, hint: localize('hint.wall', "Click the start and end (they snap like beam ends); type a length for the end. Walls chain until Esc or right-click.") },
	{ tool: 'slab', label: localize('tool.slab', "Slab"), icon: Codicon.layout, hint: localize('hint.slab', "Click inside a bay to place a slab on this story.") },
	{ tool: 'polygonSlab', label: localize('tool.polygonSlab', "Polygon Slab"), icon: Codicon.symbolConstant, hint: localize('hint.polygonSlab', "Click the slab's corners; finish on the first corner, with Enter or a right-click. Corners snap to intersections and grid lines.") },
	{ tool: 'fill', label: localize('tool.fill', "Fill"), icon: Codicon.table, hint: localize('hint.fill', "Drag a window over the grid to place members on every intersection, segment or bay inside it.") },
	{ tool: 'move', label: localize('tool.move', "Move"), icon: Codicon.move, hint: localize('hint.move', "Click the member to move.") },
	{ tool: 'rotate', label: localize('tool.rotate', "Rotate"), icon: Codicon.refresh, hint: localize('hint.rotate', "Click a column to rotate it (footings turn in 9 Substructure).") },
	{ tool: 'delete', label: localize('tool.delete', "Delete"), icon: Codicon.trash, hint: localize('hint.delete', "Click a member on this story to delete it.") },
];

const PREVIEW_LAYERS: readonly CadLayerSpec[] = [
	{ name: 'SAENGINE-PREVIEW', color: 2, description: 'Placement preview' },
	{ name: 'SAENGINE-PREVIEW-DELETE', color: 1, description: 'Member to delete' },
	{ name: 'SAENGINE-SELECTION', color: 2, description: 'Selected members (yellow, as CAD highlights; orange on a light canvas)' },
	{ name: 'SAENGINE-WINDOW', color: 5, description: 'Selection window (members inside)' },
	{ name: 'SAENGINE-CROSSING', color: 3, linetype: 'DASHED', description: 'Crossing window (members touched)' },
];

/** The fill tool's choices: what it places, and along which grid segments. */
const FILL_CHOICES: readonly { readonly kind: FillKind; readonly direction: FillDirection; readonly label: string }[] = [
	{ kind: 'columns', direction: 'both', label: localize('fill.columns', "Columns at Intersections") },
	{ kind: 'beams', direction: 'both', label: localize('fill.beams', "Beams on Grid Segments") },
	{ kind: 'beams', direction: 'x', label: localize('fill.beamsX', "Beams along X") },
	{ kind: 'beams', direction: 'y', label: localize('fill.beamsY', "Beams along Y") },
	{ kind: 'slabs', direction: 'both', label: localize('fill.slabs', "Slabs in Bays") },
	{ kind: 'walls', direction: 'both', label: localize('fill.walls', "Walls on Grid Segments") },
	{ kind: 'walls', direction: 'x', label: localize('fill.wallsX', "Walls along X") },
	{ kind: 'walls', direction: 'y', label: localize('fill.wallsY', "Walls along Y") },
];

/** Plural names of the member groups, for the properties of a multi-selection. */
const GROUP_LABEL: { readonly [group in IMemberRef['group']]: string } = {
	columns: localize('group.columns', "columns"),
	beams: localize('group.beams', "beams"),
	walls: localize('group.walls', "walls"),
	slabs: localize('group.slabs', "slabs"),
	footings: localize('group.footings', "footings"),
};

const FILL_TOOL: { readonly [kind in FillKind]: PlacementTool } = { columns: 'column', beams: 'beam', walls: 'wall', slabs: 'slab' };

/**
 * "150, -200", "150 -200" or "@150,-200" (AutoCAD's relative form) as a displacement in mm; in
 * US customary display units typed in feet and inches (C13: `5'-0", 0`).
 */
function parseDisplacement(text: string): CadPoint | undefined {
	const parts = parseList(text);
	return parts && parts.length === 2 ? [parts[0], parts[1]] : undefined;
}

/** C13: a hint or notice about typed lengths in the display units: `si` as it is in SI, `us` in US customary units. */
function inUnits(si: string, us: string): string {
	return isConverted('mm') ? us : si;
}

/**
 * An edit made in the floor plan editor: of the floor plan, or of its loads file (the model
 * versions before and after it, and its notice). A loads edit keeps the plan's version then, so
 * an edit of the plan made since (Grids & Stories, the text) is undone first.
 */
interface IPlanEdit {
	readonly file: 'plan' | 'loads';
	readonly before: number;
	readonly after: number;
	readonly label: string;
	readonly plan?: number;
}

/** Storage of the underlays hidden with Hide Underlay (view state: the floor plan is not edited). */
const HIDDEN_UNDERLAYS_KEY = 'saengine.floorPlan.hiddenUnderlays';
/** Storage of the story shown last, per floor plan. */
const STORY_KEY = 'saengine.floorPlan.story';
/** Storage of the user's choice to show or hide grid lines. */
const SHOW_GRID_LINES_KEY = 'saengine.floorPlan.showGridLines';

/** The selection service's name for this editor. */
const SELECTION_SOURCE = 'floorPlan';

function parse(model: ITextModel | undefined): unknown {
	try {
		return model ? JSON.parse(model.getValue()) : undefined;
	} catch {
		return undefined;
	}
}

function isObject(value: unknown): value is { readonly [key: string]: unknown } {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `shape` moved by `dx`, `dy`. */
function shifted(shape: IMemberShape, dx: number, dy: number): IMemberShape {
	const outline = shape.outline;
	return outline.kind === 'circle'
		? { ...shape, outline: { ...outline, center: [outline.center[0] + dx, outline.center[1] + dy] } }
		: { ...shape, outline: { ...outline, points: outline.points.map(([x, y]) => [x + dx, y + dy] as CadPoint) } };
}

function outlineEntities(shape: IMemberShape, layer: string): CadEntitySpec[] {
	const outline = shape.outline;
	return outline.kind === 'circle'
		? [{ kind: 'circle', layer, center: outline.center, radius: outline.radius }]
		: [{ kind: 'polyline', layer, points: outline.points, closed: true }];
}

/**
 * The floor plan (`floor-plan.json`) in the CAD editor, one story at a time, in the shared editor
 * frame: the story and the drawing tools in the toolbar (the rest in its overflow menu), the plan,
 * the selected member's properties (or the story's) in the properties panel, and the tool hint,
 * counts and cursor position in the status line. The floor plan owns the building's layout: this
 * editor places and deletes members as undoable edits of its text model, which the Grids &
 * Stories form edits too. Object types come from `objects.json`, read only, so edits there show
 * up as they are made.
 */
export class FloorPlanEditor extends EditorPane implements ICadEditorPane {

	static readonly ID = FloorPlanEditorInput.EDITOR_ID;
	private static datalists = 0;

	private frame!: EditorFrame;
	private cad!: HTMLElement;
	private host!: HTMLElement;
	private message!: HTMLElement;
	/** What to do first on a plan without members; closed for the session with its X. */
	private emptyState!: HTMLElement;
	private emptyKey = '';
	private emptyDismissed = false;
	private readonly emptyDisposables = this._register(new DisposableStore());
	private storyControl!: RibbonSelectModel;
	private typeControl!: RibbonSelectModel;
	private typedGroup!: HTMLElement;
	private typedControl!: RibbonElementControl;
	private readonly typedControls = this._register(new DisposableStore());
	/** The typed length of the beam or wall being drawn, while one is. */
	private lengthBox: InputBox | undefined;
	/** Tool and picked member the typed controls were built for. */
	private typedKey = '';
	/** What the editor shows as underlay now (story, file and placement), to reload only on change. */
	private underlayKey: string | undefined;
	private underlayProblem: string | undefined;
	/** The underlay's lines on the plan (a PDF page's), for object snaps; none for a DXF or DWG. */
	private underlaySegments: ISnapSegment[] = [];
	/** A PDF underlay's page count, as its last conversion said. */
	private underlayPages = 0;
	/** A PDF underlay was just attached: zoom to it once it shows. */
	private zoomToUnderlay = false;
	/** Calibrate, Move, Rotate or Align Underlay under way: the points clicked so far. */
	private underlayPick: { readonly kind: UnderlayPick; readonly points: CadPoint[] } | undefined;

	private editor: CadEditorApi | undefined;
	private cadBar!: FloorPlanCadBar;
	private readonly draftProperties: FloorPlanDraftProperties;
	private planModel: ITextModel | undefined;
	private objects: ITextModel | undefined;
	/** Optional, for the properties panel: material names and the building model's state. */
	private materials: ITextModel | undefined;
	private bim: ITextModel | undefined;
	/** Optional: the project settings, for the code's stiffness factors the modifiers inherit. */
	private settings: ITextModel | undefined;
	/** Optional: the soil report, whose site's plot is drawn under every story. */
	private soil: ITextModel | undefined;
	/** The backend's check of the floor plan against the plot, and the model versions it was made for. */
	private plotCheck: IPlotCheckResult | undefined;
	private plotCheckKey: string | undefined;
	private readonly plotScheduler = this._register(new RunOnceScheduler(() => void this.checkPlot(), 400));
	private plan: IFloorPlan | undefined;
	private storyIds: string[] = [];
	private fitPending = false;
	/** Set once the user zooms or pans: from then on a resize keeps their view. */
	private userView = false;
	private readonly fitScheduler = this._register(new RunOnceScheduler(() => this.editor?.zoomExtents(), 100));
	private lightCanvas = false;

	private tool: Tool = 'select';
	/** Object type chosen per tool. */
	private readonly types = new Map<PlacementTool, string>();
	private typeIds: string[] = [];
	/** First point of a beam or wall being placed. */
	private chainStart: ISnap | undefined;
	/** Where the end of the beam or wall under the mouse snaps, for the status line. */
	private hoverSnap: ISnap | undefined;
	/** Member picked by the Move or Rotate tool. */
	private picked: IMemberShape | undefined;
	/** Corners of the polygon slab being drawn. */
	private polygon: CadPoint[] = [];
	private hover: CadPoint | undefined;
	private notice: string | undefined;
	/** Set while this editor writes the floor plan. */
	private writing = false;
	/** The model versions around this editor's last write, until its notice names it. */
	private pendingWrite: { readonly before: number; readonly after: number } | undefined;
	/**
	 * This editor's edits, last on top, for Undo and Redo: the floor plan's and the loads file's
	 * (two files, one history), each with the versions around it and what it did.
	 */
	private undoStack: IPlanEdit[] = [];
	private redoStack: IPlanEdit[] = [];
	private actionsKey = '';
	/** A narrow editor keeps the tools, Zoom Extents and the panel toggle; the rest goes to "...". */
	private compact = false;
	/** A very narrow editor also moves Move, Rotate and Delete to "...". */
	private narrow = false;

	/** The members selected on the plan; the selection service holds the one picked last. */
	private selected: IMemberRef[] = [];
	/** The fill tool's choice in {@link FILL_CHOICES}. */
	private fillChoice = 0;
	private fillControl!: RibbonSelectModel;
	/** A window or lasso being dragged with the Select or Fill tool: where it started and where the mouse is. */
	private drag: {
		readonly start: CadPoint;
		readonly client: { readonly x: number; readonly y: number };
		current?: CadPoint;
		points?: CadPoint[];
		lassoModeOverride?: 'window' | 'crossing' | 'fence';
	} | undefined;
	private lastClickTime = 0;
	private lastClickPos: { readonly x: number; readonly y: number } | undefined;
	private cycleIndex = 0;
	private selectionCyclingActive = false;
	/** Floating pick list beside the cursor for overlapping members/drafting entities. */
	private selectionCyclePopup: SelectionCyclePopup | undefined;
	/** Members copied with Ctrl+C, with their outlines for the paste preview. */
	private clipboard: { readonly data: IFloorPlanClipboard; readonly shapes: readonly IMemberShape[] } | undefined;
	/** Set by Ctrl+V until the base point is clicked. */
	private pasting = false;

	private readonly toolActions = new Map<Tool, Action>();
	private readonly undoAction = this._register(new Action('saengine.floorPlan.undo', localize('floorPlan.undo', "Undo"), ThemeIcon.asClassName(Codicon.discard), false, () => this.undoRedo(false)));
	private readonly redoAction = this._register(new Action('saengine.floorPlan.redo', localize('floorPlan.redo', "Redo"), ThemeIcon.asClassName(Codicon.redo), false, () => this.undoRedo(true)));
	private readonly zoomAction = this._register(new Action('saengine.floorPlan.zoomExtents', localize('floorPlan.zoomExtents', "Zoom Extents"), ThemeIcon.asClassName(Codicon.screenFull), true, async () => {
		this.userView = false;
		this.editor?.zoomExtents();
	}));
	private showGridLines = true;
	private readonly gridLinesAction = this._register(new Action('saengine.floorPlan.toggleGridLines', localize('floorPlan.gridLines', "Grid Lines"), ThemeIcon.asClassName(Codicon.symbolNumeric), true, async () => this.toggleGridLines()));
	private readonly underlayAction = this._register(new Action('saengine.floorPlan.underlay.toggle', localize('floorPlan.hideUnderlay', "Hide Underlay"), ThemeIcon.asClassName(Codicon.eye), false, async () => this.toggleUnderlay()));
	private readonly commandLineAction = this._register(new Action('saengine.floorPlan.toggleCommandLine', localize('floorPlan.showCommandLine', "Show Command Line (:)"), ThemeIcon.asClassName(Codicon.terminal), true, async () => this.toggleCommandLine()));
	private readonly attachUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.attach', localize('floorPlan.attachUnderlay', "Attach Underlay..."), undefined, false, () => this.attachUnderlay()));
	private readonly removeUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.remove', localize('floorPlan.removeUnderlay', "Remove Underlay"), undefined, false, async () => this.changeUnderlay((this.input as FloorPlanEditorInput | undefined)?.story, undefined)));
	private readonly calibrateUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.calibrate', localize('floorPlan.calibrateUnderlay', "Calibrate Underlay Scale..."), undefined, false, async () => this.startUnderlayPick('calibrate')));
	private readonly moveUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.move', localize('floorPlan.moveUnderlay', "Move Underlay"), undefined, false, async () => this.startUnderlayPick('move')));
	private readonly rotateUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.rotate', localize('floorPlan.rotateUnderlay', "Rotate Underlay..."), undefined, false, async () => this.startUnderlayPick('rotate')));
	private readonly alignUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.align', localize('floorPlan.alignUnderlay', "Align Underlay to Grid"), undefined, false, async () => this.startUnderlayPick('align')));
	private readonly lockUnderlayAction = this._register(new Action('saengine.floorPlan.underlay.lock', localize('floorPlan.lockUnderlay', "Lock Underlay"), undefined, false, async () => this.toggleUnderlayLock()));
	private readonly underlayPageAction = this._register(new Action('saengine.floorPlan.underlay.page', localize('floorPlan.underlayPage', "Underlay Page..."), undefined, false, () => this.pickUnderlayPage()));
	private readonly exportWorkbookAction = this._register(new Action('saengine.floorPlan.workbook.export', localize('floorPlan.exportWorkbook', "Export to Excel..."), undefined, false, () => this.exportWorkbook()));
	private readonly importWorkbookAction = this._register(new Action('saengine.floorPlan.workbook.import', localize('floorPlan.importWorkbook', "Import from Excel..."), undefined, false, () => this.importWorkbook()));
	private readonly exportAction = this._register(new Action('saengine.floorPlan.exportDxf', localize('floorPlan.exportDxf', "Export DXF"), undefined, false, () => this.exportDxf()));
	/** Footings are placed in 9 Substructure since Part 9: the floor plan's Footing tool opens it. */
	private readonly foundationsAction = this._register(new Action('saengine.floorPlan.openSubstructure', localize('floorPlan.openSubstructure', "Place Footings in 9 Substructure"), ThemeIcon.asClassName(Codicon.symbolStructure), true, async () => this.openPart('substructure')));
	/** Typical floors: a master story and the stories that repeat its plan. */
	private readonly typicalAction = this._register(new Action('saengine.floorPlan.typicalFloors', localize('floorPlan.typicalFloors', "Typical Floors..."), ThemeIcon.asClassName(Codicon.layers), false, () => this.editTypicalFloors()));
	private readonly objectsAction = this._register(new Action('saengine.floorPlan.openObjects', localize('floorPlan.openObjects', "Open Object Types"), undefined, true, async () => this.openPart('objects')));
	private readonly createAction = this._register(new Action('saengine.floorPlan.create', localize('floorPlan.create', "Create Floor Plan"), undefined, true, () => this.createFloorPlan()));
	private readonly selectAllAction = this._register(new Action('saengine.floorPlan.bulk.selectAll', localize('floorPlan.selectAll', "Select All on Story (Ctrl+A)"), undefined, true, async () => { this.select(selectAll(this.plan?.members ?? [])); this.updateToolbar(); this.schedulePreview(); }));
	private readonly selectTypeAction = this._register(new Action('saengine.floorPlan.bulk.selectByType', localize('floorPlan.selectByType', "Select by Type..."), undefined, true, () => this.pickSelectByType()));
	private readonly copyStoriesAction = this._register(new Action('saengine.floorPlan.bulk.copyToStories', localize('floorPlan.copyToStories', "Copy Selection to Stories..."), ThemeIcon.asClassName(Codicon.layers), false, () => this.pickCopyToStories()));
	private readonly mirrorAction = this._register(new Action('saengine.floorPlan.bulk.mirror', localize('floorPlan.mirror', "Mirror Selection..."), ThemeIcon.asClassName(Codicon.mirror), false, () => this.pickMirror()));
	private readonly convertBeamAction = this._register(new Action('saengine.floorPlan.convert.beam', localize('floorPlan.convertBeams', "Convert to Beams"), undefined, false, () => this.pickConversion('beam')));
	private readonly convertWallAction = this._register(new Action('saengine.floorPlan.convert.wall', localize('floorPlan.convertWalls', "Convert to Walls"), undefined, false, () => this.pickConversion('wall')));
	private readonly convertSlabAction = this._register(new Action('saengine.floorPlan.convert.slab', localize('floorPlan.convertSlab', "Convert to Slab"), undefined, false, () => this.pickConversion('slab')));
	private readonly deleteSelectionAction = this._register(new Action('saengine.floorPlan.bulk.deleteSelection', localize('floorPlan.deleteSelection', "Delete Selection (Delete)"), undefined, false, async () => this.runCommand({ kind: 'delete' })));

	private readonly inputDisposables = this._register(new DisposableStore());
	private readonly propertiesDisposables = this._register(new DisposableStore());
	private readonly chromeDisposable = this._register(new MutableDisposable());
	private readonly renderScheduler = this._register(new RunOnceScheduler(() => this.renderPlan(), 150));
	private readonly previewFrame = this._register(new MutableDisposable());
	/** The story currently loaded into the CAD editor. */
	private currentDraftingStory: string | undefined;
	/** Line and point loads of `05 Floor Plan/loads.json`, drawn on the plan and edited in the properties panel. */
	private readonly loadsFile: FloorPlanLoadsFile;
	private readonly loadsPanel: FloorPlanLoadsPanel;
	/** View state kept across sessions: hidden underlays, the story shown. */
	private readonly viewStorage: IStorageService;

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@IContextViewService private readonly contextViewService: IContextViewService,
		@IEditorService private readonly editorService: IEditorService,
		@IFileService private readonly fileService: IFileService,
		@ISaengineModelSelectionService private readonly selectionService: ISaengineModelSelectionService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IUndoRedoService private readonly undoRedoService: IUndoRedoService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@ICommandService private readonly commandService: ICommandService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@INotificationService private readonly notificationService: INotificationService,
		@ISaenginePartStatusService private readonly partStatusService: ISaenginePartStatusService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IDialogService private readonly dialogService: IDialogService,
		@ISaengineCoEditingPresenceService private readonly presenceService: ISaengineCoEditingPresenceService,
		@ISaengineActionsService private readonly actionsService: ISaengineActionsService,
	) {
		super(FloorPlanEditor.ID, group, telemetryService, themeService, storageService);
		this.viewStorage = storageService;
		this.showGridLines = this.viewStorage.getBoolean(SHOW_GRID_LINES_KEY, StorageScope.PROFILE, true);
		this.gridLinesAction.checked = this.showGridLines;
		this.gridLinesAction.tooltip = localize('floorPlan.gridLinesTip', "Show or hide the grid lines (the grid stays; snapping to it still works)");
		this.loadsFile = this._register(this.instantiationService.createInstance(FloorPlanLoadsFile));
		this.loadsPanel = this._register(this.instantiationService.createInstance(FloorPlanLoadsPanel, this.loadsFile));
		this.draftProperties = this._register(this.instantiationService.createInstance(FloorPlanDraftProperties));
		this._register(this.loadsFile.onDidChange(() => this.renderScheduler.schedule()));
		// Live co-editing: the colleagues' selections in this plan, outlined in their colours.
		this._register(this.presenceService.onDidChange(resource => {
			if (isEqual(resource, this.input?.resource)) {
				this.renderScheduler.schedule();
			}
		}));
		this._register(this.selectionService.onDidChangeSelection(({ source, selection }) => {
			if (source !== SELECTION_SOURCE) {
				// Selected elsewhere (Model Explorer, BIM): that member alone.
				this.selected = selection?.kind === 'member' ? [{ group: selection.group, id: selection.id }] : [];
				this.followSelection();
			}
			this.schedulePreview();
			this.renderProperties();
		}));
		this._register(this.editorService.onDidActiveEditorChange(() => {
			if (this.editorService.activeEditorPane !== this) {
				this.selectionCyclePopup?.close();
			}
		}));
	}

	/** The floor plan file, for undo and redo. */
	get resource() {
		return (this.input as FloorPlanEditorInput | undefined)?.resource;
	}

	protected createEditor(parent: HTMLElement): void {
		const frame = this.frame = this._register(this.instantiationService.createInstance(EditorFrame, parent, {
			id: FloorPlanEditor.ID,
			ariaLabel: localize('floorPlan.toolbar', "Floor Plan"),
			properties: { title: localize('floorPlan.properties', "Properties") },
		}));
		frame.element.classList.add('saengine-floor-plan');
		frame.element.tabIndex = -1;

		// The model view's Plan | 3D | Analysis switch, before the story.
		this.storyControl = this._register(new RibbonSelectModel({
			id: 'saengine.floorPlan.story',
			ariaLabel: localize('floorPlan.storyAria', "Story shown in the floor plan"),
			label: localize('floorPlan.storyLabel', "Story"),
			tooltip: localize('floorPlan.storyAria', "Story shown in the floor plan"),
			items: [],
			width: 'normal',
		}));
		this._register(frame.addViewControl(this.storyControl));
		this._register(this.storyControl.onDidSelect(async ({ index }) => {
			const input = this.input as FloorPlanEditorInput | undefined;
			if (input && this.storyIds[index] !== input.story) {
				await this.switchStory(this.storyIds[index]);
				this.resetGesture();
				// The last story's notice and the members picked there do not belong to this one.
				this.notice = undefined;
				this.renderPlan(); // keeps the selected members on this story's plan
				this.select(this.selected);
			}
		}));

		// Inline controls of the active tool: what the fill places, the object type to place, the typed move or angle.
		this.fillControl = this._register(new RibbonSelectModel({
			id: 'saengine.floorPlan.fill',
			ariaLabel: localize('floorPlan.fillAria', "What the fill tool places"),
			label: localize('floorPlan.fill', "Fill"),
			tooltip: localize('floorPlan.fillAria', "What the fill tool places"),
			items: FILL_CHOICES.map((c, i) => ({ id: String(i), label: c.label })),
			selectedId: String(this.fillChoice),
			visible: false,
		}));
		this._register(this.fillControl.onDidSelect(({ index }) => {
			this.fillChoice = index;
			this.updateToolbar();
		}));
		this._register(frame.addToolControl(this.fillControl));
		this.typeControl = this._register(new RibbonSelectModel({
			id: 'saengine.floorPlan.type',
			ariaLabel: localize('floorPlan.typeAria', "Object type to place"),
			label: localize('floorPlan.type', "Type"),
			tooltip: localize('floorPlan.typeAria', "Object type to place"),
			items: [],
			selectedId: '',
			visible: false,
		}));
		this._register(this.typeControl.onDidSelect(({ index }) => {
			const tool = this.placementTool;
			if (tool && this.typeIds[index]) {
				this.types.set(tool, this.typeIds[index]);
			} else if (tool && tool !== 'footing' && index >= this.typeIds.length) {
				void this.createType(tool);
			}
		}));
		this._register(frame.addToolControl(this.typeControl));
		this.typedGroup = $('.floor-plan-inline');
		this.typedControl = this._register(new RibbonElementControl({
			id: 'saengine.floorPlan.typed',
			element: this.typedGroup,
			visible: false,
		}));
		this._register(frame.addToolControl(this.typedControl));

		for (const { tool, label, icon } of TOOLS) {
			this.toolActions.set(tool, this._register(new Action(`saengine.floorPlan.tool.${tool}`, label, ThemeIcon.asClassName(icon), true, async () => this.setTool(tool))));
		}

		this.cad = append(frame.main, $('.saengine-cad-editor.with-layout-tabs'));
		this.host = append(this.cad, $('.cad-host'));
		this.message = append(this.cad, $('.cad-message'));
		this.emptyState = append(this.cad, $('.floor-plan-empty.hidden'));
		this.mountAutoCadChrome();
		this.cadBar = this._register(this.instantiationService.createInstance(FloorPlanCadBar, this.cad));
		this.selectionCyclePopup = this._register(new SelectionCyclePopup(this.cad));
		this.registerMouse();
		this._register(addDisposableListener(frame.element, EventType.KEY_DOWN, e => this.onKey(e)));
		// The floor plan's own commands typed on the CAD command line (select, fill, copy, ...).
		this._register(addDisposableListener(getWindow(frame.element), EventType.KEY_DOWN, e => this.onCommandLineKey(e), true));
		this._register(addDisposableListener(this.host, EventType.FOCUS_IN, e => this.suggestCommands(e)));
		this.lightCanvas = isLightCanvas(this.themeService.getColorTheme());
		this.updateToolbar();
		this.updateStatus();
		this.renderProperties();
	}

	private acadPaletteDrawer: HTMLElement | undefined;
	private acadPaletteKind: 'properties' | 'layers' | 'tools' | 'xrefs' | 'inquiry' | undefined;
	private acadPaletteDisposables = this._register(new DisposableStore());
	private acadQuickPropsEl: HTMLElement | undefined;
	private acadQuickPropsDisposables = this._register(new DisposableStore());
	private quickPropsEnabled = true;
	private readonly savedLayerStates = new Map<string, ReadonlyArray<{ name: string; on: boolean; frozen: boolean; locked: boolean }>>();
	private readonly savedNamedViews = new Map<string, { zoomPct: number; layout: string }>();
	private ucsAngleDeg = 0;
	private layerFilterMode: 'all' | 'on' | 'frozen' | 'locked' | 'draft' = 'all';
	private readonly autosaveScheduler = this._register(new RunOnceScheduler(() => void this.writeAutosaveSnapshot(), 15000));
	private quickCalcHistory: string[] = [];
	private acadRecBadge: HTMLElement | undefined;
	private acadViewCubeEl: HTMLElement | undefined;
	private acadNavBarEl: HTMLElement | undefined;
	private acadUcsEl: HTMLElement | undefined;
	private acadWcsPill: HTMLButtonElement | undefined;
	private acadStyleBtn: HTMLButtonElement | undefined;
	private acadZoomInput: HTMLInputElement | undefined;
	private acadSpacePill: HTMLButtonElement | undefined;
	private baseUnitsPerPixel: number | undefined;
	private activateLayoutFn: ((name: string) => void) | undefined;
	private recordingMacro = false;
	private recordedMacroCommands: string[] = [];
	private activeLayoutName = 'Model';
	private syncPaperChromeFn: (() => void) | undefined;
	private readonly layoutConfigs = new Map<string, {
		sheet: string;
		orientation: 'Landscape' | 'Portrait';
		scale: string;
		locked: boolean;
		plotStyle: 'acad.ctb' | 'monochrome.ctb' | 'grayscale.ctb' | 'screening50.ctb';
		activeViewportId: string;
		viewports: Array<{ id: string; label: string; scale: string; locked: boolean; frozenLayers: string[] }>;
	}>([
		['Layout1', {
			sheet: 'ISO A1', orientation: 'Landscape', scale: '1:100', locked: false, plotStyle: 'monochrome.ctb',
			activeViewportId: 'VP1', viewports: [{ id: 'VP1', label: 'VP1 (Main Plan)', scale: '1:100', locked: false, frozenLayers: [] }],
		}],
		['Layout2', {
			sheet: 'ISO A3', orientation: 'Landscape', scale: '1:200', locked: false, plotStyle: 'acad.ctb',
			activeViewportId: 'VP1', viewports: [{ id: 'VP1', label: 'VP1 (Key Plan)', scale: '1:200', locked: false, frozenLayers: [] }],
		}],
	]);

	/** Mounts AutoCAD-standard Viewport Controls, ViewCube, Nav Bar, UCS Icon, Paper Space Layout Manager, and Dockable Palettes. */
	private mountAutoCadChrome(): void {
		// Prevent mouse/pointer/wheel events on HUD overlays from bubbling into the underlying CAD canvas.
		const shieldOverlay = (el: HTMLElement) => {
			for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu']) {
				this._register(addDisposableListener(el, ev, e => e.stopPropagation()));
			}
		};

		// 1. Top-left Viewport Controls: [-][Top][2D Wireframe]
		const vp = append(this.cad, $('.acad-viewport-controls'));
		shieldOverlay(vp);
		const menuBtn = append(vp, $<HTMLButtonElement>('button.acad-vp-btn', { type: 'button', title: localize('acad.vp.menu', "Viewport Controls — Palettes & Tools") }, '[-]'));
		this._register(addDisposableListener(menuBtn, EventType.CLICK, async () => {
			const pick = await this.quickInputService.pick([
				{ label: localize('acad.vp.mProps', "Properties Palette (Ctrl+1)"), id: 'props' },
				{ label: localize('acad.vp.mLayers', "Layer Properties Manager"), id: 'layers' },
				{ label: localize('acad.vp.mTools', "Tool & Block Palette"), id: 'tools' },
				{ label: localize('acad.vp.mXrefs', "External References (Xref)"), id: 'xrefs' },
				{ label: localize('acad.vp.mInq', "Inquiry & QuickCalc"), id: 'inquiry' },
				{ label: localize('acad.vp.mOsnap', "OSNAP Settings"), id: 'osnap' },
				{ label: localize('acad.vp.mCli', "Toggle Command Line"), id: 'cli' },
				{ label: localize('acad.vp.mGrid', "Toggle Structural Grid Lines"), id: 'grid' },
			], { placeHolder: localize('acad.vp.menuPh', "Viewport Controls") });
			if (!pick) { return; }
			if (pick.id === 'props') { this.togglePropertiesPalette(); }
			else if (pick.id === 'layers') { this.toggleLayerManagerPalette(); }
			else if (pick.id === 'tools') { this.toggleToolPalette(); }
			else if (pick.id === 'xrefs') { this.toggleXrefPalette(); }
			else if (pick.id === 'inquiry') { this.toggleInquiryPalette(); }
			else if (pick.id === 'osnap') { void this.openOsnapSettingsDialog(); }
			else if (pick.id === 'cli') { this.toggleCommandLine(); }
			else if (pick.id === 'grid') { this.toggleGridLines(); }
		}));

		const viewBtn = append(vp, $<HTMLButtonElement>('button.acad-vp-btn', { type: 'button', title: localize('acad.vp.top', "Plan & Named View Controls") }, '[Top]'));
		this._register(addDisposableListener(viewBtn, EventType.CLICK, async () => {
			const pick = await this.quickInputService.pick([
				{ label: localize('acad.vp.ze', "Zoom Extents (Fit All)"), id: 'extents' },
				{ label: localize('acad.vp.zw', "Zoom Window (ZOOM)"), id: 'zoom' },
				{ label: localize('acad.vp.pan', "Pan (PAN)"), id: 'pan' },
				{ label: localize('acad.vp.saveView', "Save Named View..."), id: 'saveView' },
				{ label: localize('acad.vp.restView', "Restore Named View ({0})...", this.savedNamedViews.size), id: 'restView' },
				{ label: localize('acad.vp.regen', "Regenerate Drawing (REGEN)"), id: 'regen' },
			], { placeHolder: localize('acad.vp.viewPh', "Select View Action") });
			if (!pick) { return; }
			if (pick.id === 'extents') { this.zoomExtentsAndSync(); }
			else if (pick.id === 'zoom') { void this.executeCadCommand('zoom'); }
			else if (pick.id === 'pan') { void this.executeCadCommand('pan'); }
			else if (pick.id === 'saveView') { void this.saveNamedViewPrompt(); }
			else if (pick.id === 'restView') { void this.restoreNamedViewPrompt(); }
			else if (pick.id === 'regen') { void this.executeCadCommand('REGEN'); }
		}));

		const visualModes: readonly ('wireframe' | 'monochrome' | 'contrast')[] = ['wireframe', 'monochrome', 'contrast'];
		let styleIdx = 0;
		const styleBtn = append(vp, $<HTMLButtonElement>('button.acad-vp-btn.active', { type: 'button', title: localize('acad.vp.wireframe', "Cycle Visual Style (2D Wireframe / Monochrome Plot / High Contrast)") }, '[2D Wireframe]'));
		this.acadStyleBtn = styleBtn;
		this._register(addDisposableListener(styleBtn, EventType.CLICK, () => {
			styleIdx = (styleIdx + 1) % visualModes.length;
			this.setVisualStyle(visualModes[styleIdx]);
		}));

		this.acadRecBadge = append(vp, $('span.acad-rec-badge.hidden', undefined, '● REC'));

		// 2. Top-right ViewCube (N/S/E/W + TOP) + WCS pill
		const vc = append(this.cad, $('.acad-viewcube'));
		shieldOverlay(vc);
		this.acadViewCubeEl = vc;
		append(vc, $('span.acad-vc-cardinal.acad-vc-n', undefined, 'N'));
		append(vc, $('span.acad-vc-cardinal.acad-vc-s', undefined, 'S'));
		append(vc, $('span.acad-vc-cardinal.acad-vc-w', undefined, 'W'));
		append(vc, $('span.acad-vc-cardinal.acad-vc-e', undefined, 'E'));
		const topFace = append(vc, $<HTMLButtonElement>('button.acad-vc-face', { type: 'button', title: localize('acad.vc.reset', "Reset to Top Plan View (Zoom Extents)") }, 'TOP'));
		this._register(addDisposableListener(topFace, EventType.CLICK, () => this.zoomExtentsAndSync()));

		const wcsPill = append(this.cad, $<HTMLButtonElement>('button.acad-wcs-pill', { type: 'button', title: localize('acad.wcs.tip', "Coordinate System & Precision (WCS / UCS)") }, 'WCS ⌄'));
		this.acadWcsPill = wcsPill;
		shieldOverlay(wcsPill);
		this._register(addDisposableListener(wcsPill, EventType.CLICK, () => void this.openUcsManagerDialog()));

		// 3. Vertical Navigation Bar (Pan, Zoom In, Zoom Out, Zoom Extents, Zoom Window, Layers, Tools, Xrefs, AI)
		const nav = append(this.cad, $('.acad-navbar'));
		shieldOverlay(nav);
		this.acadNavBarEl = nav;
		const addNavBtn = (icon: ThemeIcon, tip: string, onClick: () => void) => {
			const btn = append(nav, $<HTMLButtonElement>('button.acad-nav-btn', { type: 'button', title: tip }));
			append(btn, $(`span${ThemeIcon.asCSSSelector(icon)}`));
			this._register(addDisposableListener(btn, EventType.CLICK, e => {
				e.preventDefault();
				e.stopPropagation();
				onClick();
			}));
		};
		addNavBtn(Codicon.move, localize('acad.nav.pan', "Pan (PAN)"), () => void this.executeCadCommand('pan'));
		addNavBtn(Codicon.zoomIn, localize('acad.nav.zoomIn', "Zoom In (+25%)"), () => this.zoomStep(1.25));
		addNavBtn(Codicon.zoomOut, localize('acad.nav.zoomOut', "Zoom Out (-20%)"), () => this.zoomStep(0.8));
		addNavBtn(Codicon.screenFull, localize('acad.nav.zoomExtents', "Zoom Extents (Fit 100%)"), () => this.zoomExtentsAndSync());
		addNavBtn(Codicon.search, localize('acad.nav.zoomWindow', "Zoom Window (ZOOM)"), () => void this.executeCadCommand('zoom'));
		addNavBtn(Codicon.settings, localize('acad.nav.props', "Properties Palette (Ctrl+1)"), () => this.togglePropertiesPalette());
		addNavBtn(Codicon.layers, localize('acad.nav.layers', "Layer Properties Manager Palette"), () => this.toggleLayerManagerPalette());
		addNavBtn(Codicon.tools, localize('acad.nav.tools', "Tool & Block Palette"), () => this.toggleToolPalette());
		addNavBtn(Codicon.references, localize('acad.nav.xrefs', "External References (Xref) Palette"), () => this.toggleXrefPalette());
		addNavBtn(Codicon.symbolRuler, localize('acad.nav.inquiry', "Inquiry & QuickCalc Palette"), () => this.toggleInquiryPalette());
		addNavBtn(Codicon.sparkle, localize('acad.nav.ai', "AI CAD Assistant"), () => void this.commandService.executeCommand('saengine.ai.openChat'));

		// 4. Bottom-left UCS Icon (X / Y Orthogonal Axes)
		const ucs = append(this.cad, $('.acad-ucs-icon', { title: localize('acad.ucs.tip', "World Coordinate System (WCS)") }));
		this.acadUcsEl = ucs;
		append(ucs, $('span.acad-ucs-y-lbl', undefined, 'Y'));
		append(ucs, $('.acad-ucs-y-axis'));
		append(ucs, $('.acad-ucs-origin'));
		append(ucs, $('.acad-ucs-x-axis'));
		append(ucs, $('span.acad-ucs-x-lbl', undefined, 'X'));

		// 5. Dockable Palette Drawer (Properties / Layers / Tools / Xrefs / Inquiry)
		this.acadPaletteDrawer = append(this.cad, $('.acad-palette-drawer.hidden'));
		shieldOverlay(this.acadPaletteDrawer);

		// 5b. Floating Quick Properties Popover (shown on selection when QP is enabled)
		this.acadQuickPropsEl = append(this.cad, $('.acad-quick-props.hidden'));
		shieldOverlay(this.acadQuickPropsEl);

		// 6. Paper Space Sheet Frame + Interactive Page Setup Bar (shown when Layout1 / Layout2 is active)
		const paperFrame = append(this.cad, $('.acad-paper-frame'));
		const paperBar = append(paperFrame, $('.acad-paper-bar'));
		shieldOverlay(paperBar);
		const sheetSel = append(paperBar, $<HTMLSelectElement>('select.acad-paper-select', { title: localize('acad.ps.sheet', "Paper Size") }));
		for (const sz of ['ISO A1', 'ISO A2', 'ISO A3', 'ISO A4', 'ARCH D']) {
			append(sheetSel, $('option', { value: sz }, sz));
		}
		const orientSel = append(paperBar, $<HTMLSelectElement>('select.acad-paper-select', { title: localize('acad.ps.orient', "Orientation") }));
		for (const or of ['Landscape', 'Portrait']) {
			append(orientSel, $('option', { value: or }, or));
		}
		const vpSel = append(paperBar, $<HTMLSelectElement>('select.acad-paper-select', { title: localize('acad.ps.vp', "Active Floating Viewport") }));
		const addVpBtn = append(paperBar, $<HTMLButtonElement>('button.acad-paper-btn', { type: 'button', title: localize('acad.ps.addVp', "Add Floating Viewport (MVIEW)") }, '+ VP'));
		const vpLayerBtn = append(paperBar, $<HTMLButtonElement>('button.acad-paper-btn', { type: 'button', title: localize('acad.ps.vpLayers', "Per-Viewport Frozen Layers") }, 'VP Layers'));
		const scaleSel = append(paperBar, $<HTMLSelectElement>('select.acad-paper-select', { title: localize('acad.ps.scale', "Viewport Scale") }));
		for (const sc of ['Fit', '1:25', '1:50', '1:100', '1:200', '1:500']) {
			append(scaleSel, $('option', { value: sc }, sc));
		}
		const ctbSel = append(paperBar, $<HTMLSelectElement>('select.acad-paper-select', { title: localize('acad.ps.ctb', "Plot Style Table (CTB)") }));
		for (const ctb of ['acad.ctb', 'monochrome.ctb', 'grayscale.ctb', 'screening50.ctb']) {
			append(ctbSel, $('option', { value: ctb }, ctb));
		}
		const lockBtn = append(paperBar, $<HTMLButtonElement>('button.acad-paper-btn', { type: 'button', title: localize('acad.ps.lock', "Lock / Unlock Paper Space Viewport") }, localize('acad.ps.unlocked', "Unlocked")));
		const pubBtn = append(paperBar, $<HTMLButtonElement>('button.acad-paper-btn', { type: 'button', title: localize('acad.ps.publish', "Batch Publish Sheet Set (PUBLISH)") }, localize('acad.ps.publishLbl', "Publish Set")));
		const plotBtn = append(paperBar, $<HTMLButtonElement>('button.acad-paper-btn.primary', { type: 'button', title: localize('acad.ps.plot', "Print / Plot Layout to PDF") }, localize('acad.ps.print', "Plot / Print")));
		const paperTitle = append(paperFrame, $('.acad-paper-titleblock', undefined, 'LAYOUT1 · ISO A1 · SCALE 1:100 · MONOCHROME.CTB'));

		const syncPaperChrome = () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (!cfg) { return; }
			const activeVp = cfg.viewports.find(v => v.id === cfg.activeViewportId) ?? cfg.viewports[0];
			clearNode(vpSel);
			for (const v of cfg.viewports) {
				const opt = append(vpSel, $('option', { value: v.id }, `${v.label} (${v.scale})`));
				if (v.id === activeVp?.id) { opt.setAttribute('selected', 'selected'); }
			}
			if (activeVp) { vpSel.value = activeVp.id; }
			sheetSel.value = cfg.sheet;
			orientSel.value = cfg.orientation;
			scaleSel.value = activeVp?.scale ?? cfg.scale;
			ctbSel.value = cfg.plotStyle;
			const isLocked = activeVp?.locked ?? cfg.locked;
			lockBtn.textContent = isLocked ? localize('acad.ps.locked', "🔒 Locked") : localize('acad.ps.unlocked', "Unlocked");
			lockBtn.classList.toggle('active', isLocked);
			this.cad.classList.toggle('viewport-locked', this.activeLayoutName !== 'Model' && isLocked);
			paperFrame.classList.toggle('portrait', cfg.orientation === 'Portrait');
			if (this.activeLayoutName !== 'Model') {
				this.setVisualStyle(cfg.plotStyle === 'monochrome.ctb' || cfg.plotStyle === 'grayscale.ctb' ? 'monochrome' : 'wireframe');
			}
			const storyTag = this.story ? ` · ${this.story}` : '';
			const vpTag = activeVp ? ` · ${activeVp.id} (${cfg.viewports.length} VP)` : '';
			paperTitle.textContent = `${this.activeLayoutName.toUpperCase()}${storyTag}${vpTag} · ${cfg.sheet} (${cfg.orientation}) · SCALE ${activeVp?.scale ?? cfg.scale} · ${cfg.plotStyle.toUpperCase()}`;
		};
		this.syncPaperChromeFn = syncPaperChrome;

		this._register(addDisposableListener(vpSel, EventType.CHANGE, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (!cfg) { return; }
			cfg.activeViewportId = vpSel.value;
			const vp = cfg.viewports.find(v => v.id === cfg.activeViewportId);
			if (vp) {
				const denom = parseInt(vp.scale.split(':')[1] ?? '100', 10);
				if (Number.isFinite(denom) && denom > 0) { this.editor?.setSysVar('DIMSCALE', denom); }
			}
			syncPaperChrome();
		}));
		this._register(addDisposableListener(addVpBtn, EventType.CLICK, () => void this.addPaperViewport()));
		this._register(addDisposableListener(vpLayerBtn, EventType.CLICK, () => void this.configureViewportFrozenLayers()));
		this._register(addDisposableListener(sheetSel, EventType.CHANGE, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (cfg) { cfg.sheet = sheetSel.value; syncPaperChrome(); }
		}));
		this._register(addDisposableListener(orientSel, EventType.CHANGE, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (cfg) { cfg.orientation = orientSel.value as 'Landscape' | 'Portrait'; syncPaperChrome(); }
		}));
		this._register(addDisposableListener(scaleSel, EventType.CHANGE, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (cfg) {
				cfg.scale = scaleSel.value;
				const vp = cfg.viewports.find(v => v.id === cfg.activeViewportId);
				if (vp) { vp.scale = scaleSel.value; }
				const denom = parseInt(scaleSel.value.split(':')[1] ?? '100', 10);
				if (Number.isFinite(denom) && denom > 0) { this.editor?.setSysVar('DIMSCALE', denom); }
				syncPaperChrome();
				if (cfg.scale === 'Fit') { this.zoomExtentsAndSync(); }
			}
		}));
		this._register(addDisposableListener(ctbSel, EventType.CHANGE, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (cfg) { cfg.plotStyle = ctbSel.value as typeof cfg.plotStyle; syncPaperChrome(); }
		}));
		this._register(addDisposableListener(lockBtn, EventType.CLICK, () => {
			const cfg = this.layoutConfigs.get(this.activeLayoutName);
			if (cfg) {
				cfg.locked = !cfg.locked;
				const vp = cfg.viewports.find(v => v.id === cfg.activeViewportId);
				if (vp) { vp.locked = cfg.locked; }
				syncPaperChrome();
			}
		}));
		this._register(addDisposableListener(pubBtn, EventType.CLICK, () => void this.publishSheetSet()));
		this._register(addDisposableListener(plotBtn, EventType.CLICK, () => {
			getWindow(this.cad).print();
		}));

		// 7. Bottom Model / Layout1 / Layout2 Strip
		const strip = append(this.cad, $('.acad-layout-tabs'));
		shieldOverlay(strip);
		const layouts = ['Model', 'Layout1', 'Layout2'];
		const buttons: HTMLButtonElement[] = [];

		const setActiveLayout = (name: string) => {
			this.activeLayoutName = name;
			const isPaper = name !== 'Model';
			this.cad.classList.toggle('paper-space', isPaper);
			if (!isPaper) {
				this.cad.classList.remove('viewport-locked');
			} else {
				syncPaperChrome();
			}
			if (this.acadSpacePill) {
				this.acadSpacePill.textContent = isPaper ? 'PAPER' : 'MODEL';
				this.acadSpacePill.classList.toggle('active', isPaper);
			}
			for (const b of buttons) {
				b.classList.toggle('active', b.dataset.layout === this.activeLayoutName);
			}
		};
		this.activateLayoutFn = setActiveLayout;

		const addLayoutButton = (name: string) => {
			const btn = append(strip, $<HTMLButtonElement>('button.acad-layout-tab', { type: 'button' }, name));
			btn.dataset.layout = name;
			if (name === this.activeLayoutName) {
				btn.classList.add('active');
			}
			buttons.push(btn);
			this._register(addDisposableListener(btn, EventType.CLICK, () => setActiveLayout(name)));
		};

		for (const name of layouts) {
			addLayoutButton(name);
		}
		const addBtn = append(strip, $<HTMLButtonElement>('button.acad-layout-tab.acad-layout-add', { type: 'button', title: localize('acad.layout.new', "New Paper Space Layout") }, '+'));

		// AutoCAD bottom-right Zoom % textfield, Zoom -/+/Fit, MODEL/PAPER, Annotation Scale, LWT, Units, Clean Screen
		const statusRight = append(strip, $('.acad-status-right'));
		const zoomGroup = append(statusRight, $('.acad-zoom-group'));
		const zoomOutBtn = append(zoomGroup, $<HTMLButtonElement>('button.acad-zoom-btn', { type: 'button', title: localize('acad.zoom.out', "Zoom Out (-20%)") }, '−'));
		const zoomInput = append(zoomGroup, $<HTMLInputElement>('input.acad-zoom-input', { type: 'text', value: '100%', title: localize('acad.zoom.pct', "Zoom Percent — type a number (e.g. 50, 100, 200) and press Enter") }));
		this.acadZoomInput = zoomInput;
		const zoomInBtn = append(zoomGroup, $<HTMLButtonElement>('button.acad-zoom-btn', { type: 'button', title: localize('acad.zoom.in', "Zoom In (+25%)") }, '+'));
		this._register(addDisposableListener(zoomOutBtn, EventType.CLICK, () => this.zoomStep(0.8)));
		this._register(addDisposableListener(zoomInBtn, EventType.CLICK, () => this.zoomStep(1.25)));
		this._register(addDisposableListener(zoomInput, EventType.KEY_DOWN, (e: KeyboardEvent) => {
			e.stopPropagation();
			if (e.key === 'Enter') {
				const parsed = parseFloat(zoomInput.value.replace(/[^0-9.]/g, ''));
				if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 5000) {
					this.setZoomPercent(parsed);
				} else {
					this.syncZoomDisplay();
				}
				zoomInput.blur();
			} else if (e.key === 'Escape') {
				this.syncZoomDisplay();
				zoomInput.blur();
			}
		}));
		this._register(addDisposableListener(zoomInput, EventType.FOCUS, () => zoomInput.select()));
		this._register(addDisposableListener(this.cad, 'wheel', () => {
			getWindow(this.cad).setTimeout(() => this.syncZoomDisplay(), 60);
		}));

		const fitBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.zoom.fit', "Zoom Extents (Fit 100%)") }, 'Fit'));
		this._register(addDisposableListener(fitBtn, EventType.CLICK, () => this.zoomExtentsAndSync()));

		const spacePill = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.status.space', "Toggle Model / Paper Space") }, 'MODEL'));
		this.acadSpacePill = spacePill;
		this._register(addDisposableListener(spacePill, EventType.CLICK, () => this.togglePaperSpace()));

		const annoScale = append(statusRight, $<HTMLSelectElement>('select.acad-status-select', { title: localize('acad.status.scale', "Annotation Scale") }));
		for (const sc of ['1:1', '1:10', '1:20', '1:50', '1:100', '1:200', '1:500']) {
			const opt = append(annoScale, $('option', { value: sc }, sc));
			if (sc === '1:100') { opt.setAttribute('selected', 'selected'); }
		}
		annoScale.value = '1:100';
		this._register(addDisposableListener(annoScale, EventType.CHANGE, () => {
			const denom = parseInt(annoScale.value.split(':')[1] ?? '100', 10);
			if (Number.isFinite(denom) && denom > 0) {
				this.editor?.setSysVar('DIMSCALE', denom);
				const cfg = this.layoutConfigs.get(this.activeLayoutName);
				if (cfg) { cfg.scale = annoScale.value; syncPaperChrome(); }
			}
		}));

		let gripsOn = true;
		const gripsBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill.active', { type: 'button', title: localize('acad.status.grips', "Toggle Multifunctional Object Grips (GRIPS)") }, 'GRIPS'));
		this._register(addDisposableListener(gripsBtn, EventType.CLICK, () => {
			gripsOn = !gripsOn;
			gripsBtn.classList.toggle('active', gripsOn);
			this.editor?.grips.set({ enabled: gripsOn });
		}));

		let scOn = true;
		const scBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill.active', { type: 'button', title: localize('acad.status.sc', "Toggle Selection Cycling (SELECTIONCYCLING)") }, 'SC'));
		this._register(addDisposableListener(scBtn, EventType.CLICK, () => {
			scOn = !scOn;
			scBtn.classList.toggle('active', scOn);
			this.editor?.setSysVar('SELECTIONCYCLING', scOn ? 2 : 0);
		}));

		const qpBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill.active', { type: 'button', title: localize('acad.status.qp', "Toggle Floating Quick Properties on Selection (QP)") }, 'QP'));
		this._register(addDisposableListener(qpBtn, EventType.CLICK, () => {
			this.quickPropsEnabled = !this.quickPropsEnabled;
			qpBtn.classList.toggle('active', this.quickPropsEnabled);
			this.renderQuickProperties();
		}));

		let lwtOn = false;
		const lwtBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.status.lwt', "Toggle Lineweight Display (LWDISPLAY)") }, 'LWT'));
		this._register(addDisposableListener(lwtBtn, EventType.CLICK, () => {
			lwtOn = !lwtOn;
			lwtBtn.classList.toggle('active', lwtOn);
			this.editor?.setSysVar('LWDISPLAY', lwtOn ? 1 : 0);
		}));

		const osnapCfgBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.status.osnapCfg', "Configure OSNAP Modes (OSNAP)") }, 'OSNAP ⚙'));
		this._register(addDisposableListener(osnapCfgBtn, EventType.CLICK, () => void this.openOsnapSettingsDialog()));

		const unitsBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.status.units', "Drawing Units (UNITS)") }, 'mm'));
		this._register(addDisposableListener(unitsBtn, EventType.CLICK, () => void this.executeCadCommand('UNITS')));

		const cleanBtn = append(statusRight, $<HTMLButtonElement>('button.acad-status-pill', { type: 'button', title: localize('acad.status.clean', "Clean Screen (Full Screen)") }, 'Clean'));
		this._register(addDisposableListener(cleanBtn, EventType.CLICK, () => void this.commandService.executeCommand('workbench.action.toggleFullScreen')));

		this._register(addDisposableListener(addBtn, EventType.CLICK, () => {
			const nextName = `Layout${layouts.length}`;
			layouts.push(nextName);
			this.layoutConfigs.set(nextName, {
				sheet: 'ISO A1', orientation: 'Landscape', scale: '1:100', locked: false, plotStyle: 'monochrome.ctb',
				activeViewportId: 'VP1', viewports: [{ id: 'VP1', label: 'VP1 (Main)', scale: '1:100', locked: false, frozenLayers: [] }],
			});
			const btn = $<HTMLButtonElement>('button.acad-layout-tab', { type: 'button' }, nextName);
			btn.dataset.layout = nextName;
			buttons.push(btn);
			this._register(addDisposableListener(btn, EventType.CLICK, () => setActiveLayout(nextName)));
			strip.insertBefore(btn, addBtn);
			setActiveLayout(nextName);
		}));
	}

	public zoomExtentsAndSync(): void {
		this.editor?.zoomExtents();
		getWindow(this.cad).setTimeout(() => {
			const upp = this.editor?.unitsPerPixel();
			if (upp && upp > 0) {
				this.baseUnitsPerPixel = upp;
			}
			this.syncZoomDisplay();
		}, 50);
	}

	public zoomStep(factor: number): void {
		const current = this.getZoomPercent();
		this.setZoomPercent(Math.max(5, Math.min(5000, Math.round(current * factor))));
	}

	public getZoomPercent(): number {
		const upp = this.editor?.unitsPerPixel();
		if (!upp || upp <= 0) { return 100; }
		if (!this.baseUnitsPerPixel || this.baseUnitsPerPixel <= 0) {
			this.baseUnitsPerPixel = upp;
		}
		return Math.max(1, Math.round((this.baseUnitsPerPixel / upp) * 100));
	}

	public setZoomPercent(targetPct: number): void {
		const editor = this.editor;
		const canvas = this.cad.querySelector('canvas');
		if (!editor || !canvas) { return; }
		if (!this.baseUnitsPerPixel || this.baseUnitsPerPixel <= 0) {
			this.baseUnitsPerPixel = editor.unitsPerPixel() || 1;
		}
		const targetUpp = this.baseUnitsPerPixel / (Math.max(5, Math.min(5000, targetPct)) / 100);
		const rect = canvas.getBoundingClientRect();
		const cx = rect.left + rect.width / 2;
		const cy = rect.top + rect.height / 2;
		const win = getWindow(canvas);
		for (let i = 0; i < 60; i++) {
			const cur = editor.unitsPerPixel();
			if (!cur || cur <= 0) { break; }
			const ratio = cur / targetUpp;
			if (ratio > 0.94 && ratio < 1.06) { break; }
			const deltaY = cur > targetUpp ? -120 : 120;
			canvas.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: cx, clientY: cy, deltaY }));
			if (editor.unitsPerPixel() === cur) { break; }
		}
		this.syncZoomDisplay();
	}

	private syncZoomDisplay(): void {
		if (!this.acadZoomInput || getWindow(this.cad).document.activeElement === this.acadZoomInput) { return; }
		this.acadZoomInput.value = `${this.getZoomPercent()}%`;
	}

	public toggleUcsIcon(): void {
		this.acadUcsEl?.classList.toggle('hidden');
	}

	public toggleViewCube(): void {
		this.acadViewCubeEl?.classList.toggle('hidden');
	}

	public toggleNavBar(): void {
		this.acadNavBarEl?.classList.toggle('hidden');
	}

	public setVisualStyle(mode: 'wireframe' | 'monochrome' | 'contrast'): void {
		this.cad.classList.remove('acad-style-monochrome', 'acad-style-contrast');
		if (mode === 'monochrome') {
			this.cad.classList.add('acad-style-monochrome');
			if (this.acadStyleBtn) { this.acadStyleBtn.textContent = '[Monochrome Plot]'; }
		} else if (mode === 'contrast') {
			this.cad.classList.add('acad-style-contrast');
			if (this.acadStyleBtn) { this.acadStyleBtn.textContent = '[High Contrast]'; }
		} else {
			if (this.acadStyleBtn) { this.acadStyleBtn.textContent = '[2D Wireframe]'; }
		}
	}

	public activateLayout(name: string): void {
		this.activateLayoutFn?.(name);
	}

	public togglePaperSpace(): void {
		this.activateLayout(this.activeLayoutName === 'Model' ? 'Layout1' : 'Model');
	}

	public plotActiveLayout(): void {
		if (this.activeLayoutName === 'Model') {
			this.activateLayout('Layout1');
		}
		getWindow(this.cad).print();
	}

	public async addPaperViewport(): Promise<void> {
		if (this.activeLayoutName === 'Model') {
			this.activateLayout('Layout1');
		}
		const cfg = this.layoutConfigs.get(this.activeLayoutName);
		if (!cfg) { return; }
		const nextNum = cfg.viewports.length + 1;
		const label = await this.quickInputService.input({
			prompt: localize('acad.vp.newPrompt', "New floating viewport name on {0}:", this.activeLayoutName),
			value: `VP${nextNum} (Detail)`,
		});
		if (!label || !label.trim()) { return; }
		const scalePick = await this.quickInputService.pick(
			['1:25', '1:50', '1:100', '1:200', '1:500', 'Fit'].map(s => ({ label: s })),
			{ placeHolder: localize('acad.vp.scalePh', "Select scale for {0}", label.trim()) },
		);
		const scale = scalePick?.label ?? '1:50';
		const id = `VP${nextNum}`;
		cfg.viewports.push({ id, label: label.trim(), scale, locked: false, frozenLayers: [] });
		cfg.activeViewportId = id;
		const denom = parseInt(scale.split(':')[1] ?? '50', 10);
		if (Number.isFinite(denom) && denom > 0) { this.editor?.setSysVar('DIMSCALE', denom); }
		this.syncPaperChromeFn?.();
		this.notificationService.info(localize('acad.vp.added', "Added viewport '{0}' ({1}) on {2}.", label.trim(), scale, this.activeLayoutName));
	}

	public async configureViewportFrozenLayers(): Promise<void> {
		const editor = this.editor;
		if (!editor) { return; }
		if (this.activeLayoutName === 'Model') {
			this.activateLayout('Layout1');
		}
		const cfg = this.layoutConfigs.get(this.activeLayoutName);
		const vp = cfg?.viewports.find(v => v.id === cfg.activeViewportId) ?? cfg?.viewports[0];
		if (!cfg || !vp) { return; }
		const frozenSet = new Set(vp.frozenLayers);
		const items = editor.layers.list().map(l => ({
			label: l.name,
			description: l.generated ? 'Structural' : 'Drafting',
			picked: frozenSet.has(l.name),
		}));
		const picked = await this.quickInputService.pick(items, {
			canPickMany: true,
			placeHolder: localize('acad.vp.frzPh', "Select layers to FREEZE in {0} ({1})", vp.label, this.activeLayoutName),
		});
		if (!picked) { return; }
		const nextFrozen = new Set(picked.map(p => p.label));
		vp.frozenLayers = [...nextFrozen];
		for (const l of editor.layers.list()) {
			const shouldFreeze = nextFrozen.has(l.name);
			if (l.frozen !== shouldFreeze) {
				try { editor.layers.set(l.name, { frozen: shouldFreeze }); } catch { /* skip */ }
			}
		}
		this.notificationService.info(localize('acad.vp.frzDone', "Updated {0}: {1} frozen layer(s).", vp.label, vp.frozenLayers.length));
	}

	public async publishSheetSet(): Promise<void> {
		const entries = [...this.layoutConfigs.entries()];
		const picked = await this.quickInputService.pick(
			entries.map(([name, c]) => ({
				label: name,
				description: `${c.sheet} (${c.orientation}) · ${c.scale} · ${c.plotStyle} · ${c.viewports.length} VP`,
				picked: true,
			})),
			{ canPickMany: true, placeHolder: localize('acad.pub.ph', "Select Paper Space Layouts to Batch Publish") },
		);
		if (!picked || picked.length === 0) { return; }
		if (this.resource) {
			const manifest = {
				schema: 'saengine.sheetSet/1',
				publishedAt: new Date().toISOString(),
				story: this.story ?? 'Plan',
				sheets: picked.map(p => {
					const c = this.layoutConfigs.get(p.label)!;
					return { layout: p.label, sheet: c.sheet, orientation: c.orientation, scale: c.scale, plotStyle: c.plotStyle, viewports: c.viewports };
				}),
			};
			const target = joinPath(dirname(this.resource), 'published-sheet-set.json');
			await this.fileService.writeFile(target, VSBuffer.fromString(JSON.stringify(manifest, null, 2)));
		}
		this.activateLayout(picked[0].label);
		this.notificationService.info(localize('acad.pub.done', "Published Sheet Set manifest ({0} sheet(s)) and prepared {1} for PDF plotting.", picked.length, picked[0].label));
		getWindow(this.cad).print();
	}

	public togglePropertiesPalette(): void {
		if (this.acadPaletteKind === 'properties') {
			this.closeAcadPalette();
			return;
		}
		this.acadPaletteKind = 'properties';
		this.renderAcadPalette();
	}

	public toggleLayerManagerPalette(): void {
		if (this.acadPaletteKind === 'layers') {
			this.closeAcadPalette();
			return;
		}
		this.acadPaletteKind = 'layers';
		this.renderAcadPalette();
	}

	public toggleToolPalette(): void {
		if (this.acadPaletteKind === 'tools') {
			this.closeAcadPalette();
			return;
		}
		this.acadPaletteKind = 'tools';
		this.renderAcadPalette();
	}

	public toggleXrefPalette(): void {
		if (this.acadPaletteKind === 'xrefs') {
			this.closeAcadPalette();
			return;
		}
		this.acadPaletteKind = 'xrefs';
		this.renderAcadPalette();
	}

	public toggleInquiryPalette(): void {
		if (this.acadPaletteKind === 'inquiry') {
			this.closeAcadPalette();
			return;
		}
		this.acadPaletteKind = 'inquiry';
		this.renderAcadPalette();
	}

	public async openOsnapSettingsDialog(): Promise<void> {
		const editor = this.editor;
		if (!editor) { return; }
		const cur = editor.drafting.get();
		const items = OSNAP_MODES.map(m => ({
			label: `${m.name} (${m.code})`,
			bit: m.bit,
			picked: (cur.osnapModes & m.bit) !== 0,
		}));
		const picked = await this.quickInputService.pick(items, {
			canPickMany: true,
			placeHolder: localize('acad.osnap.ph', "Select Running Object Snap (OSNAP) Modes"),
		});
		if (!picked) { return; }
		let mask = 0;
		for (const item of picked) { mask |= item.bit; }
		editor.drafting.set({ osnap: mask !== 0, osnapModes: mask });
		this.notificationService.info(localize('acad.osnap.saved', "OSNAP updated ({0} modes active).", picked.length));
	}

	public restorePreviousSelection(): void {
		const editor = this.editor;
		if (!editor) { return; }
		const prev = editor.selection.previous();
		if (prev.length === 0) {
			this.notificationService.info(localize('acad.sel.noPrev', "No previous selection set available."));
			return;
		}
		editor.selection.set(prev);
	}

	public selectSimilarDrafting(): void {
		const editor = this.editor;
		if (!editor) { return; }
		const selected = editor.selection.get();
		if (selected.length === 0) {
			this.notificationService.info(localize('acad.sel.pickFirst', "Select at least one drafting object before running Select Similar."));
			return;
		}
		const props = editor.properties.get(selected);
		const targetType = props.primaryType;
		const targetLayer = typeof props.layer === 'string' && props.layer !== 'varies' ? props.layer : undefined;
		const allHits = editor.pickDraftingWindow([-1e9, -1e9], [1e9, 1e9], 'crossing');
		const matched: string[] = [];
		for (const id of allHits) {
			try {
				const p = editor.properties.get([id]);
				if (targetType && p.primaryType !== targetType) { continue; }
				if (targetLayer && p.layer !== targetLayer) { continue; }
				matched.push(id);
			} catch {
				// skip non-inspectable handles
			}
		}
		if (matched.length > 0) {
			editor.selection.set(matched);
			this.notificationService.info(localize('acad.sel.similarCount', "Selected {0} similar object(s).", matched.length));
		}
	}

	public async saveLayerStatePrompt(): Promise<void> {
		const editor = this.editor;
		if (!editor) { return; }
		const name = await this.quickInputService.input({
			prompt: localize('acad.ls.savePrompt', "Save current layer visibility/freeze/lock configuration as:"),
			placeHolder: 'Architectural-Print',
		});
		if (!name || !name.trim()) { return; }
		const snap = editor.layers.list().map(l => ({ name: l.name, on: l.on, frozen: l.frozen, locked: l.locked }));
		this.savedLayerStates.set(name.trim(), snap);
		this.notificationService.info(localize('acad.ls.saved', "Saved Layer State '{0}' ({1} layers).", name.trim(), snap.length));
		if (this.acadPaletteKind === 'layers') { this.renderAcadPalette(); }
	}

	public async restoreLayerStatePrompt(): Promise<void> {
		const editor = this.editor;
		if (!editor) { return; }
		if (this.savedLayerStates.size === 0) {
			this.notificationService.info(localize('acad.ls.none', "No saved Layer States yet. Click 'Save State' first."));
			return;
		}
		const pick = await this.quickInputService.pick(
			[...this.savedLayerStates.keys()].map(label => ({ label })),
			{ placeHolder: localize('acad.ls.restorePh', "Restore saved Layer State") },
		);
		if (!pick) { return; }
		const snap = this.savedLayerStates.get(pick.label);
		if (!snap) { return; }
		for (const s of snap) {
			try { editor.layers.set(s.name, { on: s.on, frozen: s.frozen, locked: s.locked }); } catch { /* deleted layer */ }
		}
		this.notificationService.info(localize('acad.ls.restored', "Restored Layer State '{0}'.", pick.label));
		if (this.acadPaletteKind === 'layers') { this.renderAcadPalette(); }
	}

	public async saveNamedViewPrompt(): Promise<void> {
		const name = await this.quickInputService.input({
			prompt: localize('acad.view.savePrompt', "Save current view (zoom {0}%, {1}) as:", this.getZoomPercent(), this.activeLayoutName),
			placeHolder: 'Core-Detail-View',
		});
		if (!name || !name.trim()) { return; }
		this.savedNamedViews.set(name.trim(), { zoomPct: this.getZoomPercent(), layout: this.activeLayoutName });
		this.notificationService.info(localize('acad.view.saved', "Saved Named View '{0}'.", name.trim()));
	}

	public async restoreNamedViewPrompt(): Promise<void> {
		if (this.savedNamedViews.size === 0) {
			const saveNow = await this.quickInputService.pick([
				{ label: localize('acad.view.createFirst', "+ Save Current View as Named View..."), id: 'save' },
				{ label: localize('acad.view.fitAll', "Zoom Extents (Fit All)"), id: 'fit' },
			], { placeHolder: localize('acad.view.nonePh', "No Named Views saved yet") });
			if (saveNow?.id === 'save') { await this.saveNamedViewPrompt(); }
			else if (saveNow?.id === 'fit') { this.zoomExtentsAndSync(); }
			return;
		}
		const items = [
			...Array.from(this.savedNamedViews.entries()).map(([label, v]) => ({ label, description: `${v.layout} · ${v.zoomPct}%`, id: `v:${label}` })),
			{ label: localize('acad.view.saveNew', "+ Save Current View..."), description: `${this.activeLayoutName} · ${this.getZoomPercent()}%`, id: 'save' },
		];
		const pick = await this.quickInputService.pick(items, { placeHolder: localize('acad.view.restPh', "Named Views") });
		if (!pick) { return; }
		if (pick.id === 'save') { await this.saveNamedViewPrompt(); return; }
		const v = this.savedNamedViews.get(pick.label);
		if (!v) { return; }
		this.activateLayout(v.layout);
		this.setZoomPercent(v.zoomPct);
		this.notificationService.info(localize('acad.view.restored', "Restored Named View '{0}'.", pick.label));
	}

	public async openUcsManagerDialog(): Promise<void> {
		const pick = await this.quickInputService.pick([
			{ label: localize('acad.ucs.wcs', "World Coordinate System (WCS — 0°)"), id: 'wcs' },
			{ label: localize('acad.ucs.rot30', "UCS Rotate Z: 30°"), id: '30' },
			{ label: localize('acad.ucs.rot45', "UCS Rotate Z: 45°"), id: '45' },
			{ label: localize('acad.ucs.rot90', "UCS Rotate Z: 90°"), id: '90' },
			{ label: localize('acad.ucs.custom', "UCS Custom Rotation Angle..."), id: 'custom' },
			{ label: localize('acad.ucs.polar', "Configure Polar Tracking & Grid/Snap Spacing..."), id: 'polar' },
			{ label: localize('acad.ucs.toggle', "Show / Hide UCS Icon"), id: 'toggle' },
			{ label: localize('acad.ucs.units', "Drawing Units (UNITS)"), id: 'units' },
		], { placeHolder: localize('acad.ucs.ph', "UCS Manager — Current: {0}", this.ucsAngleDeg === 0 ? 'WCS (0°)' : `UCS (${this.ucsAngleDeg}°)`) });
		if (!pick) { return; }
		const applyAngle = (deg: number) => {
			this.ucsAngleDeg = ((deg % 360) + 360) % 360;
			if (this.acadUcsEl) {
				this.acadUcsEl.style.transform = this.ucsAngleDeg === 0 ? '' : `rotate(${-this.ucsAngleDeg}deg)`;
			}
			if (this.acadWcsPill) {
				this.acadWcsPill.textContent = this.ucsAngleDeg === 0 ? 'WCS ⌄' : `UCS ${this.ucsAngleDeg}° ⌄`;
			}
		};
		if (pick.id === 'wcs') { applyAngle(0); this.zoomExtentsAndSync(); }
		else if (pick.id === '30' || pick.id === '45' || pick.id === '90') { applyAngle(Number(pick.id)); }
		else if (pick.id === 'custom') {
			const val = await this.quickInputService.input({ prompt: localize('acad.ucs.angPrompt', "UCS rotation angle in degrees (CCW):"), value: String(this.ucsAngleDeg) });
			const parsed = val ? parseFloat(val) : NaN;
			if (Number.isFinite(parsed)) { applyAngle(parsed); }
		}
		else if (pick.id === 'polar') { await this.configurePolarAndSnapDialog(); }
		else if (pick.id === 'toggle') { this.toggleUcsIcon(); }
		else if (pick.id === 'units') { void this.executeCadCommand('UNITS'); }
	}

	public async configurePolarAndSnapDialog(): Promise<void> {
		const editor = this.editor;
		if (!editor) { return; }
		const cur = editor.drafting.get();
		const pick = await this.quickInputService.pick([
			{ label: `Polar Increment Angle (current: ${cur.polarAngle}°)`, id: 'polarAngle' },
			{ label: `Grid / Snap Spacing (current: ${Array.isArray(cur.snapUnit) ? cur.snapUnit.join(' × ') : cur.snapUnit} mm)`, id: 'snapUnit' },
			{ label: `Configure OSNAP Modes`, id: 'osnap' },
			{ label: `Toggle Dynamic Input (DYN: ${cur.dyn ? 'ON' : 'OFF'})`, id: 'dyn' },
		], { placeHolder: localize('acad.prec.ph', "Precision & Drafting Settings") });
		if (!pick) { return; }
		if (pick.id === 'polarAngle') {
			const ang = await this.quickInputService.pick(
				[90, 45, 30, 22.5, 15, 10, 5].map(a => ({ label: `${a}°`, value: a })),
				{ placeHolder: localize('acad.prec.polarPh', "Select Polar Tracking Increment Angle") },
			);
			if (ang) { editor.drafting.set({ polar: true, polarAngle: ang.value }); }
		} else if (pick.id === 'snapUnit') {
			const raw = await this.quickInputService.input({
				prompt: localize('acad.prec.snapPrompt', "Grid/Snap spacing in mm (e.g. 50, 100, 250 or 100,50 for X,Y):"),
				value: Array.isArray(cur.snapUnit) ? cur.snapUnit.join(',') : String(cur.snapUnit),
			});
			if (!raw) { return; }
			const parts = raw.split(',').map(s => parseFloat(s.trim())).filter(n => Number.isFinite(n) && n > 0);
			if (parts.length === 1) { editor.drafting.set({ snapUnit: parts[0], snap: true }); }
			else if (parts.length >= 2) { editor.drafting.set({ snapUnit: [parts[0], parts[1]], snap: true }); }
		} else if (pick.id === 'osnap') {
			await this.openOsnapSettingsDialog();
		} else if (pick.id === 'dyn') {
			editor.drafting.set({ dyn: !cur.dyn });
		}
	}

	public async saveDrawingTemplate(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const defaultUri = joinPath(dirname(this.resource), 'standard.sa-template.json');
		const target = await this.fileDialogService.showSaveDialog({
			title: localize('acad.tpl.saveTitle', "Save Drawing Template (.sa-template.json)"),
			defaultUri,
			filters: [{ name: 'SAEngine Drawing Template', extensions: ['json'] }],
		});
		if (!target) { return; }
		const template = {
			schema: 'saengine.cadTemplate/1',
			createdAt: new Date().toISOString(),
			layers: editor.layers.list().filter(l => !l.generated).map(l => ({
				name: l.name, color: l.color, linetype: l.linetype, on: l.on, frozen: l.frozen, locked: l.locked,
			})),
			currentLayer: editor.layers.current(),
			sysvars: {
				DIMSCALE: editor.getSysVar('DIMSCALE') || 100,
				LTSCALE: editor.getSysVar('LTSCALE') || 1,
				LWDISPLAY: editor.getSysVar('LWDISPLAY') || 0,
				INSUNITS: editor.getSysVar('INSUNITS') || 4,
			},
			drafting: editor.drafting.get(),
			layouts: Array.from(this.layoutConfigs.entries()),
		};
		await this.fileService.writeFile(target, VSBuffer.fromString(JSON.stringify(template, null, 2)));
		this.notificationService.info(localize('acad.tpl.saved', "Drawing template saved to {0}.", basename(target)));
	}

	public async applyDrawingTemplate(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const picked = await this.fileDialogService.showOpenDialog({
			title: localize('acad.tpl.openTitle', "Apply Drawing Template (.sa-template.json)"),
			defaultUri: dirname(this.resource),
			canSelectFiles: true,
			canSelectFolders: false,
			canSelectMany: false,
			filters: [{ name: 'SAEngine Drawing Template', extensions: ['json'] }],
		});
		const uri = picked?.[0];
		if (!uri) { return; }
		try {
			const raw = (await this.fileService.readFile(uri)).value.toString();
			const tpl = JSON.parse(raw) as {
				layers?: Array<{ name: string; color?: number; linetype?: string; on?: boolean; frozen?: boolean; locked?: boolean }>;
				currentLayer?: string;
				sysvars?: Record<string, number>;
				drafting?: Record<string, unknown>;
			};
			if (Array.isArray(tpl.layers)) {
				for (const l of tpl.layers) {
					try { editor.layers.add(l.name, { color: l.color, linetype: l.linetype }); } catch { /* exists */ }
					try { editor.layers.set(l.name, { on: l.on, frozen: l.frozen, locked: l.locked }); } catch { /* skip */ }
				}
			}
			if (tpl.currentLayer) { try { editor.layers.setCurrent(tpl.currentLayer); } catch { /* skip */ } }
			if (tpl.sysvars) {
				for (const [k, v] of Object.entries(tpl.sysvars)) {
					if (typeof v === 'number') { try { editor.setSysVar(k, v); } catch { /* skip */ } }
				}
			}
			if (tpl.drafting) { editor.drafting.set(tpl.drafting as Parameters<typeof editor.drafting.set>[0]); }
			this.notificationService.info(localize('acad.tpl.applied', "Applied drawing template '{0}' ({1} layers).", basename(uri), tpl.layers?.length ?? 0));
			if (this.acadPaletteKind === 'layers' || this.acadPaletteKind === 'properties') { this.renderAcadPalette(); }
		} catch (error) {
			this.notificationService.error(localize('acad.tpl.err', "Could not apply template: {0}", String(error)));
		}
	}

	private async writeAutosaveSnapshot(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource || !this.currentDraftingStory) { return; }
		try {
			const dir = joinPath(dirname(this.resource), '.saengine-autosave');
			const target = joinPath(dir, `${this.currentDraftingStory}.recovery.dxf`);
			const dxf = editor.toDxf({ excludeGenerated: true });
			await this.fileService.writeFile(target, VSBuffer.fromString(dxf));
		} catch {
			// Best-effort background recovery snapshot
		}
	}

	public async openRecoveryManager(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const dir = joinPath(dirname(this.resource), '.saengine-autosave');
		const items: Array<{ label: string; description?: string; id: string; uri?: URI }> = [];
		try {
			const stat = await this.fileService.resolve(dir);
			for (const child of stat.children ?? []) {
				if (child.name.endsWith('.recovery.dxf')) {
					items.push({
						label: localize('acad.rec.snap', "Restore Autosave: {0}", child.name),
						description: child.mtime ? new Date(child.mtime).toLocaleString() : undefined,
						id: 'restore',
						uri: child.resource,
					});
				}
			}
		} catch {
			// No autosave directory yet
		}
		items.push(
			{ label: localize('acad.rec.saveNow', "Create Recovery Snapshot Now"), id: 'snapNow' },
			{ label: localize('acad.rec.audit', "Run Drawing Audit & Fix (AUDIT)"), id: 'audit' },
			{ label: localize('acad.rec.recover', "Run Recover Command (RECOVER)"), id: 'recover' },
			{ label: localize('acad.rec.purge', "Purge Unused Blocks & Layers (PURGE)"), id: 'purge' },
		);
		const pick = await this.quickInputService.pick(items, { placeHolder: localize('acad.rec.ph', "Drawing Recovery Manager") });
		if (!pick) { return; }
		if (pick.id === 'restore' && pick.uri) {
			const dxf = (await this.fileService.readFile(pick.uri)).value.toString();
			await editor.openDxf(basename(pick.uri), dxf);
			this.renderPlan();
			this.notificationService.info(localize('acad.rec.restored', "Restored recovery snapshot '{0}'.", basename(pick.uri)));
		} else if (pick.id === 'snapNow') {
			await this.writeAutosaveSnapshot();
			this.notificationService.info(localize('acad.rec.snapped', "Recovery snapshot saved for story '{0}'.", this.currentDraftingStory ?? 'active'));
		} else if (pick.id === 'audit') {
			void this.executeCadCommand('AUDIT');
		} else if (pick.id === 'recover') {
			void this.executeCadCommand('RECOVER');
		} else if (pick.id === 'purge') {
			void this.executeCadCommand('PURGE');
		}
	}

	private parseDxfSummary(dxfText: string): {
		entities: Array<{ type: string; handle: string; layer: string; sig: string }>;
		layers: Set<string>;
		countsByType: Map<string, number>;
	} {
		const lines = dxfText.replace(/\r\n/g, '\n').split('\n');
		const entities: Array<{ type: string; handle: string; layer: string; sig: string }> = [];
		const layers = new Set<string>();
		const countsByType = new Map<string, number>();
		let inEntities = false;
		let cur: { type: string; handle: string; layer: string; geom: string[] } | null = null;
		const flush = () => {
			if (!cur) { return; }
			const layer = cur.layer || '0';
			layers.add(layer);
			countsByType.set(cur.type, (countsByType.get(cur.type) ?? 0) + 1);
			entities.push({
				type: cur.type,
				handle: cur.handle,
				layer,
				sig: `${cur.type}|${layer}|${cur.geom.join(',')}`,
			});
			cur = null;
		};
		for (let i = 0; i + 1 < lines.length; i += 2) {
			const code = lines[i].trim();
			const val = lines[i + 1].trim();
			if (code === '0' && val === 'SECTION') { continue; }
			if (code === '2' && val === 'ENTITIES') { inEntities = true; continue; }
			if (code === '0' && val === 'ENDSEC') {
				if (inEntities) { flush(); inEntities = false; }
				continue;
			}
			if (!inEntities) { continue; }
			if (code === '0') {
				flush();
				if (val && val !== 'SEQEND') {
					cur = { type: val, handle: '', layer: '0', geom: [] };
				}
				continue;
			}
			if (!cur) { continue; }
			if (code === '5') { cur.handle = val; }
			else if (code === '8') { cur.layer = val; }
			else if (code === '10' || code === '20' || code === '11' || code === '21' || code === '40' || code === '1') {
				const num = Number(val);
				cur.geom.push(`${code}:${Number.isFinite(num) ? num.toFixed(2) : val}`);
			}
		}
		flush();
		return { entities, layers, countsByType };
	}

	public async compareDrawingDxf(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const picked = await this.fileDialogService.showOpenDialog({
			title: localize('acad.cmp.pickTitle', "Drawing Compare (DWGCOMPARE) — Select Reference DXF"),
			defaultUri: dirname(this.resource),
			canSelectFiles: true,
			canSelectFolders: false,
			canSelectMany: false,
			filters: [{ name: 'DXF Drawings', extensions: ['dxf'] }],
		});
		const refUri = picked?.[0];
		if (!refUri) { return; }
		try {
			const curDxf = editor.toDxf({ excludeGenerated: true });
			const refDxf = (await this.fileService.readFile(refUri)).value.toString();
			const cur = this.parseDxfSummary(curDxf);
			const ref = this.parseDxfSummary(refDxf);

			const refByHandle = new Map<string, { type: string; handle: string; layer: string; sig: string }>();
			const refSigCounts = new Map<string, number>();
			for (const e of ref.entities) {
				if (e.handle) { refByHandle.set(e.handle, e); }
				refSigCounts.set(e.sig, (refSigCounts.get(e.sig) ?? 0) + 1);
			}

			let added = 0;
			let modified = 0;
			let unchanged = 0;
			const matchedRefHandles = new Set<string>();
			for (const e of cur.entities) {
				if (e.handle && refByHandle.has(e.handle)) {
					matchedRefHandles.add(e.handle);
					const prev = refByHandle.get(e.handle)!;
					if (prev.sig === e.sig) { unchanged++; } else { modified++; }
				} else {
					const rem = refSigCounts.get(e.sig) ?? 0;
					if (rem > 0) {
						refSigCounts.set(e.sig, rem - 1);
						unchanged++;
					} else {
						added++;
					}
				}
			}
			const removed = Math.max(0, ref.entities.length - unchanged - modified);
			const layersAdded = Array.from(cur.layers).filter(l => !ref.layers.has(l));
			const layersRemoved = Array.from(ref.layers).filter(l => !cur.layers.has(l));
			const summaryLine = `Added: ${added} · Removed: ${removed} · Modified: ${modified} · Unchanged: ${unchanged}`;

			const pick = await this.quickInputService.pick([
				{ label: localize('acad.cmp.res', "Diff Summary: {0}", summaryLine), description: basename(refUri), id: 'summary' },
				{ label: localize('acad.cmp.layers', "Layers Added ({0}): {1}", layersAdded.length, layersAdded.join(', ') || 'None'), description: `Removed (${layersRemoved.length}): ${layersRemoved.join(', ') || 'None'}`, id: 'layers' },
				{ label: localize('acad.cmp.export', "Save Markdown Comparison Report (dwg-compare-report.md)"), id: 'export' },
			], { placeHolder: localize('acad.cmp.ph', "DWGCOMPARE vs {0}", basename(refUri)) });

			if (pick?.id === 'export') {
				const md = [
					`# Drawing Compare Report`,
					``,
					`- **Active Story**: ${this.currentDraftingStory ?? 'Active'}`,
					`- **Reference File**: ${basename(refUri)}`,
					`- **Generated**: ${new Date().toISOString()}`,
					``,
					`## Entity Diff`,
					`| Status | Count |`,
					`| :--- | :---: |`,
					`| Added (Current only) | ${added} |`,
					`| Removed (Reference only) | ${removed} |`,
					`| Modified (Same handle, changed geometry/layer) | ${modified} |`,
					`| Unchanged | ${unchanged} |`,
					``,
					`## Layer Diff`,
					`- **Added Layers**: ${layersAdded.join(', ') || 'None'}`,
					`- **Removed Layers**: ${layersRemoved.join(', ') || 'None'}`,
					``,
				].join('\n');
				const reportUri = joinPath(dirname(this.resource), 'dwg-compare-report.md');
				await this.fileService.writeFile(reportUri, VSBuffer.fromString(md));
				this.notificationService.info(localize('acad.cmp.saved', "Saved comparison report to dwg-compare-report.md ({0}).", summaryLine));
			} else if (pick) {
				this.notificationService.info(localize('acad.cmp.done', "DWGCOMPARE vs {0} — {1}", basename(refUri), summaryLine));
			}
		} catch (error) {
			this.notificationService.error(localize('acad.cmp.err', "Drawing Compare failed: {0}", String(error)));
		}
	}

	public async checkCadStandards(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const mode = await this.quickInputService.pick([
			{ label: localize('acad.std.builtin', "Check Against Built-in SAEngine ISO/AIA Standard"), id: 'builtin' },
			{ label: localize('acad.std.file', "Check Against Template File (.sa-template.json)…"), id: 'file' },
		], { placeHolder: localize('acad.std.ph', "CAD Standards Checker (CHECKSTANDARDS)") });
		if (!mode) { return; }

		let stdLayers: Array<{ name: string; color: number; linetype: string }> = [
			{ name: '0', color: 7, linetype: 'Continuous' },
			{ name: 'DRAFT', color: 7, linetype: 'Continuous' },
			{ name: 'A-WALL', color: 2, linetype: 'Continuous' },
			{ name: 'A-DOOR', color: 3, linetype: 'Continuous' },
			{ name: 'A-GLAZ', color: 4, linetype: 'Continuous' },
			{ name: 'A-ANNO-DIMS', color: 1, linetype: 'Continuous' },
			{ name: 'A-ANNO-TEXT', color: 7, linetype: 'Continuous' },
			{ name: 'S-GRID', color: 8, linetype: 'CENTER' },
			{ name: 'S-COLS', color: 6, linetype: 'Continuous' },
			{ name: 'S-BEAM', color: 5, linetype: 'Continuous' },
			{ name: 'S-SLAB', color: 3, linetype: 'DASHED' },
			{ name: 'C-SITE', color: 3, linetype: 'PHANTOM' },
		];
		if (mode.id === 'file') {
			const picked = await this.fileDialogService.showOpenDialog({
				title: localize('acad.std.pickTpl', "Select CAD Standards Template (.sa-template.json)"),
				defaultUri: dirname(this.resource),
				canSelectFiles: true,
				canSelectFolders: false,
				canSelectMany: false,
				filters: [{ name: 'SAEngine CAD Standard', extensions: ['json'] }],
			});
			const uri = picked?.[0];
			if (!uri) { return; }
			try {
				const tpl = JSON.parse((await this.fileService.readFile(uri)).value.toString()) as {
					layers?: Array<{ name: string; color?: number; linetype?: string }>;
				};
				if (Array.isArray(tpl.layers) && tpl.layers.length > 0) {
					stdLayers = tpl.layers.map(l => ({ name: l.name, color: l.color ?? 7, linetype: l.linetype ?? 'Continuous' }));
				}
			} catch (error) {
				this.notificationService.error(localize('acad.std.readErr', "Could not load standard template: {0}", String(error)));
				return;
			}
		}

		const currentLayers = editor.layers.list().filter(l => !l.generated);
		const currentNames = new Set(currentLayers.map(l => l.name.toUpperCase()));
		const stdNames = new Set(stdLayers.map(l => l.name.toUpperCase()));
		const missingLayers = stdLayers.filter(l => !currentNames.has(l.name.toUpperCase()));
		const nonStandardLayers = currentLayers.filter(l => !stdNames.has(l.name.toUpperCase()));
		const insunits = Number(editor.getSysVar('INSUNITS') ?? 0);
		const ltscale = Number(editor.getSysVar('LTSCALE') ?? 0);
		const issues: string[] = [];
		if (missingLayers.length > 0) { issues.push(`Missing ${missingLayers.length} standard layer(s): ${missingLayers.map(l => l.name).join(', ')}`); }
		if (nonStandardLayers.length > 0) { issues.push(`${nonStandardLayers.length} non-standard layer(s): ${nonStandardLayers.map(l => l.name).join(', ')}`); }
		if (insunits !== 4) { issues.push(`INSUNITS is ${insunits} (standard expects 4 = Millimeters)`); }
		if (!(ltscale > 0)) { issues.push(`LTSCALE is ${ltscale} (standard expects > 0)`); }

		if (issues.length === 0) {
			this.notificationService.info(localize('acad.std.pass', "CAD Standards Check PASSED — all layers, INSUNITS, and LTSCALE conform."));
			return;
		}
		const action = await this.quickInputService.pick([
			{ label: localize('acad.std.fix', "Auto-Fix Standard Issues ({0} missing layers + sysvars)", missingLayers.length), id: 'fix' },
			{ label: localize('acad.std.laytrans', "Open Layer Translator (LAYTRANS) for Non-Standard Layers"), id: 'laytrans' },
			...issues.map((msg, idx) => ({ label: `Issue ${idx + 1}: ${msg}`, id: `issue_${idx}` })),
		], { placeHolder: localize('acad.std.found', "CHECKSTANDARDS found {0} issue(s)", issues.length) });
		if (!action) { return; }
		if (action.id === 'fix') {
			for (const l of missingLayers) {
				try { editor.layers.add(l.name, { color: l.color, linetype: l.linetype }); } catch { /* exists */ }
			}
			if (insunits !== 4) { try { editor.setSysVar('INSUNITS', 4); } catch { /* skip */ } }
			if (!(ltscale > 0)) { try { editor.setSysVar('LTSCALE', 1); } catch { /* skip */ } }
			if (this.acadPaletteKind === 'layers' || this.acadPaletteKind === 'properties') { this.renderAcadPalette(); }
			this.notificationService.info(localize('acad.std.fixed', "CAD Standards Auto-Fix complete: added {0} standard layer(s) and normalized INSUNITS/LTSCALE.", missingLayers.length));
		} else if (action.id === 'laytrans') {
			await this.openLayerTranslator();
		}
	}

	public async openLayerTranslator(): Promise<void> {
		const editor = this.editor;
		if (!editor || !this.resource) { return; }
		const nonGenLayers = editor.layers.list().filter(l => !l.generated).map(l => l.name);
		const mode = await this.quickInputService.pick([
			{ label: localize('acad.lt.auto', "Auto-Translate Common Layer Names → AIA/ISO Standard"), description: 'WALLS→A-WALL, DOORS→A-DOOR, GRIDS→S-GRID, COLS→S-COLS, BEAMS→S-BEAM, SLABS→S-SLAB', id: 'auto' },
			{ label: localize('acad.lt.single', "Map Single Layer → Target Layer…"), id: 'single' },
		], { placeHolder: localize('acad.lt.ph', "Layer Translator (LAYTRANS) — {0} drawing layers", nonGenLayers.length) });
		if (!mode) { return; }

		const mapping = new Map<string, string>();
		if (mode.id === 'auto') {
			const presets: Record<string, string> = {
				WALL: 'A-WALL', WALLS: 'A-WALL', PARTITION: 'A-WALL',
				DOOR: 'A-DOOR', DOORS: 'A-DOOR',
				WINDOW: 'A-GLAZ', WINDOWS: 'A-GLAZ', GLAZING: 'A-GLAZ',
				GRID: 'S-GRID', GRIDS: 'S-GRID',
				COL: 'S-COLS', COLUMN: 'S-COLS', COLUMNS: 'S-COLS',
				BEAM: 'S-BEAM', BEAMS: 'S-BEAM',
				SLAB: 'S-SLAB', SLABS: 'S-SLAB',
				DIM: 'A-ANNO-DIMS', DIMS: 'A-ANNO-DIMS', DIMENSION: 'A-ANNO-DIMS',
				TEXT: 'A-ANNO-TEXT', ANNO: 'A-ANNO-TEXT', NOTES: 'A-ANNO-TEXT',
			};
			for (const name of nonGenLayers) {
				const target = presets[name.toUpperCase()];
				if (target && target !== name) { mapping.set(name, target); }
			}
			if (mapping.size === 0) {
				this.notificationService.info(localize('acad.lt.noAuto', "No non-standard common layer names found to auto-translate."));
				return;
			}
		} else {
			const srcPick = await this.quickInputService.pick(
				nonGenLayers.map(n => ({ label: n })),
				{ placeHolder: localize('acad.lt.pickSrc', "Select source layer to translate") }
			);
			if (!srcPick) { return; }
			const dst = await this.quickInputService.input({
				prompt: localize('acad.lt.dstPrompt', "Target standard layer name for '{0}'", srcPick.label),
				value: 'A-WALL',
			});
			if (!dst || !dst.trim() || dst.trim() === srcPick.label) { return; }
			mapping.set(srcPick.label, dst.trim());
		}

		// Ensure target layers exist
		for (const target of new Set(mapping.values())) {
			try { editor.layers.add(target, { color: 7, linetype: 'Continuous' }); } catch { /* exists */ }
		}

		// Rewrite group-code 8 layer assignments in ENTITIES section of live DXF
		const dxfLines = editor.toDxf({ excludeGenerated: true }).replace(/\r\n/g, '\n').split('\n');
		let inEntities = false;
		let rewritten = 0;
		for (let i = 0; i + 1 < dxfLines.length; i += 2) {
			const code = dxfLines[i].trim();
			const val = dxfLines[i + 1].trim();
			if (code === '2' && val === 'ENTITIES') { inEntities = true; continue; }
			if (code === '0' && val === 'ENDSEC' && inEntities) { inEntities = false; continue; }
			if (inEntities && code === '8') {
				const next = mapping.get(val);
				if (next) {
					dxfLines[i + 1] = next;
					rewritten++;
				}
			}
		}
		await editor.openDxf(this.currentDraftingStory ? `${this.currentDraftingStory}.dxf` : 'plan.dxf', dxfLines.join('\n'));
		this.renderPlan();
		if (this.acadPaletteKind === 'layers' || this.acadPaletteKind === 'properties') { this.renderAcadPalette(); }
		const summary = Array.from(mapping.entries()).map(([a, b]) => `${a}→${b}`).join(', ');
		this.notificationService.info(localize('acad.lt.done', "Layer Translator mapped {0} ({1} entity layer assignments updated).", summary, rewritten));
	}

	public async openGeographicLocationManager(): Promise<void> {
		if (!this.resource) { return; }
		const projectRoot = dirname(dirname(this.resource));
		const siteUri = joinPath(projectRoot, 'site.json');
		const legacySoilUri = joinPath(projectRoot, '01 Soil Report', 'soil.json');
		let siteData: {
			schema: string;
			crs: string;
			latitude: number;
			longitude: number;
			trueNorthDeg: number;
			projectNorthDeg: number;
			datumElevationM: number;
			source?: string;
		} = {
			schema: 'saengine.site/1',
			crs: 'EPSG:4326',
			latitude: 23.8103,
			longitude: 90.4125,
			trueNorthDeg: 0,
			projectNorthDeg: 0,
			datumElevationM: 0,
			source: 'default',
		};
		try {
			const raw = JSON.parse((await this.fileService.readFile(siteUri)).value.toString()) as Partial<typeof siteData>;
			siteData = { ...siteData, ...raw, source: 'site.json' };
		} catch {
			try {
				const soil = JSON.parse((await this.fileService.readFile(legacySoilUri)).value.toString()) as {
					location?: { lat?: number; lng?: number; latitude?: number; longitude?: number };
					latitude?: number;
					longitude?: number;
				};
				const lat = soil.location?.lat ?? soil.location?.latitude ?? soil.latitude;
				const lng = soil.location?.lng ?? soil.location?.longitude ?? soil.longitude;
				if (typeof lat === 'number' && typeof lng === 'number') {
					siteData.latitude = lat;
					siteData.longitude = lng;
					siteData.source = '01 Soil Report/soil.json (fallback)';
				}
			} catch {
				// Use defaults
			}
		}

		const pick = await this.quickInputService.pick([
			{ label: localize('acad.geo.latlng', "WGS84 Origin: {0}, {1}", siteData.latitude, siteData.longitude), description: `Source: ${siteData.source}`, id: 'latlng' },
			{ label: localize('acad.geo.crs', "CRS / EPSG Code: {0}", siteData.crs), id: 'crs' },
			{ label: localize('acad.geo.north', "True North: {0}° · Project North: {1}°", siteData.trueNorthDeg, siteData.projectNorthDeg), id: 'north' },
			{ label: localize('acad.geo.datum', "Site Datum Elevation: {0} m", siteData.datumElevationM), id: 'datum' },
			{ label: localize('acad.geo.save', "Save Authoritative site.json (saengine.site/1)"), id: 'save' },
		], { placeHolder: localize('acad.geo.ph', "Geographic Coordinate System Manager (site.json)") });
		if (!pick) { return; }

		if (pick.id === 'latlng') {
			const val = await this.quickInputService.input({ prompt: localize('acad.geo.latlngPrompt', "Enter WGS84 Latitude, Longitude"), value: `${siteData.latitude}, ${siteData.longitude}` });
			if (!val) { return; }
			const [latStr, lngStr] = val.split(',');
			const lat = Number(latStr?.trim());
			const lng = Number(lngStr?.trim());
			if (Number.isFinite(lat) && Number.isFinite(lng)) {
				siteData.latitude = lat;
				siteData.longitude = lng;
			}
		} else if (pick.id === 'crs') {
			const val = await this.quickInputService.input({ prompt: localize('acad.geo.crsPrompt', "Enter EPSG / CRS code (e.g. EPSG:4326, EPSG:32645)"), value: siteData.crs });
			if (val?.trim()) { siteData.crs = val.trim(); }
		} else if (pick.id === 'north') {
			const val = await this.quickInputService.input({ prompt: localize('acad.geo.northPrompt', "Enter True North, Project North in degrees (e.g. 0, 15)"), value: `${siteData.trueNorthDeg}, ${siteData.projectNorthDeg}` });
			if (!val) { return; }
			const [tnStr, pnStr] = val.split(',');
			const tn = Number(tnStr?.trim());
			const pn = Number(pnStr?.trim());
			if (Number.isFinite(tn)) { siteData.trueNorthDeg = tn; }
			if (Number.isFinite(pn)) { siteData.projectNorthDeg = pn; }
		} else if (pick.id === 'datum') {
			const val = await this.quickInputService.input({ prompt: localize('acad.geo.datumPrompt', "Enter Site Datum Elevation (m)"), value: String(siteData.datumElevationM) });
			const d = Number(val?.trim());
			if (Number.isFinite(d)) { siteData.datumElevationM = d; }
		}

		const outPayload = {
			schema: 'saengine.site/1',
			crs: siteData.crs,
			latitude: siteData.latitude,
			longitude: siteData.longitude,
			trueNorthDeg: siteData.trueNorthDeg,
			projectNorthDeg: siteData.projectNorthDeg,
			datumElevationM: siteData.datumElevationM,
			updatedAt: new Date().toISOString(),
		};
		await this.fileService.writeFile(siteUri, VSBuffer.fromString(JSON.stringify(outPayload, null, 2)));
		this.notificationService.info(localize('acad.geo.saved', "Saved site.json ({0} @ {1}, {2}, True North {3}°).", siteData.crs, siteData.latitude, siteData.longitude, siteData.trueNorthDeg));
	}

	private evalQuickCalc(expr: string): number {
		const src = expr.trim().replace(/\bpi\b/gi, String(Math.PI)).replace(/\be\b/g, String(Math.E));
		let pos = 0;
		const peek = () => { while (pos < src.length && /\s/.test(src[pos])) { pos++; } return src[pos] ?? ''; };
		const parseExpr = (): number => {
			let val = parseTerm();
			while (peek() === '+' || peek() === '-') {
				const op = src[pos++];
				const rhs = parseTerm();
				val = op === '+' ? val + rhs : val - rhs;
			}
			return val;
		};
		const parseTerm = (): number => {
			let val = parsePower();
			while (peek() === '*' || peek() === '/') {
				const op = src[pos++];
				const rhs = parsePower();
				val = op === '*' ? val * rhs : val / rhs;
			}
			return val;
		};
		const parsePower = (): number => {
			let base = parseUnary();
			if (peek() === '^') { pos++; base = Math.pow(base, parsePower()); }
			return base;
		};
		const parseUnary = (): number => {
			if (peek() === '-') { pos++; return -parseUnary(); }
			if (peek() === '+') { pos++; return parseUnary(); }
			return parseAtom();
		};
		const parseAtom = (): number => {
			const ch = peek();
			if (ch === '(') {
				pos++;
				const v = parseExpr();
				if (peek() === ')') { pos++; }
				return v;
			}
			const fnMatch = /^[a-zA-Z_]+/.exec(src.slice(pos));
			if (fnMatch) {
				const fn = fnMatch[0].toLowerCase();
				pos += fn.length;
				if (peek() === '(') {
					pos++;
					const arg = parseExpr();
					if (peek() === ')') { pos++; }
					switch (fn) {
						case 'sin': return Math.sin(arg * Math.PI / 180);
						case 'cos': return Math.cos(arg * Math.PI / 180);
						case 'tan': return Math.tan(arg * Math.PI / 180);
						case 'sqrt': return Math.sqrt(arg);
						case 'abs': return Math.abs(arg);
						case 'log': return Math.log10(arg);
						case 'ln': return Math.log(arg);
						case 'round': return Math.round(arg);
						default: return NaN;
					}
				}
				return NaN;
			}
			const numMatch = /^[0-9]*\.?[0-9]+/.exec(src.slice(pos));
			if (numMatch) {
				pos += numMatch[0].length;
				return parseFloat(numMatch[0]);
			}
			return NaN;
		};
		const out = parseExpr();
		return pos < src.length && peek() !== '' ? NaN : out;
	}

	private renderQuickProperties(): void {
		const el = this.acadQuickPropsEl;
		if (!el) { return; }
		this.acadQuickPropsDisposables.clear();
		clearNode(el);
		const editor = this.editor;
		const ids = editor?.selection.get() ?? [];
		if (!this.quickPropsEnabled || !editor || ids.length === 0) {
			el.classList.add('hidden');
			return;
		}
		let props;
		try { props = editor.properties.get(ids); } catch { el.classList.add('hidden'); return; }
		el.classList.remove('hidden');

		const hdr = append(el, $('.acad-qp-hdr'));
		const label = ids.length === 1
			? `${props.primaryType ?? 'Object'}`
			: `${ids.length} ${props.primaryType ?? 'Objects'}`;
		append(hdr, $('span.acad-qp-title', undefined, label));
		const moreBtn = append(hdr, $<HTMLButtonElement>('button.acad-qp-link', { type: 'button', title: localize('acad.qp.full', "Open Full Properties Palette") }, 'All ↗'));
		this.acadQuickPropsDisposables.add(addDisposableListener(moreBtn, EventType.CLICK, () => {
			this.acadPaletteKind = 'properties';
			this.renderAcadPalette();
		}));
		const closeBtn = append(hdr, $<HTMLButtonElement>('button.acad-pal-close', { type: 'button', title: localize('acad.qp.hide', "Hide Quick Properties") }, '×'));
		this.acadQuickPropsDisposables.add(addDisposableListener(closeBtn, EventType.CLICK, () => el.classList.add('hidden')));

		const layerRow = append(el, $('.acad-qp-row'));
		append(layerRow, $('span.acad-qp-lbl', undefined, 'Layer'));
		const layerSel = append(layerRow, $<HTMLSelectElement>('select.acad-qp-sel'));
		if (props.layer === 'varies') { append(layerSel, $('option', { value: '' }, '*VARIES*')); }
		for (const l of editor.layers.list().filter(x => !x.generated && !x.name.toUpperCase().startsWith('SAENGINE-'))) {
			const opt = append(layerSel, $('option', { value: l.name }, l.name));
			if (l.name === props.layer) { opt.setAttribute('selected', 'selected'); }
		}
		if (typeof props.layer === 'string' && props.layer !== 'varies') { layerSel.value = props.layer; }
		this.acadQuickPropsDisposables.add(addDisposableListener(layerSel, EventType.CHANGE, () => {
			if (layerSel.value) { editor.properties.set(ids, { layer: layerSel.value }); }
		}));

		const colRow = append(el, $('.acad-qp-row'));
		append(colRow, $('span.acad-qp-lbl', undefined, 'Color'));
		const colSel = append(colRow, $<HTMLSelectElement>('select.acad-qp-sel'));
		if (props.color === 'varies') { append(colSel, $('option', { value: '' }, '*VARIES*')); }
		append(colSel, $('option', { value: 'ByLayer' }, 'ByLayer'));
		append(colSel, $('option', { value: 'ByBlock' }, 'ByBlock'));
		for (let i = 0; i < 7; i++) {
			const std = STANDARD_COLORS[i];
			append(colSel, $('option', { value: String(std.value) }, `${std.value} - ${std.name}`));
		}
		colSel.value = props.color === 'varies' ? '' : typeof props.color === 'number' ? String(props.color) : typeof props.color === 'string' ? props.color : 'ByLayer';
		this.acadQuickPropsDisposables.add(addDisposableListener(colSel, EventType.CHANGE, () => {
			if (!colSel.value) { return; }
			const v = colSel.value === 'ByLayer' || colSel.value === 'ByBlock' ? colSel.value : Number(colSel.value);
			editor.properties.set(ids, { color: v });
		}));

		const ltRow = append(el, $('.acad-qp-row'));
		append(ltRow, $('span.acad-qp-lbl', undefined, 'Linetype'));
		const ltSel = append(ltRow, $<HTMLSelectElement>('select.acad-qp-sel'));
		if (props.linetype === 'varies') { append(ltSel, $('option', { value: '' }, '*VARIES*')); }
		for (const lt of ['ByLayer', 'ByBlock', ...STANDARD_LINETYPES]) {
			append(ltSel, $('option', { value: lt }, lt));
		}
		ltSel.value = typeof props.linetype === 'string' && props.linetype !== 'varies' ? props.linetype : '';
		this.acadQuickPropsDisposables.add(addDisposableListener(ltSel, EventType.CHANGE, () => {
			if (ltSel.value) { editor.properties.set(ids, { linetype: ltSel.value }); }
		}));

		const acts = append(el, $('.acad-qp-acts'));
		const simBtn = append(acts, $<HTMLButtonElement>('button.acad-qp-act', { type: 'button' }, 'Similar'));
		this.acadQuickPropsDisposables.add(addDisposableListener(simBtn, EventType.CLICK, () => this.selectSimilarDrafting()));
		const isoBtn = append(acts, $<HTMLButtonElement>('button.acad-qp-act', { type: 'button' }, 'Isolate'));
		this.acadQuickPropsDisposables.add(addDisposableListener(isoBtn, EventType.CLICK, () => void this.executeCadCommand('LAYISO')));
		const delBtn = append(acts, $<HTMLButtonElement>('button.acad-qp-act.danger', { type: 'button' }, 'Erase'));
		this.acadQuickPropsDisposables.add(addDisposableListener(delBtn, EventType.CLICK, () => editor.eraseEntities(ids)));
	}

	private closeAcadPalette(): void {
		this.acadPaletteKind = undefined;
		this.acadPaletteDisposables.clear();
		if (this.acadPaletteDrawer) {
			clearNode(this.acadPaletteDrawer);
			this.acadPaletteDrawer.classList.add('hidden');
		}
	}

	private renderAcadPalette(filterText = ''): void {
		const drawer = this.acadPaletteDrawer;
		if (!drawer || !this.acadPaletteKind) { return; }
		this.acadPaletteDisposables.clear();
		clearNode(drawer);
		drawer.classList.remove('hidden');

		const hdr = append(drawer, $('.acad-pal-hdr'));
		const titleMap: Record<NonNullable<typeof this.acadPaletteKind>, string> = {
			properties: localize('acad.pal.propsTitle', "Properties Palette"),
			layers: localize('acad.pal.layersTitle', "Layer Properties Manager"),
			tools: localize('acad.pal.toolsTitle', "Tool & Block Palette"),
			xrefs: localize('acad.pal.xrefTitle', "External References (Xref)"),
			inquiry: localize('acad.pal.inqTitle', "Inquiry & QuickCalc"),
		};
		append(hdr, $('span.acad-pal-title', undefined, titleMap[this.acadPaletteKind]));
		const closeBtn = append(hdr, $<HTMLButtonElement>('button.acad-pal-close', { type: 'button', title: localize('acad.pal.close', "Close Palette") }, '×'));
		this.acadPaletteDisposables.add(addDisposableListener(closeBtn, EventType.CLICK, () => this.closeAcadPalette()));

		const tabs = append(drawer, $('.acad-pal-tabs'));
		for (const t of [
			{ id: 'properties' as const, label: localize('acad.pal.tabProps', "Props") },
			{ id: 'layers' as const, label: localize('acad.pal.tabLayers', "Layers") },
			{ id: 'tools' as const, label: localize('acad.pal.tabTools', "Tools") },
			{ id: 'xrefs' as const, label: localize('acad.pal.tabXrefs', "Xrefs") },
			{ id: 'inquiry' as const, label: localize('acad.pal.tabInq', "Inquiry") },
		]) {
			const tb = append(tabs, $<HTMLButtonElement>('button.acad-pal-tab', { type: 'button' }, t.label));
			tb.classList.toggle('active', this.acadPaletteKind === t.id);
			this.acadPaletteDisposables.add(addDisposableListener(tb, EventType.CLICK, () => {
				this.acadPaletteKind = t.id;
				this.renderAcadPalette();
			}));
		}

		const body = append(drawer, $('.acad-pal-body'));
		const addToolBtn = (parent: HTMLElement, label: string, fn: () => void) => {
			const b = append(parent, $<HTMLButtonElement>('button.acad-pal-tool-btn', { type: 'button' }, label));
			this.acadPaletteDisposables.add(addDisposableListener(b, EventType.CLICK, fn));
		};

		if (this.acadPaletteKind === 'properties') {
			const editor = this.editor;
			if (!editor) {
				append(body, $('.acad-pal-empty', undefined, localize('acad.pal.noEditor', "CAD drawing is loading...")));
				return;
			}
			const draftIds = editor.selection.get();
			if (draftIds.length > 0) {
				const propsHost = append(body, $('.acad-pal-props-host'));
				this.draftProperties.render(propsHost, this.acadPaletteDisposables, editor, draftIds);
				append(body, $('.acad-pal-sec-title', undefined, localize('acad.props.selActs', "Selection Actions")));
				const actGrid = append(body, $('.acad-pal-tool-grid'));
				addToolBtn(actGrid, localize('acad.props.sim', "Select Similar"), () => this.selectSimilarDrafting());
				addToolBtn(actGrid, localize('acad.props.match', "Match Props"), () => void this.executeCadCommand('MATCHPROP'));
				addToolBtn(actGrid, localize('acad.props.iso', "Isolate Layer"), () => void this.executeCadCommand('LAYISO'));
				addToolBtn(actGrid, localize('acad.props.erase', "Erase Selected"), () => editor.eraseEntities(draftIds));
				return;
			}
			append(body, $('.acad-pal-sec-title', undefined, localize('acad.props.noSel', "No Selection — Drawing Defaults")));
			const curLayer = editor.layers.current();
			const gripCfg = editor.grips.get();
			const draftCfg = editor.drafting.get();
			const addKv = (k: string, v: string) => {
				const r = append(body, $('.acad-kv-row'));
				append(r, $('span.acad-kv-k', undefined, k));
				append(r, $('span.acad-kv-v', undefined, v));
			};
			addKv('Current Layer', curLayer);
			addKv('Total Layers', String(editor.layers.list().length));
			addKv('Object Grips', gripCfg.enabled ? `ON (size ${gripCfg.size})` : 'OFF');
			addKv('OSNAP / Polar', `${draftCfg.osnap ? 'ON' : 'OFF'} · ${draftCfg.polarAngle}°`);
			addKv('Dim Scale', `1:${editor.getSysVar('DIMSCALE') || 100}`);
			addKv('Active Layout', this.activeLayoutName);

			append(body, $('.acad-pal-sec-title', undefined, localize('acad.props.selTools', "Selection & Precision")));
			const selGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(selGrid, 'Quick Select', () => void this.executeCadCommand('QSELECT'));
			addToolBtn(selGrid, 'Previous Sel', () => this.restorePreviousSelection());
			addToolBtn(selGrid, 'OSNAP Modes', () => void this.openOsnapSettingsDialog());
			addToolBtn(selGrid, 'Units (UNITS)', () => void this.executeCadCommand('UNITS'));

			append(body, $('.acad-pal-sec-title', undefined, localize('acad.props.styleMgrs', "Style & Standards Managers")));
			const mgrGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(mgrGrid, 'Linetypes', () => void this.executeCadCommand('LINETYPE'));
			addToolBtn(mgrGrid, 'Text Style', () => void this.executeCadCommand('STYLE'));
			addToolBtn(mgrGrid, 'Dim Style', () => void this.executeCadCommand('DIMSTYLE'));
			addToolBtn(mgrGrid, 'Leader Style', () => void this.executeCadCommand('MLEADERSTYLE'));
			addToolBtn(mgrGrid, 'Table Style', () => void this.executeCadCommand('TABLESTYLE'));
			addToolBtn(mgrGrid, 'LT Scale', () => void this.executeCadCommand('LTSCALE'));
			return;
		}

		if (this.acadPaletteKind === 'inquiry') {
			append(body, $('.acad-pal-sec-title', undefined, localize('acad.inq.tools', "Measurement & Inquiry")));
			const inqGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(inqGrid, 'Distance (DI)', () => void this.executeCadCommand('DIST'));
			addToolBtn(inqGrid, 'Area (AA)', () => void this.executeCadCommand('AREA'));
			addToolBtn(inqGrid, 'Measure Geom', () => void this.executeCadCommand('MEASUREGEOM'));
			addToolBtn(inqGrid, 'ID Point (ID)', () => void this.executeCadCommand('ID'));
			addToolBtn(inqGrid, 'List (LI)', () => void this.executeCadCommand('LIST'));
			addToolBtn(inqGrid, 'Mass Props', () => void this.executeCadCommand('MASSPROP'));

			append(body, $('.acad-pal-sec-title', undefined, localize('acad.inq.stats', "Drawing Statistics")));
			const editor = this.editor;
			if (editor) {
				const csv = editor.dataExtraction();
				const rows = csv.split(/\r?\n/).filter(Boolean).slice(1);
				const counts = new Map<string, number>();
				for (const row of rows) {
					const t = row.split(',')[0]?.replace(/^"|"$/g, '') || 'Entity';
					counts.set(t, (counts.get(t) ?? 0) + 1);
				}
				const totalRow = append(body, $('.acad-kv-row'));
				append(totalRow, $('span.acad-kv-k', undefined, 'Drafting Entities'));
				append(totalRow, $('span.acad-kv-v', undefined, String(rows.length)));
				for (const [k, v] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
					const r = append(body, $('.acad-kv-row'));
					append(r, $('span.acad-kv-k', undefined, k));
					append(r, $('span.acad-kv-v', undefined, String(v)));
				}
			}

			append(body, $('.acad-pal-sec-title', undefined, localize('acad.inq.calc', "QuickCalc (Engineering)")));
			const calcRow = append(body, $('.acad-pal-bar'));
			const calcIn = append(calcRow, $<HTMLInputElement>('input.acad-pal-search', { type: 'text', placeholder: 'e.g. 3200/12 + sin(30)*500' }));
			const calcBtn = append(calcRow, $<HTMLButtonElement>('button.acad-pal-btn', { type: 'button' }, '='));
			const calcOut = append(body, $('.acad-calc-out', undefined, this.quickCalcHistory[0] ?? 'Supports +, -, *, /, ^, (), sin/cos/tan(deg), sqrt, pi'));
			const runCalc = () => {
				const val = this.evalQuickCalc(calcIn.value);
				const res = Number.isFinite(val) ? `${calcIn.value.trim()} = ${Math.round(val * 10000) / 10000}` : 'Invalid expression';
				this.quickCalcHistory.unshift(res);
				if (this.quickCalcHistory.length > 5) { this.quickCalcHistory.pop(); }
				calcOut.textContent = res;
			};
			this.acadPaletteDisposables.add(addDisposableListener(calcBtn, EventType.CLICK, runCalc));
			this.acadPaletteDisposables.add(addDisposableListener(calcIn, EventType.KEY_DOWN, (e: KeyboardEvent) => {
				e.stopPropagation();
				if (e.key === 'Enter') { runCalc(); }
			}));
			const convGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(convGrid, 'mm → m (÷1000)', () => { const v = this.evalQuickCalc(calcIn.value); if (Number.isFinite(v)) { calcIn.value = String(v / 1000); runCalc(); } });
			addToolBtn(convGrid, 'ft → mm (×304.8)', () => { const v = this.evalQuickCalc(calcIn.value); if (Number.isFinite(v)) { calcIn.value = String(v * 304.8); runCalc(); } });
			return;
		}

		if (this.acadPaletteKind === 'xrefs') {
			append(body, $('.acad-pal-sec-title', undefined, localize('acad.xref.attachSec', "Attach Reference")));
			const attachGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(attachGrid, localize('acad.xref.dxf', "Attach DWG/DXF"), () => void this.executeCadCommand('XREF'));
			addToolBtn(attachGrid, localize('acad.xref.pdf', "Attach PDF / Image"), () => void this.attachUnderlayFile());
			addToolBtn(attachGrid, localize('acad.xref.pc', "Attach Point Cloud"), () => void this.attachPointCloudFile());
			addToolBtn(attachGrid, localize('acad.xref.clip', "Clip Xref (XCLIP)"), () => void this.executeCadCommand('XCLIP'));

			append(body, $('.acad-pal-sec-title', undefined, localize('acad.xref.manageSec', "Underlay & Reference Controls")));
			const mgrGrid = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(mgrGrid, localize('acad.xref.vis', "Show / Hide"), () => this.toggleUnderlayVisibility());
			addToolBtn(mgrGrid, localize('acad.xref.lock', "Lock / Unlock"), () => this.toggleUnderlayLocked());
			addToolBtn(mgrGrid, localize('acad.xref.cal', "Calibrate Scale"), () => this.beginUnderlayPick('calibrate'));
			addToolBtn(mgrGrid, localize('acad.xref.align', "Align to Plan"), () => this.beginUnderlayPick('align'));
			addToolBtn(mgrGrid, localize('acad.xref.page', "Select PDF Page"), () => void this.selectUnderlayPage());
			addToolBtn(mgrGrid, localize('acad.xref.rem', "Remove Underlay"), () => this.removeUnderlayFile());
			return;
		}
		if (this.acadPaletteKind === 'layers') {
			const editor = this.editor;
			if (!editor) {
				append(body, $('.acad-pal-empty', undefined, localize('acad.pal.noEditor', "CAD drawing is loading...")));
				return;
			}
			const bar = append(body, $('.acad-pal-bar'));
			const search = append(bar, $<HTMLInputElement>('input.acad-pal-search', { type: 'text', placeholder: localize('acad.pal.filterLayers', "Filter layers..."), value: filterText }));
			this.acadPaletteDisposables.add(addDisposableListener(search, EventType.INPUT, () => this.renderAcadPalette(search.value)));
			const newBtn = append(bar, $<HTMLButtonElement>('button.acad-pal-btn', { type: 'button' }, '+ Layer'));
			this.acadPaletteDisposables.add(addDisposableListener(newBtn, EventType.CLICK, async () => {
				const name = await this.quickInputService.input({ prompt: localize('acad.pal.newLayerPrompt', "New layer name"), placeHolder: 'A-WALL-NEW' });
				if (name && name.trim()) {
					editor.layers.add(name.trim());
					editor.layers.setCurrent(name.trim());
					this.renderAcadPalette(filterText);
				}
			}));
			const lsBar = append(body, $('.acad-pal-tool-grid'));
			addToolBtn(lsBar, localize('acad.ls.saveBtn', "Save Layer State"), () => void this.saveLayerStatePrompt());
			addToolBtn(lsBar, localize('acad.ls.restBtn', "Restore State ({0})", this.savedLayerStates.size), () => void this.restoreLayerStatePrompt());

			const filterTabs = append(body, $('.acad-pal-tabs'));
			for (const f of [
				{ id: 'all' as const, label: 'All' },
				{ id: 'on' as const, label: 'On' },
				{ id: 'frozen' as const, label: 'Frz' },
				{ id: 'locked' as const, label: 'Lock' },
				{ id: 'draft' as const, label: 'Draft' },
			]) {
				const fb = append(filterTabs, $<HTMLButtonElement>('button.acad-pal-tab', { type: 'button' }, f.label));
				fb.classList.toggle('active', this.layerFilterMode === f.id);
				this.acadPaletteDisposables.add(addDisposableListener(fb, EventType.CLICK, () => {
					this.layerFilterMode = f.id;
					this.renderAcadPalette(filterText);
				}));
			}

			const isLight = isLightCanvas(this.themeService.getColorTheme());
			const q = filterText.trim().toLowerCase();
			const layers = editor.layers.list().filter(l => {
				if (q && !l.name.toLowerCase().includes(q)) { return false; }
				if (this.layerFilterMode === 'on') { return l.on && !l.frozen; }
				if (this.layerFilterMode === 'frozen') { return l.frozen; }
				if (this.layerFilterMode === 'locked') { return l.locked; }
				if (this.layerFilterMode === 'draft') { return !l.generated; }
				return true;
			});
			for (const layer of layers) {
				const row = append(body, $('.acad-layer-row'));
				row.classList.toggle('current', layer.current);
				const curBtn = append(row, $<HTMLButtonElement>('button.acad-layer-cur', { type: 'button', title: localize('acad.pal.setCurrent', "Set Current Layer") }, layer.current ? '●' : '○'));
				this.acadPaletteDisposables.add(addDisposableListener(curBtn, EventType.CLICK, () => {
					if (!layer.generated) {
						editor.layers.setCurrent(layer.name);
						this.renderAcadPalette(filterText);
					}
				}));
				const sw = append(row, $('span.acad-layer-swatch'));
				sw.style.background = aciToCss(layer.color, isLight);
				append(row, $('span.acad-layer-name', { title: layer.name }, layer.name));
				const offBtn = append(row, $<HTMLButtonElement>('button.acad-layer-flag', { type: 'button', title: !layer.on ? localize('acad.pal.turnOn', "Turn On") : localize('acad.pal.turnOff', "Turn Off") }, !layer.on ? 'Off' : 'On'));
				offBtn.classList.toggle('muted', !layer.on);
				this.acadPaletteDisposables.add(addDisposableListener(offBtn, EventType.CLICK, () => {
					editor.layers.set(layer.name, { on: !layer.on });
					this.renderAcadPalette(filterText);
				}));
				const frzBtn = append(row, $<HTMLButtonElement>('button.acad-layer-flag', { type: 'button', title: layer.frozen ? localize('acad.pal.thaw', "Thaw") : localize('acad.pal.freeze', "Freeze") }, layer.frozen ? '❄' : '☀'));
				frzBtn.classList.toggle('muted', layer.frozen);
				this.acadPaletteDisposables.add(addDisposableListener(frzBtn, EventType.CLICK, () => {
					editor.layers.set(layer.name, { frozen: !layer.frozen });
					this.renderAcadPalette(filterText);
				}));
				const lckBtn = append(row, $<HTMLButtonElement>('button.acad-layer-flag', { type: 'button', title: layer.locked ? localize('acad.pal.unlock', "Unlock") : localize('acad.pal.lock', "Lock") }, layer.locked ? '🔒' : '🔓'));
				lckBtn.classList.toggle('muted', layer.locked);
				this.acadPaletteDisposables.add(addDisposableListener(lckBtn, EventType.CLICK, () => {
					editor.layers.set(layer.name, { locked: !layer.locked });
					this.renderAcadPalette(filterText);
				}));
			}
			return;
		}

		// Tool & Block Palette
		const sections: readonly { title: string; items: readonly { label: string; cmd: string }[] }[] = [
			{ title: localize('acad.pal.secDraw', "Draw & Regions"), items: [
				{ label: 'Line (L)', cmd: 'LINE' }, { label: 'Polyline (PL)', cmd: 'PLINE' }, { label: 'Circle (C)', cmd: 'CIRCLE' },
				{ label: 'Arc (A)', cmd: 'ARC' }, { label: 'Rectangle (REC)', cmd: 'RECTANG' }, { label: 'Polygon (POL)', cmd: 'POLYGON' },
				{ label: 'Ellipse (EL)', cmd: 'ELLIPSE' }, { label: 'Spline (SPL)', cmd: 'SPLINE' }, { label: 'Hatch (H)', cmd: 'HATCH' },
				{ label: 'Boundary (BO)', cmd: 'BOUNDARY' }, { label: 'Region (REG)', cmd: 'REGION' }, { label: 'RevCloud', cmd: 'REVCLOUD' },
			] },
			{ title: localize('acad.pal.secMod', "Modify & Edit"), items: [
				{ label: 'Move (M)', cmd: 'MOVE' }, { label: 'Copy (CO)', cmd: 'COPY' }, { label: 'Rotate (RO)', cmd: 'ROTATE' },
				{ label: 'Mirror (MI)', cmd: 'MIRROR' }, { label: 'Offset (O)', cmd: 'OFFSET' }, { label: 'Trim (TR)', cmd: 'TRIM' },
				{ label: 'Extend (EX)', cmd: 'EXTEND' }, { label: 'Fillet (F)', cmd: 'FILLET' }, { label: 'Chamfer (CHA)', cmd: 'CHAMFER' },
				{ label: 'Scale (SC)', cmd: 'SCALE' }, { label: 'Array (AR)', cmd: 'ARRAY' }, { label: 'Explode (X)', cmd: 'EXPLODE' },
				{ label: 'Erase (E)', cmd: 'ERASE' }, { label: 'Pedit (PE)', cmd: 'PEDIT' }, { label: 'Break (BR)', cmd: 'BREAK' },
				{ label: 'HatchEdit', cmd: 'HATCHEDIT' }, { label: 'Divide (DIV)', cmd: 'DIVIDE' }, { label: 'Measure (ME)', cmd: 'MEASURE' },
			] },
			{ title: localize('acad.pal.secAnn', "Annotation & Dimensions"), items: [
				{ label: 'Text (DT)', cmd: 'TEXT' }, { label: 'Edit Text', cmd: 'TEXTEDIT' }, { label: 'MText (MT)', cmd: 'MTEXT' },
				{ label: 'Linear Dim', cmd: 'DIMLINEAR' }, { label: 'Aligned Dim', cmd: 'DIMALIGNED' }, { label: 'Arc Dim', cmd: 'DIMARC' },
				{ label: 'Baseline Dim', cmd: 'DIMBASELINE' }, { label: 'Continue Dim', cmd: 'DIMCONTINUE' }, { label: 'Ordinate Dim', cmd: 'DIMORDINATE' },
				{ label: 'Centerline', cmd: 'CENTERLINE' }, { label: 'Tolerance', cmd: 'TOLERANCE' }, { label: 'Leader (LE)', cmd: 'QLEADER' },
			] },
			{ title: localize('acad.pal.secBlk', "Blocks & Maintenance"), items: [
				{ label: 'Insert Block (I)', cmd: 'INSERT' }, { label: 'Create Block (B)', cmd: 'BLOCK' }, { label: 'Block Editor', cmd: 'BEDIT' },
				{ label: 'Write Block (W)', cmd: 'WBLOCK' }, { label: 'Purge (PU)', cmd: 'PURGE' }, { label: 'Audit', cmd: 'AUDIT' },
			] },
		];
		for (const sec of sections) {
			append(body, $('.acad-pal-sec-title', undefined, sec.title));
			const grid = append(body, $('.acad-pal-tool-grid'));
			for (const item of sec.items) {
				const b = append(grid, $<HTMLButtonElement>('button.acad-pal-tool-btn', { type: 'button' }, item.label));
				this.acadPaletteDisposables.add(addDisposableListener(b, EventType.CLICK, () => void this.executeCadCommand(item.cmd)));
			}
		}
	}

	override async setInput(input: FloorPlanEditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		this.release();
		await super.setInput(input, options, context, token);
		this.showMessage(undefined);

		let references: IReference<IResolvedTextEditorModel>[];
		try {
			references = await Promise.all([input.resource, siblingPartFile(input.resource, 'objects')].map(r => this.textModelService.createModelReference(r)));
		} catch (error) {
			this.showMessage(localize('floorPlan.noModel', "The building model could not be read: {0}", String(error)));
			return;
		}
		if (token.isCancellationRequested || this.input !== input) {
			references.forEach(r => r.dispose());
			return;
		}
		references.forEach(r => this.inputDisposables.add(r));
		// The storey shown is the model view's: the Tables show its rows.
		this.inputDisposables.add(input.onDidChangeStory(story => this.selectionService.setActiveStory(story, SELECTION_SOURCE)));
		[this.planModel, this.objects] = references.map(r => r.object.textEditorModel);
		for (const model of [this.planModel, this.objects]) {
			this.inputDisposables.add(model.onDidChangeContent(() => {
				if (!this.writing) {
					// Undo, redo or another editor changed the plan: the last notice is stale.
					this.notice = undefined;
				}
				this.renderScheduler.schedule();
			}));
		}
		void this.trackOptional(input);
		void this.trackSoil(input);
		void this.loadsFile.open(input.resource);

		let editor: CadEditorApi;
		try {
			const theme = this.themeService.getColorTheme();
			const showCommandLine = this.viewStorage.getBoolean(CAD_COMMAND_LINE_STORAGE_KEY, StorageScope.WORKSPACE, true);
			const projectRoot = dirname(dirname(input.resource));
			editor = this.editor = await acquireCadEditor(this.host, {
				chrome: { commandLine: showCommandLine, shortcutToolbar: false },
				background: cadBackground(theme),
				readFile: async (refPath: string) => {
					const uri = /^[a-zA-Z]:[\\/]|^\//.test(refPath) ? URI.file(refPath) : joinPath(projectRoot, refPath);
					const buf = await this.fileService.readFile(uri);
					return buf.value.toString();
				},
			});
		} catch (error) {
			this.showMessage(localize('floorPlan.loadFailed', "The CAD editor could not start: {0}", String(error)));
			return;
		}
		if (token.isCancellationRequested || this.input !== input) {
			this.release();
			return;
		}
		this.inputDisposables.add(dockCadCommandLine(this.host));
		this.chromeDisposable.value = toDisposable(editor.onDidChangeChrome(() => {
			this.viewStorage.store(CAD_COMMAND_LINE_STORAGE_KEY, editor.getChrome().commandLine, StorageScope.WORKSPACE, StorageTarget.MACHINE);
			this.updateToolbar();
		}));
		this.cadBar.setEditor(editor);

		// Resolve the initial story so the drafting drawing can be opened.
		let layout = parse(this.planModel);
		const drafting = (layout as { readonly drafting?: unknown })?.drafting;
		if (Array.isArray(drafting) && drafting.length > 0) {
			try {
				const outcome = await this.actionsService.run([{ action: 'drafting.migrate', params: {} }], { apply: true });
				if (outcome.ok) {
					// The new DXFs are already on disk: save floor-plan.json now too, or the next open
					// would migrate the same drafts again into the DXFs.
					if (this.planModel && !this.planModel.isDisposed()) {
						await this.textFileService.save(this.planModel.uri);
					}
					this.notificationService.info(localize('drafting.migrated', "Drafting moved to 05 Floor Plan/drafting (one DXF per storey)."));
					layout = parse(this.planModel);
				} else {
					this.notificationService.warn(localize('drafting.notMigrated', "The drafting in the floor plan could not be moved to DXF files: {0}", describeFailure([{ action: 'drafting.migrate', params: {} }], outcome)));
				}
			} catch (error) {
				this.notificationService.warn(localize('drafting.notMigrated', "The drafting in the floor plan could not be moved to DXF files: {0}", error instanceof Error ? error.message : String(error)));
			}
		}
		const stories = storiesOf(layout);
		this.storyIds = stories.map(s => s.id);
		const storyKey = `${STORY_KEY}|${input.resource.toString()}`;
		if (!input.story || !this.storyIds.includes(input.story)) {
			const remembered = this.viewStorage.get(storyKey, StorageScope.WORKSPACE);
			input.story = remembered && this.storyIds.includes(remembered) ? remembered : this.storyIds[Math.min(1, this.storyIds.length - 1)];
		}

		await this.loadStoryDrawing(input.story);
		notifyActiveCadEditorChanged(editor);

		input.draftingSource = {
			toDxf: () => editor.toDxf({ excludeGenerated: true }),
			story: () => this.currentDraftingStory,
			reload: async () => {
				if (this.currentDraftingStory) {
					await this.loadStoryDrawing(this.currentDraftingStory, true);
					this.renderPlan();
				}
			},
		};
		this.inputDisposables.add(toDisposable(() => input.draftingSource = undefined));
		this.inputDisposables.add(toDisposable(editor.onDidChange(() => {
			if (this.currentDraftingStory && this.input) {
				(this.input as FloorPlanEditorInput).setDraftingDirty(this.currentDraftingStory, true);
			}
			this.autosaveScheduler.schedule();
			this.renderProperties();
			this.renderQuickProperties();
			if (this.acadPaletteKind === 'properties' || this.acadPaletteKind === 'inquiry') {
				this.renderAcadPalette();
			}
		})));
		this.inputDisposables.add(toDisposable(editor.selection.onDidChangeSelection(() => {
			this.renderProperties();
			this.renderQuickProperties();
			if (this.acadPaletteKind === 'properties') {
				this.renderAcadPalette();
			}
		})));

		this.fitPending = true;
		this.userView = false;
		this.followSelection();
		this.renderPlan();
		this.selectionService.setActiveStory(input.story, SELECTION_SOURCE);
	}

	/** The materials and the building model, for the properties panel; neither is required. */
	private async trackOptional(input: FloorPlanEditorInput): Promise<void> {
		for (const id of ['materials', 'bim', 'settings'] as const) {
			try {
				const reference = await this.textModelService.createModelReference(siblingPartFile(input.resource, id));
				if (this.input !== input) {
					reference.dispose();
					return;
				}
				this.inputDisposables.add(reference);
				const model = reference.object.textEditorModel;
				this[id] = model;
				this.inputDisposables.add(model.onDidChangeContent(() => this.renderProperties()));
			} catch {
				// Not there (yet): the panel says less.
			}
		}
		this.renderProperties();
	}

	/** The soil report, for the site's plot; not there (or a placeholder): no plot. */
	private async trackSoil(input: FloorPlanEditorInput): Promise<void> {
		try {
			const reference = await this.textModelService.createModelReference(siblingPartFile(input.resource, 'soil'));
			if (this.input !== input) {
				reference.dispose();
				return;
			}
			this.inputDisposables.add(reference);
			this.soil = reference.object.textEditorModel;
			this.inputDisposables.add(this.soil.onDidChangeContent(() => this.plotScheduler.schedule()));
			this.plotScheduler.schedule();
		} catch {
			// No soil report: no plot.
		}
	}

	/** The versions of the files the plot check reads: a new check only when one changed. */
	private plotKey(): string | undefined {
		const version = (model: ITextModel | undefined) => model && !model.isDisposed() ? model.getAlternativeVersionId() : -1;
		return this.soil && this.planModel ? `${version(this.soil)}:${version(this.planModel)}:${version(this.objects)}` : undefined;
	}

	/**
	 * Asks the backend (saengine.geo.plot) for the plot, its buildable envelope and the members
	 * outside them; the plan draws them and lists the warnings. Saved files also report the
	 * warnings as the floor plan's checks (its part status).
	 */
	private async checkPlot(): Promise<void> {
		const key = this.plotKey();
		const soil = this.soil;
		const plan = this.planModel;
		if (!key || !soil || !plan || key === this.plotCheckKey || !CommandsRegistry.getCommand(SOIL_PLOT_CHECK_COMMAND)) {
			return;
		}
		this.plotCheckKey = key;
		const soilText = soil.getValue();
		let result: IPlotCheckResult | undefined;
		if (/"saengine\.soilReport\//.test(soilText)) {
			try {
				result = await this.commandService.executeCommand<IPlotCheckResult>(SOIL_PLOT_CHECK_COMMAND, {
					soilText,
					floorPlanText: plan.getValue(),
					objectsText: this.objects?.getValue(),
				} satisfies IPlotCheckRequest) ?? undefined;
			} catch {
				result = undefined;
			}
		}
		if (this.plotKey() !== key) {
			return; // changed meanwhile: the next check follows
		}
		this.plotCheck = result;
		this.renderScheduler.schedule();
		const resources = [plan.uri, soil.uri, ...(this.objects ? [this.objects.uri] : [])];
		if (result?.plot && !resources.some(r => this.textFileService.isDirty(r))) {
			const warnings = result.warnings ?? [];
			// Members, not warnings: a column outside on two sides is one member outside.
			const members = (kind: 'outside' | 'setback') => new Set(warnings.filter(w => w.kind === kind).map(w => `${w.group}:${w.id}`)).size;
			const outside = members('outside');
			const failed = new Set(warnings.map(w => `${w.group}:${w.id}`)).size;
			void this.partStatusService.reportChecks('floorPlan', {
				problems: 0,
				failed,
				failedText: outside ? localize('floorPlan.outsidePlot', "{0} outside the plot", outside) : localize('floorPlan.inSetbacks', "{0} in setbacks", members('setback')),
				items: warnings.map(w => ({ severity: 'warning' as const, message: w.message, where: w.id })),
			}, ['floorPlan', 'soil', 'objects']);
		}
	}

	/** The plot warnings for the plan of `story`: its members, and the columns and walls rising through it. */
	private plotWarnings(layout: unknown, story: string): IPlotWarning[] {
		const levels = new Map(storiesOf(layout).map(s => [s.id, s.elevation]));
		const level = levels.get(story);
		const model = isObject(layout) ? layout : {};
		const spans = (group: string, id: string) => {
			const list = Array.isArray(model[`${group}s`]) ? model[`${group}s`] as unknown[] : [];
			const member = list.find(m => isObject(m) && m.id === id);
			const base = isObject(member) ? levels.get(member.base as string) : undefined;
			const top = isObject(member) ? levels.get(member.top as string) : undefined;
			return level !== undefined && base !== undefined && top !== undefined && base < level && level <= top;
		};
		return (this.plotCheck?.warnings ?? []).filter(w => w.story === story || (w.group === 'column' || w.group === 'wall') && spans(w.group, w.id));
	}

	/** Shows the story of the item selected elsewhere (Model Explorer, BIM). */
	private followSelection(): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		const selection = this.selectionService.selection;
		const story = selection && storyOfSelection(parse(this.planModel), selection);
		if (input && story && story !== input.story) {
			void this.switchStory(story).then(() => {
				this.resetGesture();
				this.renderPlan();
			});
		}
	}

	protected override setEditorVisible(visible: boolean): void {
		super.setEditorVisible(visible);
		if (!visible) {
			this.selectionCyclePopup?.close();
		}
	}

	override clearInput(): void {
		this.release();
		super.clearInput();
	}

	override layout(dimension: Dimension): void {
		const compact = dimension.width < COMPACT_WIDTH;
		const narrow = dimension.width < NARROW_WIDTH;
		if (compact !== this.compact || narrow !== this.narrow) {
			this.compact = compact;
			this.narrow = narrow;
			this.updateToolbar();
		}
		this.frame.layout(dimension.width, dimension.height);
		this.cadBar.layout(dimension.width);
		if (!this.userView) {
			this.fitScheduler.schedule(); // the whole plan, bubbles too, at the new size
		}
	}

	override focus(): void {
		super.focus();
		this.frame.element.focus();
	}

	override updateStyles(): void {
		super.updateStyles();
		const theme = this.themeService.getColorTheme();
		this.lightCanvas = isLightCanvas(theme);
		this.editor?.setBackground(cadBackground(theme));
		if (this.editor && this.planModel) {
			this.renderPlan();
		}
	}

	override dispose(): void {
		this.release();
		super.dispose();
	}

	private release(): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (this.currentDraftingStory && this.editor && input) {
			const dxf = this.editor.toDxf({ excludeGenerated: true });
			input.setDraftingDxf(this.currentDraftingStory, dxf);
		}
		this.currentDraftingStory = undefined;
		this.renderScheduler.cancel();
		this.previewFrame.clear();
		this.chromeDisposable.clear();
		this.inputDisposables.clear();
		this.planModel = this.objects = this.materials = this.bim = this.settings = this.soil = undefined;
		this.plotScheduler.cancel();
		this.plotCheck = undefined;
		this.plotCheckKey = undefined;
		this.pendingWrite = undefined;
		this.undoStack = [];
		this.redoStack = [];
		this.plan = undefined;
		this.underlayKey = undefined;
		this.underlayProblem = undefined;
		this.resetGesture();
		this.cadBar?.setEditor(undefined);
		notifyActiveCadEditorChanged(undefined);
		if (this.editor) {
			releaseCadEditor(this.editor);
			this.editor = undefined;
		}
	}

	// ───────────────────────────── ICadEditorPane ─────────────────────────────

	public getCadEditor(): CadEditorApi | undefined {
		return this.editor;
	}

	public async executeCadCommand(command: string): Promise<void> {
		if (!this.editor) {
			return;
		}
		if (this.recordingMacro) {
			this.recordedMacroCommands.push(command);
		}
		this.resetGesture();
		this.schedulePreview();
		try {
			await this.editor.execute(command);
		} catch {
			// Interactive CAD prompts throw on cancellation.
		}
	}

	public toggleActionRecorder(): void {
		this.recordingMacro = !this.recordingMacro;
		if (this.recordingMacro) {
			this.recordedMacroCommands = [];
			this.acadRecBadge?.classList.remove('hidden');
			this.notificationService.info(localize('acad.rec.start', "Action Recorder started. Run CAD commands, then click Record again to stop."));
		} else {
			this.acadRecBadge?.classList.add('hidden');
			this.notificationService.info(localize('acad.rec.stop', "Action Recorder stopped: captured {0} command(s). Click Play to replay.", this.recordedMacroCommands.length));
		}
	}

	public async playRecordedMacro(): Promise<void> {
		if (!this.recordedMacroCommands.length) {
			this.notificationService.info(localize('acad.rec.empty', "No recorded action macro yet. Click Record, run commands, then stop recording."));
			return;
		}
		const cmds = [...this.recordedMacroCommands];
		this.notificationService.info(localize('acad.rec.playing', "Replaying {0} recorded command(s)...", cmds.length));
		for (const cmd of cmds) {
			await this.executeCadCommand(cmd);
		}
	}

	public async runCadScript(): Promise<void> {
		const raw = await this.quickInputService.input({
			prompt: localize('acad.script.prompt', "Enter AutoCAD script commands separated by semicolons (e.g. ZOOM E; AUDIT; PURGE)"),
			placeHolder: 'ZOOM E; AUDIT; PURGE',
		});
		if (!raw || !raw.trim()) {
			return;
		}
		const cmds = raw.split(/[;\r\n]+/).map(s => s.trim()).filter(Boolean);
		for (const cmd of cmds) {
			await this.executeCadCommand(cmd);
		}
		this.notificationService.info(localize('acad.script.done', "Executed {0} script command(s).", cmds.length));
	}

	public showPerformanceDiagnostics(): void {
		const layerCount = this.editor ? this.editor.layers.list().length : 0;
		const selCount = this.editor ? this.editor.selection.get().length : 0;
		const theme = isLightCanvas(this.themeService.getColorTheme()) ? 'Light' : 'Dark';
		const rect = this.host?.getBoundingClientRect();
		const size = rect ? `${Math.round(rect.width)}×${Math.round(rect.height)} px` : 'n/a';
		this.notificationService.info(localize(
			'acad.perf.report',
			"Drawing Diagnostics — Layout: {0} | Story: {1} | Layers: {2} | Selected CAD Entities: {3} | Viewport: {4} | Theme: {5}",
			this.activeLayoutName,
			this.story ?? 'Default',
			layerCount,
			selCount,
			size,
			theme
		));
	}

	public focusCadProperties(): void {
		this.focusProperties();
	}

	public toggleCadCommandLine(): void {
		this.toggleCommandLine();
	}

	public async showCadLayerPicker(): Promise<void> {
		await this.cadBar?.showLayerPicker();
	}

	// ───────────────────────────── commands ─────────────────────────────

	/** Shows or hides the CAD command line ("Type command"); hidden until asked for. */
	/**
	 * Integrator glue: runs one of the selection and bulk actions of the toolbar's menu for the
	 * command palette (saengineCad.contribution.ts); false when it is not available now.
	 */
	async runBulkAction(id: 'selectAll' | 'selectByType' | 'copyToStories' | 'mirror' | 'deleteSelection'): Promise<boolean> {
		const action = {
			selectAll: this.selectAllAction,
			selectByType: this.selectTypeAction,
			copyToStories: this.copyStoriesAction,
			mirror: this.mirrorAction,
			deleteSelection: this.deleteSelectionAction,
		}[id];
		if (!action.enabled || this.layoutState !== 'ok') {
			return false;
		}
		if (id === 'selectAll') {
			this.setTool('select');
		}
		await action.run();
		return true;
	}

	toggleCommandLine(): void {
		const editor = this.editor;
		if (!editor) {
			return;
		}
		const visible = !editor.getChrome().commandLine;
		this.viewStorage.store(CAD_COMMAND_LINE_STORAGE_KEY, visible, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		editor.setChrome({ commandLine: visible });
		if (visible) {
			getWindow(this.frame.element).setTimeout(() => editor.focusCommandLine(), 0);
		} else {
			this.frame.element.focus();
		}
	}

	/**
	 * The edit on top of the undo (or redo) stack when it can be undone (redone) now: its file is
	 * as the edit left it (a loads edit also needs the plan as it was then). Entries of a file
	 * changed elsewhere since are dropped; a plan entry is kept while an outside edit of the plan
	 * is on top of it (that edit is undone first).
	 */
	private topEdit(redo: boolean): IPlanEdit | undefined {
		const stack = redo ? this.redoStack : this.undoStack;
		const plan = this.planModel?.getAlternativeVersionId();
		while (stack.length) {
			const top = stack[stack.length - 1];
			const at = redo ? top.before : top.after;
			if (top.file === 'plan') {
				return at === plan ? top : undefined;
			}
			const loads = this.loadsFile.model;
			if (loads && loads.getAlternativeVersionId() === at) {
				return top.plan === plan ? top : undefined;
			}
			stack.pop(); // the loads file was changed elsewhere since: its own history has it
		}
		return undefined;
	}

	/**
	 * Undoes or redoes the last edit and says which: one of this editor's, of the floor plan or of
	 * its loads (by its notice), else one made in Grids & Stories or the text (they share the
	 * floor plan file's history).
	 */
	private async undoRedo(redo: boolean): Promise<void> {
		const resource = this.resource;
		const model = this.planModel;
		if (!resource || !model) {
			return;
		}
		const top = this.topEdit(redo);
		const [from, to] = redo ? [this.redoStack, this.undoStack] : [this.undoStack, this.redoStack];
		const target = top?.file === 'loads' ? this.loadsFile.model : model;
		if (!target) {
			return;
		}
		const version = target.getAlternativeVersionId();
		this.pendingWrite = undefined;
		await (redo ? this.undoRedoService.redo(target.uri) : this.undoRedoService.undo(target.uri));
		if (model.isDisposed() || target.isDisposed()) {
			return;
		}
		const changed = target.getAlternativeVersionId() !== version;
		if (changed && top) {
			from.pop();
			to.push(top);
		}
		if (changed && top?.file === 'loads') {
			await this.loadsFile.save();
		}
		this.setNotice(!changed ? (redo ? localize('floorPlan.nothingToRedo', "Nothing to redo.") : localize('floorPlan.nothingToUndo', "Nothing to undo."))
			: top ? (redo ? localize('floorPlan.redid', "Redid: {0}", top.label) : localize('floorPlan.undid', "Undid: {0}", top.label))
				: redo ? localize('floorPlan.redidOther', "Redid an edit of the grids, stories or file text (made in another editor).")
					: localize('floorPlan.undidOther', "Undid an edit of the grids, stories or file text (made in another editor)."));
		this.updateToolbar();
	}

	/** A load was added, changed or deleted in the properties panel: it goes on the undo history. */
	private loadsEdited(label: string, write: ILoadsWrite): void {
		const plan = this.planModel?.getAlternativeVersionId();
		this.undoStack.push({ file: 'loads', before: write.before, after: write.after, label: label.replace(/\.$/, ''), plan });
		this.redoStack = [];
		this.pendingWrite = undefined;
		this.notice = label;
		this.updateToolbar();
		this.updateStatus();
	}

	private onKey(e: KeyboardEvent): void {
		const ctrl = e.ctrlKey || e.metaKey;
		const hasDraftSelection = (this.editor?.selection.get().length ?? 0) > 0;
		if (this.drag && this.drag.points && (e.code === 'Space' || e.key === ' ')) {
			e.preventDefault();
			e.stopPropagation();
			const currentMode = this.drag.lassoModeOverride ?? lassoMode(this.drag.points);
			const nextMode: 'window' | 'crossing' | 'fence' =
				currentMode === 'window' ? 'crossing' :
				currentMode === 'crossing' ? 'fence' : 'window';
			this.drag.lassoModeOverride = nextMode;
			this.schedulePreview();
			return;
		}
		if (e.shiftKey && (e.code === 'Space' || e.key === ' ')) {
			e.preventDefault();
			e.stopPropagation();
			this.selectionCyclingActive = !this.selectionCyclingActive;
			this.setNotice(this.selectionCyclingActive
				? localize('floorPlan.selectionCyclingOn', "Selection cycling on.")
				: localize('floorPlan.selectionCyclingOff', "Selection cycling off."));
			return;
		}
		if (e.key === 'Escape' && (this.tool !== 'select' || this.chainStart || this.picked || this.polygon.length || this.pasting || this.drag || this.underlayPick || this.selected.length || hasDraftSelection)) {
			e.preventDefault();
			e.stopPropagation();
			this.cancel();
		} else if (e.key === 'Enter') {
			if (this.tool === 'polygonSlab' && this.polygon.length) {
				e.preventDefault();
				this.finishPolygon();
			}
		} else if (isEditableElement(e.target as HTMLElement)) {
			return; // typing in a field, the command line or a picker
		} else if (this.lengthBox && this.chainStart && !ctrl && !e.altKey && /^[\d.@-]$/.test(e.key)) {
			// Direct distance entry: the first key starts the typed length.
			e.preventDefault();
			this.lengthBox.value = e.key;
			this.lengthBox.focus();
		} else if (e.key === ':') {
			e.preventDefault();
			this.toggleCommandLine();
		} else if (e.key === 'Delete' && this.tool === 'select' && this.selected.length) {
			e.preventDefault();
			this.runCommand({ kind: 'delete' });
		} else if (ctrl && !e.altKey && !e.shiftKey && (e.key === '1' || e.code === 'Digit1')) {
			e.preventDefault();
			e.stopPropagation();
			this.focusProperties();
		} else if (ctrl && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
			// The plan's own undo, so it can say what it undid.
			e.preventDefault();
			e.stopPropagation();
			void this.undoRedo(e.key.toLowerCase() === 'y' || e.shiftKey);
		} else if (ctrl && !e.altKey && ['a', 'c', 'v'].includes(e.key.toLowerCase()) && this.layoutState === 'ok') {
			e.preventDefault();
			e.stopPropagation();
			const key = e.key.toLowerCase();
			if (key === 'a') {
				this.setTool('select');
				this.select(selectAll(this.plan?.members ?? []));
				this.updateToolbar();
				this.schedulePreview();
			} else if (key === 'c') {
				this.copySelection();
			} else {
				this.startPaste();
			}
		}
	}

	/** Enter on the CAD command line: the floor plan's commands run here, the rest in the CAD editor. */
	private onCommandLineKey(e: KeyboardEvent): void {
		const target = e.target;
		if (e.key !== 'Enter' || !isHTMLInputElement(target) || !target.classList.contains('ml-cli-text') || !this.host.contains(target)) {
			return;
		}
		const rawText = target.value.trim();
		const command = parseCommand(target.value, parse(this.planModel));
		if (!command) {
			return;
		}
		e.preventDefault();
		e.stopImmediatePropagation();
		target.value = '';
		if (rawText) {
			appendCommandHistoryLine(this.host, `> ${rawText}`);
		}
		if (command.kind === 'error') {
			this.setNotice(command.message);
		} else if (command.kind === 'help') {
			void this.showCommandHelp(target);
		} else if (command.kind === 'properties') {
			this.focusProperties();
		} else if (command.kind === 'undo') {
			// The plan's undo, not the CAD drawing's own (which has nothing of the plan's).
			void this.undoRedo(command.redo);
		} else if (this.layoutState === 'ok') {
			this.runCommand(command);
		}
	}

	/** The floor plan's commands, one row each; the one picked goes on the command line to complete. */
	private async showCommandHelp(commandLine: HTMLInputElement): Promise<void> {
		type Item = IQuickPickItem & { readonly usage: string };
		const picked = await this.quickInputService.pick<Item>(COMMAND_HELP.map(c => ({ label: c.usage, detail: c.description, usage: c.usage })), {
			title: localize('floorPlan.commandHelpTitle', "Floor Plan Commands"),
			placeHolder: localize('floorPlan.commandHelpHint', "Pick one to type it on the command line; other words go to the CAD drawing's own commands"),
			matchOnDetail: true,
		});
		if (picked && commandLine.isConnected) {
			commandLine.value = `${picked.usage.split(' ')[0]} `;
			commandLine.focus();
		}
	}

	/** Suggestions for the CAD command line: the floor plan's commands, as the user types. */
	private suggestCommands(e: FocusEvent): void {
		const target = e.target;
		if (!isHTMLInputElement(target) || !target.classList.contains('ml-cli-text') || target.getAttribute('list')) {
			return;
		}
		const list = append(this.frame.element, $('datalist'));
		list.id = `saengine-floor-plan-commands-${FloorPlanEditor.datalists++}`;
		for (const command of COMMAND_HELP) {
			const option = append(list, $<HTMLOptionElement>('option'));
			option.value = command.usage.split(' ')[0];
			option.label = `${command.usage}: ${command.description}`;
		}
		target.setAttribute('list', list.id);
		target.placeholder = localize('floorPlan.commandPlaceholderShort', "Command, or help");
	}

	// ───────────────────────────── tools ─────────────────────────────

	/** Drops a half-done gesture: a beam's first point, a picked member, a polygon's corners. */
	private resetGesture(): void {
		this.selectionCyclePopup?.close();
		this.chainStart = undefined;
		this.picked = undefined;
		this.polygon = [];
		this.drag = undefined;
		this.pasting = false;
		this.underlayPick = undefined;
	}

	private setTool(tool: Tool): void {
		this.tool = tool;
		this.resetGesture();
		if (tool !== 'select') {
			this.editor?.selection.set([]);
		}
		this.notice = undefined;
		this.updateToolbar();
		this.updateStatus();
		this.schedulePreview();
		this.renderProperties();
		this.frame.element.focus();
	}

	/** Esc: drops the gesture in progress (a beam's first point, a picked member, corners), then the tool. */
	private cancel(): void {
		const hasDraftSelection = (this.editor?.selection.get().length ?? 0) > 0;
		if (this.tool === 'select' && !this.pasting && !this.drag && !this.underlayPick && (this.selected.length || hasDraftSelection)) {
			this.select([]);
			this.editor?.selection.set([]);
			this.notice = undefined;
			this.updateStatus();
		} else if (this.chainStart || this.picked || this.polygon.length || this.pasting || this.drag || this.underlayPick) {
			this.resetGesture();
			this.notice = undefined;
			this.updateToolbar();
			this.updateStatus();
			this.schedulePreview();
			this.renderProperties();
		} else {
			this.setTool('select');
		}
	}

	/** The tool whose object types the Type picker offers. */
	private get placementTool(): PlacementTool | undefined {
		switch (this.tool) {
			case 'select': case 'delete': case 'move': case 'rotate':
				return undefined;
			case 'polygonSlab': return 'slab';
			case 'fill': return FILL_TOOL[FILL_CHOICES[this.fillChoice].kind];
			default: return this.tool;
		}
	}

	/**
	 * Makes a concrete object type of a typed size for `kind` in `objects.json` (one undoable edit
	 * there) and chooses it for its tool; its id, or undefined when cancelled.
	 */
	private async createType(kind: NewTypeKind): Promise<string | undefined> {
		const prompt = NEW_TYPE_PROMPTS[kind];
		const text = await this.quickInputService.input({
			title: localize('floorPlan.newTypeTitle', "New {0} Type", TOOLS.find(t => t.tool === kind)?.label ?? kind),
			prompt: localize('floorPlan.newTypePrompt', "{0}. It is made of the project's concrete, without reinforcement; give it bars in 04 Objects.", prompt.prompt),
			value: prompt.value,
			validateInput: async value => validateSize(kind, value),
		});
		const model = this.objects;
		if (text === undefined || !model || model.isDisposed()) {
			this.updateToolbar();
			return undefined;
		}
		const result = addObjectType(parse(model), parse(this.materials), kind, text);
		if (!result.ok) {
			this.setNotice(result.error);
			this.updateToolbar();
			return undefined;
		}
		if (!result.existed) {
			model.pushStackElement();
			model.pushEditOperations([], [{ range: model.getFullModelRange(), text: JSON.stringify(result.objects, undefined, '\t') + '\n' }], () => null);
			model.pushStackElement();
		}
		this.types.set(kind, result.id);
		this.updateToolbar();
		this.setNotice(result.existed
			? localize('floorPlan.typeExists', "{0} was there already; it is chosen now.", result.id)
			: localize('floorPlan.typeMade', "Made object type {0} (in 04 Objects, unsaved until you save it); it is chosen now.", result.id));
		return result.id;
	}

	/** Object types of these kinds, as [id, name]. */
	private typesOfKinds(kinds: readonly string[]): [string, string][] {
		const objects = parse(this.objects);
		const list = isObject(objects) && Array.isArray(objects.objects) ? objects.objects.filter(isObject) : [];
		return list
			.filter(o => typeof o.id === 'string' && kinds.includes(o.kind as string))
			.map(o => [o.id as string, typeof o.name === 'string' && o.name ? `${o.name} (${o.id})` : o.id as string]);
	}

	private get layoutState(): 'none' | 'placeholder' | 'invalid' | 'ok' {
		const layout = parse(this.planModel);
		if (!this.planModel) {
			return 'none';
		}
		if (isObject(layout) && layout.part === 'floorPlan') {
			return 'placeholder';
		}
		return isObject(layout) && layout.schema === FLOOR_PLAN_SCHEMA_ID ? 'ok' : 'invalid';
	}

	/** Brings the toolbar's buttons, the overflow menu and the inline controls up to date. */
	private updateToolbar(): void {
		const frame = this.frame;
		const state = this.layoutState;
		const editable = state === 'ok';
		for (const [tool, action] of this.toolActions) {
			action.checked = tool === this.tool;
			action.enabled = editable || tool === 'select';
		}
		const resource = this.resource;
		const nextUndo = this.topEdit(false);
		const nextRedo = this.topEdit(true);
		this.undoAction.enabled = !!resource && (this.undoRedoService.canUndo(resource) || nextUndo?.file === 'loads');
		this.redoAction.enabled = !!resource && (this.undoRedoService.canRedo(resource) || nextRedo?.file === 'loads');
		this.undoAction.tooltip = nextUndo ? localize('floorPlan.undoWhat', "Undo: {0} (Ctrl+Z)", nextUndo.label) : localize('floorPlan.undoTip', "Undo (Ctrl+Z)");
		this.redoAction.tooltip = nextRedo ? localize('floorPlan.redoWhat', "Redo: {0} (Ctrl+Y)", nextRedo.label) : localize('floorPlan.redoTip', "Redo (Ctrl+Y)");

		const input = this.input as FloorPlanEditorInput | undefined;
		const underlay = this.underlayOf(parse(this.planModel), input?.story);
		const visible = !!underlay && this.underlayVisible(underlay);
		this.underlayAction.enabled = editable && !!underlay;
		this.underlayAction.checked = !!underlay && visible;
		this.underlayAction.label = !underlay ? localize('floorPlan.noUnderlay', "Show Underlay (none attached: see More Actions)")
			: visible ? localize('floorPlan.hideUnderlayFile', "Hide Underlay ({0})", String(underlay.file)) : localize('floorPlan.showUnderlayFile', "Show Underlay ({0})", String(underlay.file));
		this.underlayAction.class = ThemeIcon.asClassName(underlay && !visible ? Codicon.eyeClosed : Codicon.eye);
		this.attachUnderlayAction.enabled = editable && !!input?.story;
		this.attachUnderlayAction.label = underlay ? localize('floorPlan.replaceUnderlay', "Replace Underlay...") : localize('floorPlan.attachUnderlay', "Attach Underlay...");
		this.removeUnderlayAction.enabled = editable && !!underlay;
		const placeable = editable && !!underlay && visible && underlay.locked !== true;
		for (const action of [this.calibrateUnderlayAction, this.moveUnderlayAction, this.rotateUnderlayAction, this.alignUnderlayAction]) {
			action.enabled = placeable;
		}
		this.lockUnderlayAction.enabled = editable && !!underlay;
		this.lockUnderlayAction.checked = underlay?.locked === true;
		this.lockUnderlayAction.label = underlay?.locked === true ? localize('floorPlan.unlockUnderlay', "Unlock Underlay") : localize('floorPlan.lockUnderlay', "Lock Underlay");
		this.underlayPageAction.enabled = editable && !!underlay && isPdf(underlay.file) && this.underlayPages > 1;
		this.exportWorkbookAction.enabled = editable;
		this.importWorkbookAction.enabled = editable;
		this.typicalAction.enabled = editable && storiesOf(parse(this.planModel)).length > 2;
		this.exportAction.enabled = editable && !!this.editor;
		this.gridLinesAction.checked = this.showGridLines;
		const commandLine = !!this.editor?.getChrome().commandLine;
		this.commandLineAction.enabled = !!this.editor;
		this.commandLineAction.checked = commandLine;
		this.commandLineAction.label = commandLine ? localize('floorPlan.hideCommandLine', "Hide Command Line (:)") : localize('floorPlan.showCommandLine', "Show Command Line (:)");

		const tools = (names: readonly Tool[]) => names.map(name => this.toolActions.get(name)!);
		const primary: IAction[] = [
			...tools(['select']),
			new Separator(),
			...tools(['column', 'beam', 'wall', 'slab', 'polygonSlab', 'fill']), this.foundationsAction,
			new Separator(),
			this.typicalAction,
			new Separator(),
			...(this.narrow ? [] : [...tools(['move', 'rotate', 'delete']), new Separator()]),
			...(this.compact ? [] : [this.undoAction, this.redoAction, new Separator()]),
			this.zoomAction, ...(this.compact ? [] : [this.gridLinesAction, this.underlayAction, this.commandLineAction]), frame.togglePropertiesAction,
		];
		const secondary: IAction[] = [
			...(state === 'placeholder' ? [this.createAction, new Separator()] : []),
			this.selectAllAction,
			this.selectTypeAction,
			this.copyStoriesAction,
			this.mirrorAction,
			this.convertBeamAction,
			this.convertWallAction,
			this.convertSlabAction,
			this.deleteSelectionAction,
			this.objectsAction,
			new Separator(),
			this.attachUnderlayAction,
			this.calibrateUnderlayAction,
			this.moveUnderlayAction,
			this.rotateUnderlayAction,
			this.alignUnderlayAction,
			this.underlayPageAction,
			this.lockUnderlayAction,
			this.removeUnderlayAction,
			new Separator(),
			this.exportAction,
			this.exportWorkbookAction,
			this.importWorkbookAction,
			...(this.compact ? [new Separator(), this.undoAction, this.redoAction, new Separator(), this.gridLinesAction, this.underlayAction, this.commandLineAction] : []),
			...(this.narrow ? [new Separator(), ...tools(['move', 'rotate', 'delete'])] : []),
		];
		const key = `${state}|${this.compact}|${this.narrow}`;
		if (key !== this.actionsKey) {
			this.actionsKey = key;
			frame.setActions(primary, secondary);
		}

		this.fillControl.visible = this.tool === 'fill';
		const hasSelection = editable && this.selected.length > 0;
		this.copyStoriesAction.enabled = hasSelection;
		this.mirrorAction.enabled = hasSelection;
		this.convertBeamAction.enabled = this.convertWallAction.enabled = this.convertSlabAction.enabled = editable && !!this.editor;
		this.deleteSelectionAction.enabled = hasSelection;
		this.selectAllAction.enabled = this.selectTypeAction.enabled = !!this.plan?.members.length;

		// The object type the placement tool places.
		const tool = this.placementTool;
		this.typeControl.visible = !!tool;
		if (tool) {
			const types = this.typesOfKinds(TOOL_KINDS[tool]);
			this.typeIds = types.map(([id]) => id);
			let chosen = this.types.get(tool);
			if (!chosen || !this.typeIds.includes(chosen)) {
				chosen = this.typeIds[0];
				if (chosen) {
					this.types.set(tool, chosen);
				}
			}
			const items = [
				...types.map(([id, name]) => ({ id, label: name })),
				...(tool !== 'footing' ? [{ id: '__new__', label: localize('floorPlan.newType', "New type...") }] : []),
			];
			this.typeControl.setItems(
				items.length ? items : [{ id: '', label: localize('floorPlan.noTypes', "(none defined)") }],
				chosen ?? this.typeIds[0] ?? '',
			);
		}
		this.updateTypedControls();
	}

	/** Exact entry for the picked member in the toolbar: a displacement for Move, an angle for Rotate. */
	private updateTypedControls(): void {
		const picked = this.picked;
		const tool = this.tool;
		const length = (tool === 'beam' || tool === 'wall') && !!this.chainStart;
		const key = length ? `length|${tool}` : picked && (tool === 'move' || tool === 'rotate') ? `${tool}|${picked.group}|${picked.id}` : '';
		if (key === this.typedKey) {
			return;
		}
		this.typedKey = key;
		this.typedControls.clear();
		this.lengthBox = undefined;
		clearNode(this.typedGroup);
		if (length) {
			this.typedControl.visible = true;
			this.renderLengthEntry();
			return;
		}
		if (!picked || (tool !== 'move' && tool !== 'rotate')) {
			this.typedControl.visible = false;
			return;
		}
		const box = this.typedControls.add(new InputBox(append(this.typedGroup, $('.floor-plan-typed')), this.contextViewService, {
			inputBoxStyles: defaultInputBoxStyles,
			placeholder: tool === 'move' ? inUnits(localize('floorPlan.displacementHint', "Δx, Δy in mm, e.g. 150, 0"), localize('floorPlan.displacementHintUs', "Δx, Δy in feet and inches, e.g. 5'-0\", 0")) : localize('floorPlan.angleHint', "Angle in degrees"),
			ariaLabel: tool === 'move' ? localize('floorPlan.displacementAria', "Displacement of {0} in millimetres", picked.id) : localize('floorPlan.angleAria', "Angle of {0} in degrees", picked.id),
		}));
		if (tool === 'rotate') {
			box.value = String(this.rotationOf(picked));
		}
		const apply = () => {
			if (tool === 'move') {
				const delta = parseDisplacement(box.value);
				if (delta) {
					this.moveBy(delta);
				} else {
					this.setNotice(inUnits(localize('floorPlan.badDisplacement', "Type the displacement as two numbers in mm, e.g. 150, -200."), localize('floorPlan.badDisplacementUs', "Type the displacement as two lengths in feet and inches, e.g. 5'-0\", -2'-6\".")));
				}
			} else {
				this.rotateTo(Number(box.value));
			}
			this.frame.element.focus();
		};
		this.typedControls.add(addDisposableListener(box.inputElement, EventType.KEY_DOWN, e => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				apply();
			}
		}));
		this.typedControls.add(this.frame.createIconButton(this.typedGroup, Codicon.check, tool === 'move' ? localize('floorPlan.applyMove', "Move") : localize('floorPlan.applyRotate', "Rotate"), apply));
		if (tool === 'rotate') {
			const quarter: IEditorFrameIconButton = this.typedControls.add(this.frame.createIconButton(this.typedGroup, Codicon.refresh, localize('floorPlan.rotate90', "Turn 90°"), () => this.rotateTo(this.rotationOf(picked) + 90)));
			quarter.element.classList.add('floor-plan-quarter');
		}
		this.typedControl.visible = true;
	}

	/**
	 * The typed end of a beam or wall (AutoCAD's direct distance entry): a length in mm toward the
	 * cursor, or Δx, Δy from the start. Typing a digit on the plan starts it.
	 */
	private renderLengthEntry(): void {
		const box = this.lengthBox = this.typedControls.add(new InputBox(append(this.typedGroup, $('.floor-plan-typed')), this.contextViewService, {
			inputBoxStyles: defaultInputBoxStyles,
			placeholder: inUnits(localize('floorPlan.lengthHint', "Length in mm, or Δx, Δy"), localize('floorPlan.lengthHintUs', "Length in feet and inches, or Δx, Δy")),
			ariaLabel: localize('floorPlan.lengthAria', "Length of the {0} from its start in millimetres, or the offset of its end", this.tool),
		}));
		const apply = () => {
			const start = this.chainStart;
			const end = start && typedEnd(start.point, box.value, this.hoverSnap?.point ?? this.hover);
			if (!start || !end) {
				this.setNotice(inUnits(localize('floorPlan.badLength', "Type a length in mm (along the cursor's direction, held to an axis within 5°) or Δx, Δy, e.g. 1500 or 1500, 0."), localize('floorPlan.badLengthUs', "Type a length in feet and inches (along the cursor's direction, held to an axis within 5°) or Δx, Δy, e.g. 15'-0\" or 15', 0.")));
				return;
			}
			box.value = '';
			// On a member within 1 mm (a typed span onto a beam): stored exactly, so the two join.
			const onMember = snapLinear(parse(this.planModel), this.story ?? '', end, 1, start.point);
			this.placeEnd(onMember.exact ? onMember : { kind: 'free', point: end, exact: false });
			this.lengthBox?.focus();
		};
		this.typedControls.add(addDisposableListener(box.inputElement, EventType.KEY_DOWN, e => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				apply();
			}
		}));
		this.typedControls.add(this.frame.createIconButton(this.typedGroup, Codicon.check, localize('floorPlan.applyLength', "Place the End"), apply));
	}

	// ───────────────────────────── mouse ─────────────────────────────

	/** Whether a left drag on the canvas draws a window (Select and Fill) rather than going to the CAD editor. */
	private get windowTool(): boolean {
		return (this.tool === 'select' || this.tool === 'fill') && !this.pasting;
	}

	private isLassoEnabled(): boolean {
		return (this.editor?.getSysVar('LASSO') ?? 1) !== 0;
	}

	private registerMouse(): void {
		let down: { x: number; y: number } | undefined;
		const onCanvas = (e: MouseEvent) => isHTMLElement(e.target) && e.target.tagName === 'CANVAS';
		this._register(addDisposableListener(this.host, EventType.WHEEL, () => this.userView = true, { passive: true }));
		this._register(addDisposableListener(this.host, EventType.POINTER_DOWN, e => {
			if (this.editor?.isCommandActive()) {
				return;
			}
			if (e.button === 1) {
				this.userView = true; // a middle-button pan
			}
			down = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
			if (down && this.editor && this.windowTool && onCanvas(e)) {
				// The window is ours: the CAD editor's own box selection has nothing to select here.
				e.stopPropagation();
				const startPt = this.editor.toWorld(e.clientX, e.clientY);
				this.drag = { start: startPt, client: down, points: [startPt] };
			}
		}, true));
		this._register(addDisposableListener(this.host, EventType.MOUSE_DOWN, e => {
			if (this.editor?.isCommandActive()) {
				return;
			}
			if (e.button === 0 && this.windowTool && onCanvas(e)) {
				e.stopPropagation();
			}
		}, true));
		this._register(addDisposableListener(this.host, EventType.POINTER_UP, e => {
			if (this.editor?.isCommandActive()) {
				down = undefined;
				this.drag = undefined;
				return;
			}
			const start = down;
			const drag = this.drag;
			down = undefined;
			this.drag = undefined;
			if (e.button !== 0 || !start || !this.editor) {
				return;
			}
			const point = this.editor.toWorld(e.clientX, e.clientY);
			// A lasso loop ends near where it started: it is a lasso, not a click.
			if (drag?.points && this.isLassoEnabled() && isFreehandLasso(drag.points)) {
				this.finishLasso(drag.points, drag.lassoModeOverride ?? lassoMode(drag.points), e);
			} else if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < CLICK_PIXELS) {
				this.click(point, e);
			} else if (drag) {
				this.finishWindow(drag.start, point, e);
			}
		}, true));
		this._register(addDisposableListener(this.host, EventType.POINTER_MOVE, e => {
			if (this.editor) {
				const pt = this.editor.toWorld(e.clientX, e.clientY);
				this.cadBar?.setCursor(pt);
			}
			if (this.editor?.isCommandActive()) {
				return;
			}
			if (this.editor) {
				this.hover = this.editor.toWorld(e.clientX, e.clientY);
				if (this.drag && (e.buttons & 1) && Math.hypot(e.clientX - this.drag.client.x, e.clientY - this.drag.client.y) >= CLICK_PIXELS) {
					this.drag.current = this.hover;
					if (this.isLassoEnabled() && this.drag.points) {
						const last = this.drag.points[this.drag.points.length - 1];
						if (Math.hypot(this.hover[0] - last[0], this.hover[1] - last[1]) > 0.001) {
							this.drag.points.push(this.hover);
						}
					}
				}
				this.schedulePreview();
			}
		}));
		this._register(addDisposableListener(this.host, EventType.POINTER_LEAVE, () => {
			this.cadBar?.setCursor(undefined);
			this.hover = undefined;
			this.schedulePreview();
		}));
		this._register(addDisposableListener(this.host, EventType.CONTEXT_MENU, e => {
			if (this.editor?.isCommandActive()) {
				return;
			}
			if (this.tool === 'polygonSlab' && this.polygon.length >= 3) {
				e.preventDefault();
				this.finishPolygon();
			} else if (this.chainStart || this.picked || this.polygon.length || this.pasting || this.underlayPick) {
				e.preventDefault();
				this.cancel();
			} else if (this.editor && this.layoutState === 'ok') {
				const shape = this.pick(this.editor.toWorld(e.clientX, e.clientY));
				if (shape) {
					e.preventDefault();
					e.stopPropagation();
					this.showMemberMenu(shape, e);
				}
			}
		}, true));
	}

	/** The right-click menu of a member: the properties panel's actions for it (and the selection it is in). */
	private showMemberMenu(shape: IMemberShape, e: MouseEvent): void {
		this.selectionCyclePopup?.close();
		const ref = { group: shape.group, id: shape.id };
		if (!this.selected.some(r => sameMember(r, ref))) {
			this.setTool('select');
			this.select([ref]);
		}
		const many = this.selected.length > 1;
		const layout = parse(this.planModel);
		const member = isObject(layout) && Array.isArray(layout[shape.group]) ? (layout[shape.group] as unknown[]).filter(isObject).find(m => m.id === shape.id) : undefined;
		const type = typeof member?.type === 'string' ? member.type : undefined;
		const root = this.resource && dirname(dirname(this.resource));
		const action = (id: string, label: string, run: () => unknown, enabled = true) => new Action(`saengine.floorPlan.menu.${id}`, label, undefined, enabled, async () => { run(); });
		const showPanel = () => {
			this.frame.setPropertiesVisible(true);
			this.renderProperties();
		};
		const actions: IAction[] = shape.group === 'footings' ? [
			action('substructure', localize('floorPlan.editInSubstructure', "Edit in 9 Substructure"), () => this.openPart('substructure')),
		] : [
			action('properties', localize('menu.properties', "Properties"), showPanel),
			new Separator(),
			// A multi-selection moves by a typed displacement in Properties (as Delete, named by its count).
			many ? action('move', localize('menu.moveMany', "Move {0} Members...", this.selected.length), () => {
				showPanel();
				this.setNotice(localize('floorPlan.moveMany', "Type the displacement of the {0} members in Move by (mm) in Properties, then press Enter.", this.selected.length));
			}) : action('move', localize('menu.move', "Move {0}", shape.id), () => {
				this.setTool('move');
				this.picked = shape;
				this.setNotice(localize('floorPlan.moveTarget2', "Click where {0} goes, or type the displacement.", shape.id));
				this.updateToolbar();
				this.schedulePreview();
			}),
			...(shape.group === 'columns' && !many ? [action('rotate', localize('menu.rotate', "Rotate {0}...", shape.id), () => {
				this.setTool('rotate');
				this.picked = shape;
				this.updateToolbar();
				this.renderProperties();
			})] : []),
			action('copyStories', localize('menu.copyToStories', "Copy to Stories..."), () => void this.pickCopyToStories()),
			action('mirror', localize('menu.mirror', "Mirror..."), () => void this.pickMirror()),
			new Separator(),
			...(this.selected.some(r => r.group === 'beams') ? [action('lineLoad', localize('menu.lineLoad', "Line Load..."), () => {
				this.loadsPanel.openLineLoad(this.selected);
				showPanel();
			})] : []),
			...(!many && (shape.group === 'beams' || shape.group === 'columns') ? [action('pointLoad', localize('menu.pointLoad', "Point Load..."), () => {
				this.loadsPanel.openPointLoad(this.selected);
				showPanel();
			})] : []),
			new Separator(),
			...(type ? [
				action('selectType', localize('menu.selectType', "Select All {0} on Story", type), () => this.runCommand({ kind: 'select', what: 'type', type })),
				action('editType', localize('menu.editType', "Edit Object Type {0}", type), () => void (root && openOwner({ kind: 'objectType', id: type }, 'objects', root, this.editorService))),
			] : []),
			new Separator(),
			action('delete', many ? localize('menu.deleteMany', "Delete {0} Members", this.selected.length) : localize('menu.delete', "Delete {0}", shape.id), () => this.runCommand({ kind: 'delete' })),
		];
		this.contextMenuService.showContextMenu({
			getAnchor: () => ({ x: e.clientX, y: e.clientY }),
			getActions: () => actions,
		});
	}

	private snap(point: CadPoint): IGridNode | undefined {
		return this.editor ? snapToGrid(parse(this.planModel), point, SNAP_PIXELS * this.editor.unitsPerPixel()) : undefined;
	}

	/** A free point: on an intersection or grid line when near one, else to the mm. */
	private snapFree(point: CadPoint): CadPoint {
		if (!this.editor) {
			return point;
		}
		const tolerance = SNAP_PIXELS * this.editor.unitsPerPixel();
		const snapped = snapPoint(parse(this.planModel), point, tolerance);
		if (this.underlaySegments.length && snapped[0] === Math.round(point[0]) && snapped[1] === Math.round(point[1])) {
			// Nothing of the grid near: an end, a midpoint or a corner of the architect's drawing.
			const onDrawing = snapLinear(undefined, '', point, tolerance, undefined, segmentsNear(this.underlaySegments, point, tolerance));
			if (onDrawing.kind !== 'free' && onDrawing.kind !== 'gridLine') {
				return [Math.round(onDrawing.point[0]), Math.round(onDrawing.point[1])];
			}
		}
		return snapped;
	}

	private pick(point: CadPoint): IMemberShape | undefined {
		return this.plan && this.editor ? pickMember(this.plan.members, point, PICK_PIXELS * this.editor.unitsPerPixel()) : undefined;
	}

	/**
	 * The member under `point` that the edit tools (move, rotate, delete) may change: footings are
	 * shown on the plan but owned by 9 Substructure, so picking one says so (`notify`) and gives none.
	 */
	private pickEditable(point: CadPoint, notify = true): IMemberShape | undefined {
		const shape = this.pick(point);
		if (shape?.group !== 'footings') {
			return shape;
		}
		if (notify) {
			this.setNotice(footingsOwnedMessage());
		}
		return undefined;
	}

	/** The selection the bulk edits change: footings are left out (9 Substructure owns them). */
	private get editableSelection(): IMemberRef[] {
		return this.selected.filter(r => r.group !== 'footings');
	}

	/** The rotation a column or footing has now, in degrees. */
	private rotationOf(shape: { readonly group: string; readonly id: string }): number {
		const layout = parse(this.planModel);
		const list = isObject(layout) && Array.isArray(layout[shape.group]) ? (layout[shape.group] as unknown[]).filter(isObject) : [];
		return Number(list.find(m => m.id === shape.id)?.rotation) || 0;
	}

	/** Moves the picked member so its base point lands on `target`. */
	private moveTo(target: CadPoint): void {
		const picked = this.picked;
		const layout = parse(this.planModel);
		const base = picked && basePoint(layout, picked.group, picked.id);
		if (picked && base) {
			this.moveBy([target[0] - base[0], target[1] - base[1]]);
		}
	}

	private moveBy(delta: CadPoint, member: { readonly group: IMemberShape['group']; readonly id: string } | undefined = this.picked): void {
		if (!member) {
			return;
		}
		const result = moveMember(parse(this.planModel), member.group, member.id, delta);
		if (result.ok) {
			this.picked = undefined;
		}
		const [dx, dy] = [Math.round(delta[0]), Math.round(delta[1])];
		this.planAction(result, { action: 'member.move', params: { ids: [member.id], dx, dy } }, this.storyOfMember(member), () => {
			this.selectionService.setSelection({ kind: 'member', group: member.group, id: member.id }, SELECTION_SOURCE);
			this.setNotice(localize('floorPlan.moved', "Moved {0} by {1}, {2} mm.", member.id, dx, dy));
		});
		this.updateToolbar();
		this.schedulePreview();
	}

	private rotateTo(degrees: number, member: { readonly group: IMemberShape['group']; readonly id: string } | undefined = this.picked): void {
		if (!member) {
			return;
		}
		const result = rotateMember(parse(this.planModel), member.group, member.id, degrees);
		const rotation = Number((((degrees % 360) + 360) % 360).toFixed(3));
		this.planAction(result, { action: 'member.set', params: { ids: [member.id], rotation } }, this.storyOfMember(member), () => {
			if (this.picked) {
				this.picked = this.plan?.members.find(m => m.group === member.group && m.id === member.id) ?? this.picked;
			}
			this.setNotice(localize('floorPlan.rotated', "Rotated {0} to {1}°.", member.id, this.rotationOf(member)));
		});
		this.schedulePreview();
	}

	private deleteMember(group: IMemberShape['group'], id: string): void {
		const layout = parse(this.planModel);
		if (!isObject(layout) || layout.schema !== FLOOR_PLAN_SCHEMA_ID) {
			return;
		}
		const deleted = () => {
			const selection = this.selectionService.selection;
			if (selection?.kind === 'member' && selection.group === group && selection.id === id) {
				this.selectionService.setSelection(undefined, SELECTION_SOURCE);
			}
			this.setNotice(localize('floorPlan.deleted', "Deleted {0}.", id));
		};
		// The shared action (its twins on the typical floors and the member loads on it go too).
		void this.memberAction([{ action: 'member.delete', params: { ids: [id] } }], this.storyOfMember({ group, id }), () => {
			if (this.writeEdit(removeMember(layout, group, id), this.storyOfMember({ group, id }))) {
				deleted();
			}
		}).then(outcome => outcome && deleted());
	}

	/**
	 * A member edit through the shared actions (`member.delete`, `member.set`: track D of the AI
	 * round), so the plan's own edits and the assistant's are one code path: the engine works it
	 * out on the plan as shown (unsaved text included) and the answer is applied as one undo step,
	 * named in the editor's Undo as before. A typical floor whose family's plans differ is refused
	 * first, as the editor's own edits are. Without the engine (a web window) the editor's own edit
	 * `local` is made.
	 */
	private async memberAction(steps: readonly IActionStep[], story: string | undefined, local: () => void): Promise<IActionsOutcome | undefined> {
		const model = this.planModel;
		if (!model || model.isDisposed()) {
			return undefined;
		}
		if (!CommandsRegistry.getCommand(ACTIONS_RUN_COMMAND)) {
			local();
			return undefined;
		}
		if (story && !repeatFamily(parse(model), story)) {
			this.setNotice(familyDiffersMessage());
			return undefined;
		}
		const before = model.getAlternativeVersionId();
		let outcome: IActionsOutcome;
		this.writing = true;
		try {
			outcome = await this.actionsService.run(steps, { apply: true });
		} catch (error) {
			this.setNotice(error instanceof Error ? error.message : String(error));
			return undefined;
		} finally {
			this.writing = false;
		}
		if (!outcome.ok) {
			const failed = outcome.results[outcome.failedStep ?? 0];
			this.setNotice(failed?.problems[0]?.reason ?? failed?.message ?? '');
			return undefined;
		}
		if (!model.isDisposed()) {
			this.pendingWrite = { before, after: model.getAlternativeVersionId() };
		}
		this.renderScheduler.cancel();
		this.renderPlan();
		return outcome;
	}

	/**
	 * A plan edit through a shared action (#280): the editor's own edit `local` is worked out
	 * first, so a refusal reads as before and nothing is sent; the engine then makes the edit
	 * (with the typical floor's family) as one undo step. Without the engine `local` is written.
	 * `done` gets the id the edit made (the engine's, else the editor's).
	 */
	private planAction(local: EditResult, step: IActionStep, story: string | undefined, done: (id: string) => void): void {
		if (!local.ok) {
			this.setNotice(local.error);
			return;
		}
		void this.memberAction([step], story, () => {
			if (this.writeEdit(local.layout, story)) {
				done(local.id);
			}
		}).then(outcome => {
			if (outcome) {
				done(outcome.results[0]?.created[0] ?? local.id);
			}
		});
	}

	// ───────────────────────────── selection and bulk edits ─────────────────────────────

	/** Selects `refs` on the plan; the selection service gets the one picked last. */
	private select(refs: readonly IMemberRef[]): void {
		this.selected = [...refs];
		const last = refs[refs.length - 1];
		this.selectionService.setSelection(last ? { kind: 'member', group: last.group, id: last.id } : undefined, SELECTION_SOURCE);
		this.updateToolbar();
		this.updateStatus();
		this.schedulePreview();
		this.renderProperties();
	}

	/** A window dragged from `start` to `end`: selects (Select) or fills (Fill). */
	private finishWindow(start: CadPoint, end: CadPoint, modifiers: { readonly ctrlKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean }): void {
		this.selectionCyclePopup?.close();
		if (this.tool === 'fill') {
			const choice = FILL_CHOICES[this.fillChoice];
			this.runFill(choice.kind, choice.direction, rectOf(start, end));
			return;
		}
		const mode = windowMode(start, end);
		const refs = selectInWindow(this.plan?.members ?? [], start, end);
		const isAdditive = modifiers.ctrlKey || modifiers.metaKey || modifiers.shiftKey;
		this.selected = combine(this.selected, refs, isAdditive ? 'add' : 'replace');
		const last = this.selected[this.selected.length - 1];
		this.selectionService.setSelection(last ? { kind: 'member', group: last.group, id: last.id } : undefined, SELECTION_SOURCE);

		const draftHits = this.editor?.pickDraftingWindow(start, end, mode) ?? [];
		if (this.editor) {
			if (isAdditive) {
				const current = this.editor.selection.get();
				const combined = Array.from(new Set([...current, ...draftHits]));
				this.editor.selection.set(combined);
			} else {
				this.editor.selection.set(draftHits);
			}
		}

		this.updateStatus();
		this.renderProperties();
		this.updateToolbar();
		this.schedulePreview();
		const totalDraftCount = this.editor?.selection.get().length ?? 0;
		const totalMemberCount = this.selected.length;
		if (totalDraftCount > 0 && totalMemberCount > 0) {
			this.setNotice(mode === 'window'
				? localize('floorPlan.windowMixedSelected', "Window: {0} member(s), {1} drafting entity(ies) inside.", totalMemberCount, totalDraftCount)
				: localize('floorPlan.crossingMixedSelected', "Crossing window: {0} member(s), {1} drafting entity(ies) touched.", totalMemberCount, totalDraftCount));
		} else if (totalDraftCount > 0) {
			this.setNotice(mode === 'window'
				? localize('floorPlan.windowDraftSelected', "Window: {0} drafting entity(ies) fully inside.", totalDraftCount)
				: localize('floorPlan.crossingDraftSelected', "Crossing window: {0} drafting entity(ies) touched.", totalDraftCount));
		} else {
			this.setNotice(mode === 'window'
				? localize('floorPlan.windowSelected', "Window: {0} member(s) fully inside.", refs.length)
				: localize('floorPlan.crossingSelected', "Crossing window: {0} member(s) touched.", refs.length));
		}
	}

	/** A freehand lasso dragged across the canvas: selects members and drafting entities. */
	private finishLasso(points: CadPoint[], mode: 'window' | 'crossing' | 'fence', modifiers: { readonly ctrlKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean }): void {
		this.selectionCyclePopup?.close();
		if (this.tool === 'fill') {
			const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
			const min: CadPoint = [Math.min(...xs), Math.min(...ys)];
			const max: CadPoint = [Math.max(...xs), Math.max(...ys)];
			const choice = FILL_CHOICES[this.fillChoice];
			this.runFill(choice.kind, choice.direction, { min, max });
			return;
		}
		const refs = selectInPolygon(this.plan?.members ?? [], points, mode);
		const isAdditive = modifiers.ctrlKey || modifiers.metaKey || modifiers.shiftKey;
		this.selected = combine(this.selected, refs, isAdditive ? 'add' : 'replace');
		const last = this.selected[this.selected.length - 1];
		this.selectionService.setSelection(last ? { kind: 'member', group: last.group, id: last.id } : undefined, SELECTION_SOURCE);

		const draftHits = this.editor?.pickDraftingPolygon(points, mode) ?? [];
		if (this.editor) {
			if (isAdditive) {
				const current = this.editor.selection.get();
				const combined = Array.from(new Set([...current, ...draftHits]));
				this.editor.selection.set(combined);
			} else {
				this.editor.selection.set(draftHits);
			}
		}

		this.updateStatus();
		this.renderProperties();
		this.updateToolbar();
		this.schedulePreview();
		const totalDraftCount = this.editor?.selection.get().length ?? 0;
		const totalMemberCount = this.selected.length;
		if (totalDraftCount > 0 && totalMemberCount > 0) {
			this.setNotice(localize('floorPlan.lassoMixedSelected', "Lasso ({0}): {1} member(s), {2} drafting entity(ies).", mode, totalMemberCount, totalDraftCount));
		} else if (totalDraftCount > 0) {
			this.setNotice(localize('floorPlan.lassoDraftSelected', "Lasso ({0}): {1} drafting entity(ies).", mode, totalDraftCount));
		} else {
			this.setNotice(localize('floorPlan.lassoSelected', "Lasso ({0}): {1} member(s).", mode, refs.length));
		}
	}

	private get story(): string | undefined {
		return (this.input as FloorPlanEditorInput | undefined)?.story;
	}

	/** Fills the current story inside `rect` (all of it when left out) with the chosen object type. */
	private runFill(kind: FillKind, direction: FillDirection, rect?: IRect): void {
		const story = this.story;
		const tool = FILL_TOOL[kind];
		const type = this.types.get(tool) ?? this.typesOfKinds(TOOL_KINDS[tool])[0]?.[0] ?? '';
		if (story) {
			const window = rect ? [[...rect.min], [...rect.max]] : undefined;
			this.bulkAction(fill(parse(this.planModel), kind, type, story, rect, direction), [{ action: 'members.fill', params: { kind, type, story, direction, ...(window ? { window } : {}) } }], 'placed', true);
		}
	}

	/**
	 * A bulk edit through the shared actions (#280), as {@link planAction} is for one member: the
	 * editor's own edit `local` is worked out first, so a refusal reads as before and nothing is
	 * sent; the engine then makes it (with the typical floor's family) as one undo step, and the
	 * members it made become the selection with `selectResult`. Without the engine `local` is
	 * written ({@link applyBulk}).
	 */
	private bulkAction(local: BulkResult, steps: readonly IActionStep[], verb: BulkVerb | undefined, selectResult = false, notice?: string, story = this.story): void {
		if (!local.ok) {
			this.setNotice(local.error);
			return;
		}
		void this.memberAction(steps, story, () => this.applyBulk(local, verb, selectResult, notice)).then(outcome => {
			if (!outcome) {
				return;
			}
			const shapes = this.plan?.members ?? [];
			const created = new Set(outcome.results.flatMap(r => r.created));
			this.select(selectResult ? shapes.filter(s => created.has(s.id)).map(s => ({ group: s.group, id: s.id })) : prune(this.selected, shapes));
			this.setNotice(notice ?? (verb ? bulkNotice(local, verb) : ''));
		});
	}

	/**
	 * Writes a bulk edit of the current story (repeated on its typical floor) as one undoable
	 * edit and says what it did; the new members become the selection with `selectResult`.
	 */
	private applyBulk(result: BulkResult, verb: BulkVerb | undefined, selectResult = false, notice?: string): void {
		if (!result.ok) {
			this.setNotice(result.error);
			return;
		}
		if (!this.writeEdit(result.layout, this.story)) {
			return;
		}
		const shapes = this.plan?.members ?? [];
		this.select(selectResult ? prune(result.ids, shapes) : prune(this.selected, shapes));
		this.setNotice(notice ?? (verb ? bulkNotice(result, verb) : ''));
	}

	/** Runs a floor plan command (from the command line, the keyboard, the menu or the properties panel) on the selection. */
	private runCommand(command: Exclude<FloorPlanCommand, { readonly kind: 'error' }>): void {
		const layout = parse(this.planModel);
		const refs = command.kind === 'select' ? this.selected : this.editableSelection;
		if (!refs.length && this.selected.length && command.kind !== 'select' && command.kind !== 'fill') {
			this.setNotice(footingsOwnedMessage()); // only footings are selected
			return;
		}
		const shapes = this.plan?.members ?? [];
		const ids = refs.map(r => r.id);
		switch (command.kind) {
			case 'select': {
				const chosen = command.what === 'all' ? selectAll(shapes)
					: command.what === 'none' ? []
						: command.what === 'type' ? selectByType(layout, shapes, command.type)
							: selectAll(shapes).filter(r => command.ids.includes(r.id.toUpperCase()));
				this.notice = chosen.length || command.what === 'none' ? undefined : localize('floorPlan.noneMatched', "No member on this story matches.");
				this.select(chosen); // the status line shows what is selected
				break;
			}
			case 'fill':
				this.runFill(command.fill, command.direction, command.rect);
				break;
			case 'copy':
			case 'array': {
				if (!refs.length) {
					this.applyBulk(copyMembers(layout, refs, command.delta, command.times), 'copied');
					break;
				}
				if (!command.delta[0] && !command.delta[1]) {
					this.setNotice(localize('bulk.noCopyDistance', "Give the copy a distance; a copy on top of the original is skipped."));
					break;
				}
				const times = command.times ?? 1;
				if (!Number.isInteger(times) || times < 1 || times > 100) {
					this.setNotice(localize('bulk.badTimes', "Copy 1 to 100 times."));
					break;
				}
				const result: BulkResult = copyMembers(layout, refs, command.delta, times);
				this.bulkAction(result, [{ action: 'members.copy', params: { ids, dx: command.delta[0], dy: command.delta[1], times } }], 'copied');
				break;
			}
			case 'move': {
				if (!refs.length) {
					this.applyBulk(moveMembers(layout, refs, command.delta), 'moved');
					break;
				}
				if (!command.delta[0] && !command.delta[1]) {
					this.setNotice(localize('edit.noMove', "Choose a different point to move to."));
					break;
				}
				const result: BulkResult = moveMembers(layout, refs, command.delta);
				this.bulkAction(result, [{ action: 'members.move', params: { ids, dx: command.delta[0], dy: command.delta[1] } }], 'moved');
				break;
			}
			case 'mirror': {
				if (!refs.length) {
					this.applyBulk(mirrorMembers(layout, refs, command.axis, command.label, command.keep), 'mirrored');
					break;
				}
				const line = gridsOf(layout)[command.axis].get(command.label);
				if (line === undefined) {
					this.setNotice(localize('bulk.noLine', "There is no grid line {0}.", command.label));
					break;
				}
				const result: BulkResult = mirrorMembers(layout, refs, command.axis, command.label, command.keep);
				this.bulkAction(result, [{ action: 'members.mirror', params: { ids, axis: command.axis, line: command.label, keep: command.keep } }], 'mirrored');
				break;
			}
			case 'rotate': {
				if (!Number.isFinite(command.degrees)) {
					this.setNotice(localize('edit.badAngle', "Enter an angle in degrees."));
					break;
				}
				if (!refs.length) {
					this.applyBulk(rotateMembers(layout, refs, command.degrees, command.absolute), 'rotated');
					break;
				}
				const turning = refs.filter(r => r.group === 'columns');
				if (!turning.length) {
					this.setNotice(notRotatableMessage());
					break;
				}
				const result: BulkResult = rotateMembers(layout, refs, command.degrees, command.absolute);
				this.bulkAction(result, [{ action: 'members.rotate', params: { ids, degrees: command.degrees, absolute: command.absolute } }], 'rotated');
				break;
			}
			case 'tostories':
				if (command.stories) {
					this.copyTo(command.stories);
				} else {
					void this.pickCopyToStories();
				}
				break;
			case 'delete':
				void this.deleteSelection(refs);
				break;
			case 'properties':
				this.focusProperties();
				break;
			case 'convert':
				void this.pickConversion(command.target);
				break;
		}
	}

	/**
	 * Deletes the selected members; many at once (U2: {@link needsBulkConfirmation}) ask first,
	 * naming them. One member or a few are a small edit and go at once.
	 */
	private async deleteSelection(refs: readonly IMemberRef[]): Promise<void> {
		if (needsBulkConfirmation(refs.length)) {
			const story = this.story;
			const confirmed = await confirmDelete(this.dialogService, {
				message: localize('floorPlan.confirmDeleteMany', "Delete {0} selected shapes?", refs.length),
				items: refs.map(r => r.id),
				consequences: localize('floorPlan.confirmDeleteTypical', "They go from this storey and from the storeys that repeat it (typical floors)."),
				recovery: 'undo',
			});
			if (!confirmed || this.story !== story) {
				return;
			}
		}
		const result: BulkResult = refs.length ? deleteMembers(parse(this.planModel), refs) : { ok: true, layout: parse(this.planModel) as { [key: string]: unknown }, ids: [], placed: 0, skipped: 0 };
		const notice = localize('floorPlan.deletedMany', "Deleted {0} selected shape(s).", refs.length);
		if (!refs.length) {
			this.applyBulk(result, undefined, false, notice);
			return;
		}
		// The shared action: the member loads on them go too.
		this.bulkAction(result, [{ action: 'member.delete', params: { ids: refs.map(r => r.id) } }], undefined, false, notice);
	}

	/** Copies the selection to `stories` (and their typical floors). */
	private copyTo(stories: readonly string[]): void {
		const story = this.story;
		if (!story) {
			return;
		}
		const layout = parse(this.planModel);
		const refs = this.editableSelection;
		if (!refs.length) {
			this.setNotice(localize('bulk.nothing', "Select members first."));
			return;
		}
		const result: BulkResult = copyToStories(layout, refs, story, stories);
		const names = storiesOf(layout).filter(s => stories.includes(s.id)).map(s => s.name);
		let notice = result.ok ? localize('floorPlan.copiedToStories', "Copied {0} member(s) to {1} (and their typical floors); skipped {2} already there.", result.placed, names.join(', '), result.skipped) : undefined;
		if (result.ok) {
			// A cantilever needs its column (or a beam) on each story it is copied to.
			const copied = new Set(result.ids.filter(r => r.group === 'beams').map(r => r.id));
			const loose = storiesOf(result.layout).flatMap(s => unsupportedBeams(result.layout, s.id, copied).map(id => `${id} (${s.name})`));
			if (loose.length) {
				notice = localize('floorPlan.copiedUnsupported', "{0} Warning: nothing supports {1} there (no column, wall or beam at either end); add the support or delete them.", notice, loose.join(', '));
			}
		}
		this.bulkAction(result, [{ action: 'members.copy_to_storeys', params: { from: story, to: [...stories], ids: refs.map(r => r.id) } }], 'copied', false, notice);
	}

	/** Asks for the stories to copy the selection to. */
	private async pickCopyToStories(): Promise<void> {
		const story = this.story;
		const layout = parse(this.planModel);
		if (!story || !this.selected.length) {
			this.setNotice(localize('bulk.nothing', "Select members first."));
			return;
		}
		const own = new Set(familyOf(layout, story));
		type Item = IQuickPickItem & { readonly story: string };
		const items: Item[] = storiesOf(layout).slice(1).filter(s => !own.has(s.id)).map(s => {
			const family = familyOf(layout, s.id).length;
			return {
				story: s.id,
				label: s.name,
				description: `${storyLevel(s.elevation)}${this.familyLabel(layout, s.id)}`,
				detail: family > 1 ? localize('floorPlan.copyFamily', "Typical floor: the copies go to all its {0} stories", family) : undefined,
			};
		});
		const summary = selectionSummary(this.selected);
		const picked = await this.quickInputService.pick(items, {
			title: localize('floorPlan.copyToStoriesTitle', "Copy to Stories: {0}", summary),
			placeHolder: localize('floorPlan.copyToStoriesHint', "Stories to copy the selection to (columns and walls rise from the story below each)"),
			canPickMany: true,
		});
		if (picked?.length) {
			this.copyTo(picked.map(p => p.story));
		}
	}

	/** Asks for the grid line to mirror the selection about. */
	private async pickMirror(): Promise<void> {
		if (!this.selected.length) {
			this.setNotice(localize('bulk.nothing', "Select members first."));
			return;
		}
		const grids = gridsOf(parse(this.planModel));
		type Item = IQuickPickItem & { readonly axis: 'x' | 'y'; readonly line: string };
		const items: Item[] = (['x', 'y'] as const).flatMap(axis => [...grids[axis]].sort((a, b) => a[1] - b[1]).map(([line, position]) => ({
			axis,
			line,
			label: localize('floorPlan.gridLine', "Grid Line {0}", line),
			description: axis === 'x' ? localize('floorPlan.atX', "x = {0} mm", position) : localize('floorPlan.atY', "y = {0} mm", position),
		})));
		const summary = selectionSummary(this.selected);
		const picked = await this.quickInputService.pick(items, {
			title: localize('floorPlan.mirrorTitle', "Mirror: {0}", summary),
			placeHolder: localize('floorPlan.mirrorHint', "The grid line to mirror about; the originals stay (type mirror <line> move on the command line to move them)"),
		});
		if (picked) {
			this.runCommand({ kind: 'mirror', axis: picked.axis, label: picked.line, keep: true });
		}
	}

	/** Picks a matching object type, then converts selected drafts in one shared-action batch. */
	private async pickConversion(kind: 'beam' | 'wall' | 'slab'): Promise<void> {
		const story = this.story;
		if (!story || this.layoutState !== 'ok' || !this.editor) {
			return;
		}
		const entities = this.editor.getSelectedEntities();
		if (!entities.length) {
			this.setNotice(localize('floorPlan.convertNoSelection', "Select drafting lines or polylines in the drawing first."));
			return;
		}
		const tool: PlacementTool = kind;
		const types = this.typesOfKinds([kind]);
		if (!types.length) {
			this.setNotice(localize('floorPlan.noConversionTypes', "No {0} object types are defined in 04 Objects.", kind));
			return;
		}
		type Item = IQuickPickItem & { readonly objectType: string };
		const current = this.types.get(tool);
		const items: Item[] = types.map(([id, name]) => ({ objectType: id, label: name, description: id === current ? localize('floorPlan.currentType', "Currently chosen") : undefined }));
		const picked = await this.quickInputService.pick(items, {
			title: localize('floorPlan.convertTypeTitle', "Convert Drafts to {0}", kind),
			placeHolder: localize('floorPlan.convertTypeHint', "Choose the object type for the converted members"),
			activeItem: items.find(item => item.objectType === current),
		});
		if (!picked || story !== this.story) {
			return;
		}
		this.types.set(tool, picked.objectType);
		this.updateToolbar();
		const result = conversionSteps(entities, kind, picked.objectType, story, gridsOf(parse(this.planModel)));
		const memberSteps = result.steps.filter(s => s.action !== 'drafting.delete');
		if (!memberSteps.length) {
			this.setNotice(localize('floorPlan.convertNone', "No selected drafts can be converted. Skipped: {0}.", result.skipped.join(', ')));
			return;
		}
		if (!CommandsRegistry.getCommand(ACTIONS_RUN_COMMAND)) {
			this.setNotice(localize('floorPlan.convertActionsUnavailable', "Draft conversion needs the shared actions service."));
			return;
		}
		const outcome = await this.memberAction(memberSteps, story, () => undefined);
		if (!outcome) {
			return;
		}
		const convertedHandles = entities.filter(e => !result.skipped.includes(e.handle)).map(e => e.handle);
		if (convertedHandles.length > 0) {
			this.editor.eraseEntities(convertedHandles);
			if (this.currentDraftingStory && this.input) {
				(this.input as FloorPlanEditorInput).setDraftingDirty(this.currentDraftingStory, true);
			}
		}
		this.updateToolbar();
		this.updateStatus();
		this.schedulePreview();
		this.renderProperties();
		this.setNotice(localize('floorPlan.convertedNotice', "Converted {0} draft shape(s) to {1}{2}.", entities.length - result.skipped.length, kind, result.skipped.length ? localize('floorPlan.convertSkipped', "; skipped {0}: {1}", result.skipped.length, result.skipped.join(', ')) : ''));
	}

	/** Asks for an object type on the story and selects its members. */
	private async pickSelectByType(): Promise<void> {
		const layout = parse(this.planModel);
		type Item = IQuickPickItem & { readonly objectType: string };
		const names = new Map(this.typesOfKinds(['column', 'beam', 'wall', 'slab', 'footing', 'pileCap']));
		const items: Item[] = typesOnPlan(layout, this.plan?.members ?? []).map(t => ({ objectType: t.type, label: names.get(t.type) ?? t.type, description: localize('floorPlan.typeCount', "{0} on this story", t.count) }));
		const picked = await this.quickInputService.pick(items, {
			title: localize('floorPlan.selectByTypeTitle', "Select by Type"),
			placeHolder: localize('floorPlan.selectByTypeHint', "Select every member of this object type on the story"),
		});
		if (picked) {
			this.runCommand({ kind: 'select', what: 'type', type: picked.objectType });
		}
	}

	/** Ctrl+C: keeps the selection for Ctrl+V, with its lower left corner as the base point. */
	private copySelection(): void {
		const data = copyToClipboard(parse(this.planModel), this.editableSelection);
		if (!data) {
			this.setNotice(localize('bulk.nothing', "Select members first."));
			return;
		}
		this.clipboard = { data, shapes: (this.plan?.members ?? []).filter(s => this.selected.some(r => sameMember(r, s))) };
		this.setNotice(localize('floorPlan.copiedClipboard', "Copied {0}. Ctrl+V pastes them at a base point (their lower left corner), on this story or another.", selectionSummary(this.selected)));
	}

	/** Ctrl+V: the next click places the copied members' base point. */
	private startPaste(): void {
		if (!this.clipboard) {
			this.setNotice(localize('floorPlan.nothingCopied', "Copy members with Ctrl+C first."));
			return;
		}
		this.setTool('select');
		this.pasting = true;
		this.setNotice(localize('floorPlan.pasteWhere', "Click where the base point (lower left corner of the copied members) goes; Esc cancels."));
		this.schedulePreview();
	}

	private pasteAt(point: CadPoint): void {
		const story = this.story;
		const clipboard = this.clipboard;
		this.pasting = false;
		if (story && clipboard && this.layoutState === 'ok') {
			const layout = parse(this.planModel);
			const result = paste(layout, clipboard.data, story, point);
			// The members copied are still in the plan as they were: the shared action copies them;
			// else (deleted or changed since Ctrl+C) it places the clipboard's own records.
			const current = isObject(layout) ? clipboard.data.items.every(({ group, member }) => {
				const list = layout[group];
				const now = Array.isArray(list) ? list.find(m => isObject(m) && m.id === member.id) : undefined;
				return now !== undefined && JSON.stringify(now) === JSON.stringify(member);
			}) : false;
			const [dx, dy] = [point[0] - clipboard.data.base[0], point[1] - clipboard.data.base[1]];
			if (current) {
				this.bulkAction(result, [{ action: 'members.copy', params: { ids: clipboard.data.items.map(i => i.member.id), dx, dy, story } }], 'placed', true);
			} else {
				const members = clipboard.data.items.map(({ group, member }) => ({ group, member }));
				this.bulkAction(result, [{ action: 'members.place', params: { members, story, dx, dy } }], 'placed', true);
			}
		}
		this.schedulePreview();
	}


	private finishPolygon(): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		const type = this.types.get('slab');
		const corners = this.polygon;
		this.polygon = [];
		if (!input?.story || !type) {
			this.setNotice(localize('floorPlan.needSlabType', "Define a slab type in Object Types first."));
			return;
		}
		const result = placePolygonSlab(parse(this.planModel), type, input.story, corners);
		const points = corners.map(c => [Math.round(c[0]), Math.round(c[1])]);
		this.planAction(result, { action: 'slab.polygon', params: { type, story: input.story, points } }, input.story, id => {
			this.setNotice(localize('floorPlan.placed', "Placed {0}.", id));
		});
		this.schedulePreview();
	}


	private click(point: CadPoint, modifiers?: { readonly ctrlKey: boolean; readonly metaKey: boolean; readonly shiftKey: boolean; readonly clientX?: number; readonly clientY?: number }): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		const layout = parse(this.planModel);
		const story = input?.story;
		if (this.pasting) {
			this.pasteAt(this.snapFree(point));
			return;
		}
		if (this.underlayPick) {
			this.underlayClick(this.snapUnderlay(point).point);
			return;
		}
		if (this.tool === 'select') {
			const mode = modifiers?.ctrlKey || modifiers?.metaKey ? 'toggle' : modifiers?.shiftKey ? 'add' : 'replace';
			const draftingHits = (modifiers?.clientX !== undefined && modifiers?.clientY !== undefined && this.editor)
				? this.editor.pickDraftingAll(modifiers.clientX, modifiers.clientY)
				: [];
			const memberHits = (this.plan && this.editor)
				? pickMembersAll(this.plan.members, point, PICK_PIXELS * this.editor.unitsPerPixel())
				: [];

			type CycleItem = { kind: 'drafting'; id: string; label: string } | { kind: 'member'; group: MemberGroup; id: string; label: string };
			const cycleList: CycleItem[] = [
				...draftingHits.map((d: CadDraftingHit) => ({ kind: 'drafting' as const, id: d.id, label: `${d.type} (${d.layer})` })),
				...memberHits.map(m => ({ kind: 'member' as const, group: m.group, id: m.id, label: `${m.id} (${m.group})` })),
			];

			const sysvarCycling = this.editor?.getSysVar('SELECTIONCYCLING') ?? 2;
			const cyclingEnabled = sysvarCycling !== 0;

			const now = Date.now();
			const isRapidClickAtSameSpot = this.lastClickPos && (now - this.lastClickTime < 300) &&
				modifiers?.clientX !== undefined && modifiers?.clientY !== undefined &&
				Math.hypot(modifiers.clientX - this.lastClickPos.x, modifiers.clientY - this.lastClickPos.y) < 5;

			if (cyclingEnabled && cycleList.length > 1 && (this.selectionCyclingActive || isRapidClickAtSameSpot)) {
				this.cycleIndex = (this.cycleIndex + 1) % cycleList.length;
			} else {
				this.cycleIndex = 0;
			}

			if (modifiers?.clientX !== undefined && modifiers?.clientY !== undefined) {
				this.lastClickPos = { x: modifiers.clientX, y: modifiers.clientY };
			}
			this.lastClickTime = now;

			if (cycleList.length > 0) {
				const pickedItem = cycleList[this.cycleIndex];
				this.applyCyclePick(pickedItem, mode);

				if (sysvarCycling === 2 && cycleList.length > 1 && modifiers?.clientX !== undefined && modifiers?.clientY !== undefined) {
					this.showSelectionCycleMenu(cycleList, modifiers.clientX, modifiers.clientY, mode);
				} else {
					this.selectionCyclePopup?.close();
				}
				return;
			}

			this.selectionCyclePopup?.close();
			this.editor?.selection.set([]);
			this.select([]);
			return;
		}
		if (!story || !isObject(layout) || layout.schema !== FLOOR_PLAN_SCHEMA_ID || this.layoutState !== 'ok') {
			return;
		}
		if (this.tool === 'fill') {
			this.setNotice(localize('floorPlan.fillDrag', "Drag a window over the grid to fill it; type fill columns, beams, slabs or walls on the command line (:) to fill the whole story."));
			return;
		}
		if (this.tool === 'delete') {
			const shape = this.pickEditable(point);
			if (shape) {
				this.deleteMember(shape.group, shape.id);
			}
			return;
		}
		if (this.tool === 'move') {
			if (this.picked) {
				this.moveTo(this.snapFree(point));
			} else {
				this.picked = this.pickEditable(point, false);
				this.setNotice(this.picked
					? localize('floorPlan.moveTarget', "Click where {0} goes (its {1} is the base point), or type the displacement.", this.picked.id, this.picked.group === 'columns' ? localize('base.location', "location") : this.picked.group === 'slabs' ? localize('base.corner', "first corner") : localize('base.start', "start"))
					: this.pick(point)?.group === 'footings' ? footingsOwnedMessage() : localize('floorPlan.pickMember', "Click a member on this story."));
				this.updateToolbar();
				this.renderProperties();
			}
			this.schedulePreview();
			return;
		}
		if (this.tool === 'rotate') {
			const shape = this.pick(point);
			if (shape && this.picked && shape.group === this.picked.group && shape.id === this.picked.id) {
				this.rotateTo(this.rotationOf(shape) + 90);
			} else if (shape?.group === 'footings') {
				this.picked = undefined;
				this.setNotice(footingsOwnedMessage());
			} else if (shape && shape.group !== 'columns') {
				this.picked = undefined;
				this.setNotice(notRotatableMessage());
			} else {
				this.picked = shape;
				this.setNotice(shape
					? localize('floorPlan.rotateHow', "Type the angle of {0}, or click it again to turn it 90°.", shape.id)
					: localize('floorPlan.pickRotatable', "Click a column on this story."));
			}
			this.updateToolbar();
			this.renderProperties();
			this.schedulePreview();
			return;
		}
		if (this.tool === 'polygonSlab') {
			const corner = this.snapFree(point);
			const first = this.polygon[0];
			const closing = first && this.editor && Math.hypot(corner[0] - first[0], corner[1] - first[1]) <= SNAP_PIXELS * this.editor.unitsPerPixel();
			if (closing && this.polygon.length >= 3) {
				this.finishPolygon();
			} else if (!closing) {
				this.polygon.push(corner);
				this.setNotice(localize('floorPlan.corners', "{0} corner(s); finish on the first corner, with Enter or a right-click.", this.polygon.length));
			}
			this.schedulePreview();
			return;
		}
		const tool = this.tool;
		const type = this.types.get(tool);
		if (!type) {
			this.setNotice(localize('floorPlan.needType', "Define a {0} type in Object Types first.", TOOLS.find(t => t.tool === tool)!.label.toLowerCase()));
			return;
		}
		let result: EditResult | undefined;
		let step: IActionStep | undefined;
		if (tool === 'slab') {
			const bay = bayAt(layout, point);
			result = bay ? placeSlab(layout, type, story, bay) : { ok: false, error: localize('floorPlan.outsideGrid', "Click inside a bay of the grid.") };
			if (bay) {
				const corners = [[bay.x[0], bay.y[0]], [bay.x[1], bay.y[0]], [bay.x[1], bay.y[1]], [bay.x[0], bay.y[1]]].map(([x, y]) => ({ x, y }));
				step = { action: 'slabs.place', params: { type, panels: [corners], storeys: [story] } };
			}
		} else if (tool === 'beam' || tool === 'wall') {
			this.placeEnd(this.snapEnd(point));
			return;
		} else {
			const node = this.snap(point);
			if (!node) {
				this.setNotice(localize('floorPlan.needNode', "Click closer to a grid intersection."));
				return;
			}
			if (tool === 'column') {
				result = placeColumn(layout, type, story, node);
				step = { action: 'columns.place', params: { type, points: [{ x: node.x, y: node.y }], storeys: [story] } };
			} else {
				this.openPart('substructure'); // footings are placed in 9 Substructure
				return;
			}
		}
		if (step) {
			this.planAction(result, step, story, id => this.setNotice(localize('floorPlan.placed', "Placed {0}.", id)));
		} else if (!result.ok) {
			this.setNotice(result.error);
		}
		this.schedulePreview();
	}

	private applyCyclePick(
		item: { kind: 'drafting'; id: string; label: string } | { kind: 'member'; group: MemberGroup; id: string; label: string },
		mode: 'replace' | 'add' | 'toggle',
	): void {
		if (item.kind === 'drafting') {
			const currentDraftIds = this.editor?.selection.get() ?? [];
			const newDraftIds = mode === 'replace' ? [item.id]
				: mode === 'add' ? (currentDraftIds.includes(item.id) ? [...currentDraftIds] : [...currentDraftIds, item.id])
					: (currentDraftIds.includes(item.id) ? currentDraftIds.filter(id => id !== item.id) : [...currentDraftIds, item.id]);
			this.editor?.selection.set(newDraftIds);
			this.select([]);
		} else {
			this.editor?.selection.set([]);
			this.select(combine(this.selected, [{ group: item.group, id: item.id }], mode));
		}
	}

	private showSelectionCycleMenu(
		cycleList: Array<{ kind: 'drafting'; id: string; label: string } | { kind: 'member'; group: MemberGroup; id: string; label: string }>,
		clientX: number,
		clientY: number,
		mode: 'replace' | 'add' | 'toggle',
	): void {
		this.selectionCyclePopup?.show(cycleList, this.cycleIndex, clientX, clientY, (item, idx) => {
			this.cycleIndex = idx;
			this.applyCyclePick(item, mode);
		});
	}


	/** Where a beam or wall end at `point` snaps (see {@link snapLinear}). */
	private snapEnd(point: CadPoint): ISnap {
		const tolerance = this.editor ? SNAP_PIXELS * this.editor.unitsPerPixel() : 0;
		return snapLinear(parse(this.planModel), this.story ?? '', point, tolerance, this.chainStart?.point, segmentsNear(this.underlaySegments, point, tolerance));
	}

	/** Where a point of an underlay gesture snaps: the underlay's own lines first, then the grid and the members. */
	private snapUnderlay(point: CadPoint): ISnap {
		const tolerance = this.editor ? SNAP_PIXELS * this.editor.unitsPerPixel() : 0;
		const onDrawing = snapLinear(undefined, '', point, tolerance, this.underlayPick?.points[0], segmentsNear(this.underlaySegments, point, tolerance));
		if (onDrawing.kind !== 'free' && onDrawing.kind !== 'gridLine') {
			return onDrawing;
		}
		const snap = snapLinear(parse(this.planModel), this.story ?? '', point, tolerance, this.underlayPick?.points[0]);
		// A free point is not rounded to the mm: a calibration measures it as it is.
		return snap.kind === 'free' ? { kind: 'free', point, exact: true } : snap;
	}

	/** The next point of the beam or wall chain: its start, else its end (which starts the next one). */
	private placeEnd(end: ISnap): void {
		const tool = this.tool;
		const story = this.story;
		const type = tool === 'beam' || tool === 'wall' ? this.types.get(tool) : undefined;
		if (!story || (tool !== 'beam' && tool !== 'wall')) {
			return;
		}
		if (!type) {
			this.setNotice(localize('floorPlan.needType', "Define a {0} type in Object Types first.", TOOLS.find(t => t.tool === tool)!.label.toLowerCase()));
			return;
		}
		const start = this.chainStart;
		if (!start) {
			this.chainStart = end;
			this.setNotice(localize('floorPlan.chainStarted', "Start: {0}. Click the end, or type its length in mm (or Δx, Δy) and press Enter.", this.snapLabel(end)));
			this.updateToolbar();
			this.schedulePreview();
			return;
		}
		const layout = parse(this.planModel);
		const result = placeLinear(layout, tool, type, story, start, end);
		if (result.ok || Math.hypot(end.point[0] - start.point[0], end.point[1] - start.point[1]) >= 1) {
			this.chainStart = end; // keep chaining from the end point
		}
		const between = [[anchor(layout, start.point, start.exact), anchor(layout, end.point, end.exact)]];
		const action = tool === 'beam' ? 'beams.place' : 'walls.place';
		this.planAction(result, { action, params: { type, between, storeys: [story] } }, story, id => {
			const kind = end.kind === 'free' || end.kind === 'gridLine' ? localize('floorPlan.freeEnd', " (a free end: a cantilever unless something is placed under it)") : '';
			this.setNotice(localize('floorPlan.placedToChain', "Placed {0} to {1}{2}. Chaining from its end: click the next end, or Esc to stop (Esc again for Select).", id, this.snapLabel(end), kind));
		});
		this.updateToolbar();
		this.schedulePreview();
	}

	/** "Midpoint of B3", "Grid intersection", "Free point (1500, 0)". */
	private snapLabel(snap: ISnap): string {
		const name = SNAP_NAMES[snap.kind];
		return snap.on ? localize('floorPlan.snapOn', "{0} of {1}", name, snap.on) : snap.kind === 'free' || snap.kind === 'gridLine'
			? localize('floorPlan.snapAt', "{0} ({1}, {2})", name, Math.round(snap.point[0]), Math.round(snap.point[1])) : name;
	}

	/** The story whose plan shows a member (a column's or wall's top story). */
	private storyOfMember(member: { readonly group: IMemberShape['group']; readonly id: string }): string | undefined {
		return storyOfSelection(parse(this.planModel), { kind: 'member', group: member.group, id: member.id });
	}

	/**
	 * Writes a member edit made on the plan of `story`, repeated on the other stories of its
	 * typical-floor family. Refuses (with a notice) when the family's plans differ, as after a
	 * story was made similar in Grids & Stories: the status bar offers to copy the master first.
	 */
	private writeEdit(layout: object, story: string | undefined): boolean {
		const family = story ? repeatFamily(parse(this.planModel), story) : [];
		if (!family) {
			this.setNotice(familyDiffersMessage());
			return false;
		}
		if (family.length > 1) {
			layout = copyStory(layout, story!, family);
		}
		this.write(layout);
		return true;
	}

	/** " = Level 2" after a story that repeats Level 2, " (typical)" after a typical floor. */
	private familyLabel(layout: unknown, story: string): string {
		const note = familyNote(layout, story);
		const name = note.master && storiesOf(layout).find(s => s.id === note.master)?.name;
		return name ? ` = ${name}` : note.similar ? localize('floorPlan.typicalSuffix', " (typical)") : '';
	}

	/**
	 * Copies the typical floor of `story`'s family to its similar stories, as one undoable edit:
	 * the shared action `storey.typical.sync` (the member loads on members it removes go too);
	 * without the engine the editor's own copy is written.
	 */
	private syncFamily(story: string): void {
		const synced = () => this.setNotice(localize('floorPlan.familySynced', "Copied the typical floor to its similar stories."));
		void this.memberAction([{ action: 'storey.typical.sync', params: { story } }], undefined, () => {
			const layout = parse(this.planModel);
			const master = masterOf(layout, story) ?? story;
			this.write(copyStory(layout, master, familyOf(layout, master)));
			synced();
		}).then(outcome => outcome && synced());
	}

	/** Asks for the typical floor and the stories that repeat it, then copies its plan to them. */
	private async editTypicalFloors(): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		const layout = parse(this.planModel);
		const stories = storiesOf(layout).slice(1); // nothing rises to the lowest story
		if (!input || stories.length < 2) {
			return;
		}
		const name = new Map(stories.map(s => [s.id, s.name]));
		const level = storyLevel;
		type Item = IQuickPickItem & { readonly story: string };
		const current = masterOf(layout, input.story ?? '') ?? input.story;
		const masters: Item[] = stories.map(s => {
			const size = masterOf(layout, s.id) ? 1 : familyOf(layout, s.id).length;
			return { story: s.id, label: s.name, description: level(s.elevation), detail: size > 1 ? localize('typical.repeats', "Typical floor of {0} stories", size) : undefined };
		});
		const master = await this.quickInputService.pick(masters, {
			title: localize('typical.title', "Typical Floors"),
			placeHolder: localize('typical.pickMaster', "The typical floor: the story whose plan the others repeat"),
			activeItem: masters.find(m => m.story === current),
		});
		if (!master) {
			return;
		}
		const others: Item[] = stories.filter(s => s.id !== master.story).map(s => ({ story: s.id, label: s.name, description: level(s.elevation), picked: masterOf(layout, s.id) === master.story }));
		const similar = await this.quickInputService.pick(others, {
			title: localize('typical.title', "Typical Floors"),
			placeHolder: localize('typical.pickSimilar', "Stories that repeat {0} (their plans are replaced by its plan)", master.label),
			canPickMany: true,
		});
		if (!similar) {
			return;
		}
		// The stories that join lose their own plan: say which members go before replacing them.
		const losses = typicalLosses(parse(this.planModel), master.story, similar.map(s => s.story));
		if (losses.length) {
			const lines = losses.map(l => [
				...(l.removed.length ? [localize('typical.lossRemoved', "{0}: deletes {1}", name.get(l.story) ?? l.story, l.removed.join(', '))] : []),
				...(l.retyped.length ? [localize('typical.lossRetyped', "{0}: replaces {1} by the typical floor's type or rotation", name.get(l.story) ?? l.story, l.retyped.join(', '))] : []),
			].join('\n'));
			const count = losses.reduce((n, l) => n + l.removed.length + l.retyped.length, 0);
			const { confirmed } = await this.dialogService.confirm({
				type: Severity.Warning,
				message: losses.length === 1
					? localize('typical.confirmOne', "Replace the plan of {0} with {1}'s?", name.get(losses[0].story) ?? losses[0].story, master.label)
					: localize('typical.confirm', "Replace the plans of {0} stories with {1}'s?", losses.length, master.label),
				detail: localize('typical.confirmDetail', "{0} of their own members are deleted or replaced:\n{1}\n\nUndo (Ctrl+Z) in the floor plan brings them back.", count, lines.join('\n')),
				primaryButton: localize({ key: 'typical.replace', comment: ['&& denotes a mnemonic'] }, "&&Replace"),
			});
			if (!confirmed) {
				return;
			}
		}
		const names = similar.map(s => name.get(s.story) ?? s.story);
		const done = () => this.setNotice(!names.length ? localize('typical.none', "{0} is not a typical floor now.", master.label)
			: names.length === 1 ? localize('typical.one', "{0} repeats {1} now; edits on either apply to both.", names[0], master.label)
				: localize('typical.many', "{0} stories ({1} to {2}) repeat {3} now; edits on any of them apply to all.", names.length, names[0], names[names.length - 1], master.label));
		// The shared action (the losses were confirmed above, so it may replace them).
		const step: IActionStep = { action: 'storey.typical.set', params: { master: master.story, similar: similar.map(s => s.story), replace: true } };
		void this.memberAction([step], undefined, () => {
			this.write(setSimilar(parse(this.planModel), master.story, similar.map(s => s.story)));
			done();
		}).then(outcome => outcome && done());
	}

	/** Replaces the floor plan with `value` as one undoable edit. */
	private write(value: object): void {
		const model = this.planModel;
		if (!model || model.isDisposed()) {
			return;
		}
		this.writing = true;
		const before = model.getAlternativeVersionId();
		try {
			model.pushStackElement();
			model.pushEditOperations([], [{ range: model.getFullModelRange(), text: JSON.stringify(value, undefined, '\t') + '\n' }], () => null);
			model.pushStackElement();
		} finally {
			this.writing = false;
		}
		this.pendingWrite = { before, after: model.getAlternativeVersionId() };
		this.renderScheduler.cancel();
		this.renderPlan();
	}

	// ───────────────────────────── drawing ─────────────────────────────

	/**
	 * Switches the active storey shown in the editor: serialises the current storey's DXF,
	 * loads the new storey's drafting drawing, and updates `input.story`.
	 */
	private async switchStory(storyId: string | undefined): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (!input || !this.editor || !storyId || storyId === this.currentDraftingStory) {
			if (input && storyId) {
				input.story = storyId;
			}
			return;
		}
		if (this.currentDraftingStory) {
			const dxf = this.editor.toDxf({ excludeGenerated: true });
			input.setDraftingDxf(this.currentDraftingStory, dxf);
		}
		input.story = storyId;
		await this.loadStoryDrawing(storyId);
		notifyActiveCadEditorChanged(this.editor);
	}

	/**
	 * Loads the drafting DXF for `storyId` into the editor as an editable drawing,
	 * reading from memory if stashed, else from disk (`05 Floor Plan/drafting/<storyId>.dxf`),
	 * or creating a new empty editable drawing if the file does not exist.
	 */
	private async loadStoryDrawing(storyId: string | undefined, forceFromDisk = false): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		const editor = this.editor;
		if (!editor || !input) {
			return;
		}
		let content: string | undefined;
		if (!forceFromDisk && storyId) {
			content = input.getDraftingDxf(storyId);
		}
		if (content === undefined && storyId) {
			const file = storyDraftingFile(input.resource, storyId);
			try {
				const buffer = await this.fileService.readFile(file);
				content = buffer.value.toString();
			} catch {
				content = undefined;
			}
		}
		const opened = content && content.trim()
			? await editor.openDxf(`${storyId}.dxf`, content)
			: await editor.newDrawing();
		if (!opened) {
			this.showMessage(localize('floorPlan.openFailed', "The floor plan drawing could not be created."));
		}
		if (opened) {
			try {
				editor.layers.add('DRAFT');
				editor.layers.setCurrent('DRAFT');
			} catch {
				// Ignore if layer setup failed
			}
			this.cadBar?.updateProperties();
		}
		this.currentDraftingStory = storyId;
	}

	/** Regenerates the plan of the selected story from the current models. */
	private renderPlan(): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (!input || !this.editor || !this.planModel) {
			return;
		}
		const layout = parse(this.planModel);
		const stories = storiesOf(layout);
		this.storyIds = stories.map(s => s.id);
		const storyKey = `${STORY_KEY}|${input.resource.toString()}`;
		if (!input.story || !this.storyIds.includes(input.story)) {
			// The story shown last (kept when the editor is reopened, e.g. after the Members Table), else
			// the first floor above the lowest level: the plan most people look at first.
			const remembered = this.viewStorage.get(storyKey, StorageScope.WORKSPACE);
			input.story = remembered && this.storyIds.includes(remembered) ? remembered : this.storyIds[Math.min(1, this.storyIds.length - 1)];
		}
		if (input.story) {
			this.viewStorage.store(storyKey, input.story, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		}
		const storySel = this.storyIds.includes(input.story ?? '') ? (input.story ?? '') : '';
		this.storyControl.setItems(
			stories.length ? stories.map(s => ({ id: s.id, label: `${s.name} (${storyLevel(s.elevation)})${this.familyLabel(layout, s.id)}` })) : [{ id: '', label: localize('floorPlan.noStoriesOption', "(no stories)") }],
			storySel,
		);

		if (input.story && this.currentDraftingStory && input.story !== this.currentDraftingStory) {
			void this.switchStory(input.story).then(() => this.renderPlan());
			return;
		}

		if (this.plotKey() !== this.plotCheckKey) {
			this.plotScheduler.schedule();
		}
		const plan = floorPlanDrawing(layout, parse(this.objects), input.story ?? '', this.plotCheck, { showGridLines: this.showGridLines });
		const outside = this.plotWarnings(layout, input.story ?? '').map(w => w.message);
		const loose = unsupportedBeams(layout, input.story ?? '').map(id => localize('floorPlan.beamUnsupported', "{0}: nothing supports it (no column, wall or beam at either end).", id));
		this.plan = { ...plan, warnings: [...outside, ...plan.warnings, ...nearMisses(layout, input.story ?? ''), ...loose] };
		this.selected = prune(this.selected, this.plan.members);
		// The loads' labels keep clear of the plan's labels already placed (issue #403).
		const loads = loadsDrawing(this.loadsFile.read().loads, layout, input.story ?? '', parse(this.objects), this.plan.labelBoxes);
		const presence = presenceDrawing(this.plan.members, this.presenceService.colleagues(input.resource));
		this.editor.setGenerated(forCanvas({
			layers: [...this.plan.drawing.layers, ...LOAD_LAYER_SPECS, ...presence.layers],
			entities: [...this.plan.drawing.entities, ...loads, ...presence.entities],
		}, this.lightCanvas));
		void this.syncUnderlay(layout, input);
		if (this.fitPending) {
			this.fitPending = false;
			this.editor.zoomExtents();
			this.fitScheduler.schedule(); // again once the canvas has its size
		}
		this.updateToolbar();
		this.updateStatus();
		this.renderProperties();
		this.schedulePreview();
		this.renderEmptyState(layout);
	}

	/**
	 * A plan without members: the steps to start one (grids and stories, object types, then the
	 * tools or Generate from Grid), each with its button, over the empty grid.
	 */
	private renderEmptyState(layout: unknown): void {
		const model = isObject(layout) ? layout : {};
		const count = (group: string) => Array.isArray(model[group]) ? (model[group] as unknown[]).length : 0;
		const empty = this.layoutState === 'ok' && !this.emptyDismissed && ['columns', 'beams', 'walls', 'slabs'].every(g => count(g) === 0);
		const grids = gridsOf(layout);
		const stories = storiesOf(layout).length;
		const kinds = (['column', 'beam', 'slab'] as const).map(kind => [kind, this.typesOfKinds([kind]).length] as const);
		const key = empty ? JSON.stringify([grids.x.size, grids.y.size, stories, kinds]) : '';
		if (key === this.emptyKey) {
			return;
		}
		this.emptyKey = key;
		this.emptyDisposables.clear();
		clearNode(this.emptyState);
		this.emptyState.classList.toggle('hidden', !empty);
		if (this.cad.classList.contains('with-start') !== empty) {
			this.cad.classList.toggle('with-start', empty);
			if (!this.userView) {
				this.fitScheduler.schedule(); // the plan beside the card, or the whole width again
			}
		}
		if (!empty) {
			return;
		}
		const card = this.emptyState;
		const head = append(card, $('.floor-plan-empty-head'));
		append(head, $('h3', undefined, localize('empty.title', "Start the floor plan")));
		this.emptyDisposables.add(this.frame.createIconButton(head, Codicon.close, localize('empty.close', "Close"), () => {
			this.emptyDismissed = true;
			this.renderEmptyState(parse(this.planModel));
		}));
		const steps = append(card, $('ol'));
		const step = (done: boolean, text: string, buttons: readonly [string, () => void][]) => {
			const item = append(steps, $('li'));
			item.classList.toggle('done', done);
			append(item, $('span', undefined, text));
			const links = append(item, $('.sa-props-links'));
			for (const [label, run] of buttons) {
				propertyLink(links, label, run, this.emptyDisposables);
			}
		};
		step(grids.x.size > 1 && grids.y.size > 1 && stories > 1,
			localize('empty.grids', "Grids and stories: {0} × {1} grid lines, {2} stories.", grids.x.size, grids.y.size, stories),
			[[localize('empty.editGrids', "Edit Grids and Stories"), () => this.openGrids()]]);
		const missing = kinds.filter(([, n]) => !n).map(([kind]) => kind);
		step(!missing.length,
			missing.length ? localize('empty.typesMissing', "Object types: none yet for {0}.", missing.join(', ')) : localize('empty.typesReady', "Object types: {0}.", kinds.map(([kind, n]) => `${n} ${kind}`).join(', ')),
			[...missing.map(kind => [localize('empty.newType', "New {0} Type...", kind), () => void this.createType(kind)] as [string, () => void]), [localize('floorPlan.openObjects', "Open Object Types"), () => this.openPart('objects')]]);
		step(false,
			localize('empty.place', "Members: Generate from Grid puts columns on every intersection, beams on every grid segment and slabs in every bay of this story; or draw them with Column, Beam, Wall, Slab and Polygon Slab in the toolbar."),
			[[localize('empty.generate', "Generate from Grid"), () => this.generateFromGrid()], [localize('empty.fill', "Fill a Window..."), () => this.setTool('fill')]]);
	}

	/** Columns, beams and slabs on the whole grid of this story, as one undoable edit. */
	private generateFromGrid(): void {
		const story = this.story;
		if (!story) {
			return;
		}
		let done: Extract<BulkResult, { ok: true }> | undefined;
		const ids: IMemberRef[] = [];
		const steps: IActionStep[] = [];
		for (const kind of ['columns', 'beams', 'slabs'] as const) {
			const tool = FILL_TOOL[kind];
			const type = this.types.get(tool) ?? this.typesOfKinds(TOOL_KINDS[tool])[0]?.[0];
			if (!type) {
				this.setNotice(localize('empty.needTypes', "Make a {0} type first (New {0} Type...).", tool));
				return;
			}
			const result = fill(done?.layout ?? parse(this.planModel), kind, type, story);
			if (!result.ok) {
				this.setNotice(result.error);
				return;
			}
			done = result;
			ids.push(...result.ids);
			steps.push({ action: 'members.fill', params: { kind, type, story } });
		}
		this.bulkAction({ ...done!, ids, placed: ids.length, skipped: 0 }, steps, undefined, false,
			localize('empty.generated', "Generated {0} members on this story from the grid. Copy them up with Copy to Stories or Typical Floors.", ids.length));
	}

	private schedulePreview(): void {
		if (!this.previewFrame.value && this.frame) {
			const handle = getWindow(this.frame.element).requestAnimationFrame(() => {
				this.previewFrame.clear();
				this.renderPreview();
				this.updateStatus();
			});
			this.previewFrame.value = { dispose: () => getWindow(this.frame.element).cancelAnimationFrame(handle) };
		}
	}

	/** Snap marker, rubber band, bay or member under the mouse for the active tool. */
	private renderPreview(): void {
		const editor = this.editor;
		if (!editor) {
			return;
		}
		const entities: CadEntitySpec[] = [];
		const [layer, deleteLayer] = PREVIEW_LAYERS.map(l => l.name);
		const units = editor.unitsPerPixel();
		const marker = (p: CadPoint) => entities.push(squareMarker(p, MARKER_PIXELS * units, layer));
		const point = this.hover;
		this.hoverSnap = undefined;
		if (this.chainStart) {
			marker(this.chainStart.point);
		}
		if (point && this.underlayPick) {
			// An underlay gesture: the snap under the mouse and the line from its first point.
			const snap = this.hoverSnap = this.snapUnderlay(point);
			entities.push(...snapMarker(snap, MARKER_PIXELS * units, layer));
			const first = this.underlayPick.points[0];
			if (first) {
				marker(first);
				entities.push({ kind: 'line', layer, start: first, end: snap.point });
			}
		} else if (point && this.tool !== 'select') {
			if (this.tool === 'delete') {
				const shape = this.plan && pickMember(this.plan.members, point, PICK_PIXELS * units);
				if (shape) {
					entities.push(...outlineEntities(shape, deleteLayer));
				}
			} else if (this.tool === 'move' || this.tool === 'rotate') {
				const picked = this.picked;
				const base = picked && basePoint(parse(this.planModel), picked.group, picked.id);
				if (this.tool === 'move' && picked && base) {
					// The picked member drawn where it would land, and the move as a rubber band.
					const target = this.snapFree(point);
					entities.push(...outlineEntities(shifted(picked, target[0] - base[0], target[1] - base[1]), layer));
					entities.push({ kind: 'line', layer, start: base, end: target });
					marker(target);
				} else {
					const shape = this.plan && pickMember(this.plan.members, point, PICK_PIXELS * units);
					if (shape && shape.group !== 'footings' && (this.tool === 'move' || shape.group === 'columns')) {
						entities.push(...outlineEntities(shape, layer));
					}
				}
			} else if (this.tool === 'polygonSlab') {
				const corner = this.snapFree(point);
				const points = [...this.polygon, corner];
				this.polygon.forEach(marker);
				marker(corner);
				if (points.length >= 2) {
					entities.push({ kind: 'polyline', layer, points, closed: points.length >= 3 });
				}

			} else if (this.tool === 'slab') {
				const bay = bayAt(parse(this.planModel), point);
				if (bay) {
					entities.push({ kind: 'polyline', layer, closed: true, points: bay.corners });
				}
			} else if (this.tool === 'beam' || this.tool === 'wall') {
				// AutoCAD's object snap markers: where the end lands, before the click.
				const snap = this.hoverSnap = this.snapEnd(point);
				entities.push(...snapMarker(snap, MARKER_PIXELS * units, layer));
				if (this.chainStart) {
					entities.push({ kind: 'line', layer, start: this.chainStart.point, end: snap.point });
				}
			} else {
				const node = this.snap(point);
				if (node) {
					marker(node.point);
				}
			}
		}
		// The window or lasso being dragged: solid for a window (members inside), dashed for a crossing one.
		const drag = this.drag;
		if (drag?.current) {
			const isLasso = this.isLassoEnabled() && !!drag.points && isFreehandLasso(drag.points);
			if (isLasso) {
				const mode = drag.lassoModeOverride ?? lassoMode(drag.points!);
				const layer = mode === 'window' ? PREVIEW_LAYERS[3].name : PREVIEW_LAYERS[4].name;
				entities.push({
					kind: 'polyline',
					layer,
					closed: mode !== 'fence',
					points: [...drag.points!, drag.current],
					linetypeScale: mode !== 'window' ? WINDOW_DASH_PIXELS * units : undefined,
				});
			} else {
				const crossing = this.tool === 'select' && windowMode(drag.start, drag.current) === 'crossing';
				const { min, max } = rectOf(drag.start, drag.current);
				entities.push({
					kind: 'polyline', layer: crossing ? PREVIEW_LAYERS[4].name : PREVIEW_LAYERS[3].name, closed: true,
					points: [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]],
					linetypeScale: crossing ? WINDOW_DASH_PIXELS * units : undefined,
				});
			}
		}
		// Ctrl+V: the copied members where they would land.
		const clipboard = this.clipboard;
		if (this.pasting && clipboard && point) {
			const target = this.snapFree(point);
			const [dx, dy] = [target[0] - clipboard.data.base[0], target[1] - clipboard.data.base[1]];
			for (const shape of clipboard.shapes) {
				entities.push(...outlineEntities(shifted(shape, dx, dy), layer));
			}
			marker(target);
		}
		const selected = this.picked ? [this.picked] : (this.plan?.members ?? []).filter(m => this.selected.some(r => sameMember(r, m)));
		for (const shape of selected) {
			entities.push(...outlineEntities(shape, PREVIEW_LAYERS[2].name));
		}

		editor.setPreview(forCanvas({ layers: PREVIEW_LAYERS, entities }, this.lightCanvas));
	}

	// ───────────────────────────── status line ─────────────────────────────

	private setNotice(text: string): void {
		const write = this.pendingWrite;
		if (write && text && write.after === this.planModel?.getAlternativeVersionId()) {
			// The notice of an edit names it for Undo and Redo.
			this.pendingWrite = undefined;
			this.undoStack.push({ file: 'plan', before: write.before, after: write.after, label: text.replace(/\.$/, '') });
			this.redoStack = [];
			this.updateToolbar();
		}
		this.notice = text;
		this.updateStatus();
	}

	/** One line: what to do now (or what just happened), the story's counts and the cursor position. */
	private updateStatus(): void {
		const frame = this.frame;
		if (!frame) {
			return;
		}
		const state = this.layoutState;
		if (state === 'placeholder') {
			// The placeholder of projects made before the floor plan owned the layout.
			frame.setStatus({
				text: localize('floorPlan.empty', "This project has no floor plan yet. Creating it takes over the grids, stories and members of an older building model."),
				link: { label: localize('floorPlan.create', "Create Floor Plan"), run: () => void this.createFloorPlan() },
			});
			return;
		}
		if (state === 'invalid') {
			frame.setStatus({ severity: 'error', text: localize('floorPlan.invalidModel', "floor-plan.json is not a valid floor plan; open it as text to fix it. The plan cannot be edited until then.") });
			return;
		}
		const plan = this.plan;
		const parts: string[] = [];
		const hint = TOOLS.find(t => t.tool === this.tool)?.hint;
		const lead = this.notice ?? (hint || (this.planModel && this.storyIds.length === 0 ? localize('floorPlan.noStories', "The floor plan has no stories yet.") : undefined));
		if (lead) {
			parts.push(lead);
		}
		const summary = selectionSummary(this.selected);
		if (summary) {
			parts.push(summary);
		}
		if (plan) {
			// Scoped: what this story's plan shows (columns and walls rising to it), by kind, as edited now.
			const kinds = countByGroup(plan.members).map(([group, n]) => groupCount(group, n)).join(', ');
			parts.push(kinds ? localize('floorPlan.countByKind', "On this story's plan: {0}", kinds) : localize('floorPlan.countNone', "No members on this story's plan"));
		}
		const problems = (plan?.problems.length ?? 0) + (this.underlayProblem ? 1 : 0);
		if (problems) {
			parts.push(this.underlayProblem && !plan?.problems.length ? this.underlayProblem : localize('floorPlan.problems', "{0} member(s) could not be drawn", plan?.problems.length ?? 0));
		}
		const warnings = plan?.warnings.length ?? 0;
		if (warnings) {
			parts.push(warnings === 1 ? plan!.warnings[0] : localize('floorPlan.warnings', "{0} warnings on this story", warnings));
		}
		const snap = this.hoverSnap;
		if (snap && (this.tool === 'beam' || this.tool === 'wall')) {
			const start = this.chainStart?.point;
			const [dx, dy] = start ? [snap.point[0] - start[0], snap.point[1] - start[1]] : [0, 0];
			parts.push(start && (dx || dy)
				? localize('floorPlan.snapLength', "{0}: {1} mm at {2}°", this.snapLabel(snap), Math.round(Math.hypot(dx, dy)), Math.round(Math.atan2(dy, dx) * 180 / Math.PI))
				: this.snapLabel(snap));
		} else if (this.hover) {
			parts.push(isConverted('mm')
				? localize('floorPlan.cursorUs', "x {0}, y {1}", feetInches(this.hover[0]), feetInches(this.hover[1]))
				: localize('floorPlan.cursor', "x {0}, y {1} mm", Math.round(this.hover[0]), Math.round(this.hover[1])));
		}
		const noTypes = !!this.placementTool && this.typeIds.length === 0;
		const story = (this.input as FloorPlanEditorInput | undefined)?.story;
		const layout = parse(this.planModel);
		const family = story ? familyOf(layout, story) : [];
		const differs = family.length > 1 && !inSync(layout, family);
		if (family.length > 1) {
			const master = storiesOf(layout).find(s => s.id === family[0])?.name ?? family[0];
			parts.splice(lead ? 1 : 0, 0, differs
				? localize('floorPlan.familyOutOfSync', "Typical floor {0}: its {1} stories differ", master, family.length)
				: localize('floorPlan.familyStatus', "Typical floor {0}: edits repeat on all {1} stories", master, family.length));
		}
		frame.setStatus({
			text: parts.join('  ·  '),
			severity: problems || differs || warnings ? 'warning' : undefined,
			link: differs && story ? { label: localize('floorPlan.copyTypical', "Copy the typical floor to them"), run: () => this.syncFamily(story) }
				: noTypes ? { label: localize('floorPlan.openObjects', "Open Object Types"), run: () => this.openPart('objects') }
				: plan?.fixes?.length === 1 && this.layoutState === 'ok' ? { label: plan.fixes[0].label, run: () => this.splitSlabAlong(plan.fixes![0]) }
				: problems || warnings ? { label: localize('floorPlan.showProblems', "Details"), run: () => this.frame.setPropertiesVisible(true) }
					: undefined,
		});
	}

	// ───────────────────────────── properties panel ─────────────────────────────

	private documents(): IProjectDocuments {
		return {
			floorPlan: parse(this.planModel),
			floorPlanText: this.planModel?.getValue(),
			objects: parse(this.objects),
			materials: parse(this.materials),
			bim: parse(this.bim),
		};
	}

	/**
	 * Focus the properties panel (AutoCAD PROPERTIES / PR / Ctrl+1).
	 */
	public focusProperties(): void {
		if (!this.frame?.properties) {
			return;
		}
		this.frame.setPropertiesVisible(true);
		const findFocusable = (el: HTMLElement): HTMLElement | undefined => {
			const tag = el.tagName.toLowerCase();
			if (tag === 'input' || tag === 'select' || tag === 'button') {
				return el;
			}
			for (let i = 0; i < el.children.length; i++) {
				const child = el.children[i];
				if (isHTMLElement(child)) {
					const found = findFocusable(child);
					if (found) {
						return found;
					}
				}
			}
			return undefined;
		};
		const focusable = findFocusable(this.frame.properties);
		if (focusable) {
			focusable.focus();
		} else {
			this.frame.properties.tabIndex = -1;
			this.frame.properties.focus();
		}
	}

	/**
	 * The selected member's properties, with what this editor can change about it (type, rotation,
	 * position); with nothing selected, the story's.
	 */
	private renderProperties(): void {
		const panel = this.frame?.properties;
		if (!panel) {
			return;
		}
		this.propertiesDisposables.clear();
		clearNode(panel);
		if (!this.planModel) {
			return;
		}
		const draftIds = this.editor?.selection.get() ?? [];
		const hasStructural = !!this.picked || this.selected.length > 0;
		if (draftIds.length > 0 && !hasStructural && this.editor) {
			this.draftProperties.render(panel, this.propertiesDisposables, this.editor, draftIds);
			return;
		}
		const docs = this.documents();
		const input = this.input as FloorPlanEditorInput | undefined;
		if (!this.picked && this.selected.length > 1) {
			this.renderSelectionEdits(panel);
			this.renderLoads(panel);
			return;
		}
		const selected: ModelSelection | undefined = this.picked ? { kind: 'member', group: this.picked.group, id: this.picked.id } : this.selectionService.selection;
		const sheet = selected && propertySheet(selected, docs);
		const run = (action: PropertyAction, objectType?: string) => {
			const root = dirname(dirname(this.resource!));
			switch (action) {
				case 'editGrids': this.openGrids(); break;
				case 'editObjectType': void openOwner(objectType ? { kind: 'objectType', id: objectType } : undefined, 'objects', root, this.editorService); break;
			}
		};
		if (sheet && selected) {
			renderPropertySheet(panel, sheet, this.propertiesDisposables, action => run(action, sheet.objectType), ['showInFloorPlan']);
			if (selected.kind === 'member' && this.layoutState === 'ok') {
				this.renderMemberEdits(panel, selected);
			}
		} else {
			const story = input?.story;
			const storySheet = story ? propertySheet({ kind: 'story', id: story }, docs) : undefined;
			if (storySheet) {
				renderPropertySheet(panel, storySheet, this.propertiesDisposables, action => run(action), ['showInFloorPlan']);
			}
			const underlay = this.underlayOf(docs.floorPlan, story);
			if (underlay) {
				append(panel, $('.sa-props-section', undefined, localize('floorPlan.underlaySection', "Underlay")));
				appendPropertyRow(panel, localize('floorPlan.underlayFile', "File"), String(underlay.file));
				appendPropertyRow(panel, localize('floorPlan.underlayShown', "Shown"), this.underlayVisible(underlay) ? localize('yes', "Yes") : localize('no', "No"));
				const placement = placementOf(underlay);
				if (isPdf(underlay.file)) {
					const page = typeof underlay.page === 'number' ? underlay.page : 1;
					appendPropertyRow(panel, localize('floorPlan.underlayPageRow', "Page"), this.underlayPages > 1 ? localize('floorPlan.pageOf', "{0} of {1}", page, this.underlayPages) : String(page));
				}
				appendPropertyRow(panel, localize('floorPlan.underlayScale', "Scale"), isPdf(underlay.file) ? localize('floorPlan.underlayRatio', "1:{0}", Math.round(placement.scale * 1000) / 1000) : String(placement.scale));
				appendPropertyRow(panel, localize('floorPlan.underlayRotation', "Rotation"), `${Math.round(placement.rotation * 100) / 100}°`);
				appendPropertyRow(panel, localize('floorPlan.underlayOrigin', "Origin"), localize('floorPlan.underlayAt', "{0}, {1} mm", Math.round(placement.offset[0]), Math.round(placement.offset[1])));
				appendPropertyRow(panel, localize('floorPlan.underlayLocked', "Locked"), underlay.locked === true ? localize('yes', "Yes") : localize('no', "No"));
				if (isPointCloud(underlay.file) && story) {
					this.renderCloudSliceInputs(panel, story, underlay);
				}
			}
			appendPropertyNote(panel, localize('floorPlan.selectHint', "Select a member in the plan to see and change its properties."));
		}
		this.renderLoads(panel);
		const problems = [...(this.plan?.problems ?? []), ...(this.underlayProblem ? [this.underlayProblem] : [])];
		if (problems.length) {
			appendPropertyHeading(panel, localize('floorPlan.problemsHeading', "Problems"));
			for (const problem of problems) {
				appendPropertyNote(panel, problem);
			}
		}
		if (this.plan?.warnings.length) {
			appendPropertyHeading(panel, localize('floorPlan.warningsHeading', "Warnings"));
			for (const warning of this.plan.warnings) {
				appendPropertyNote(panel, warning);
			}
			const fixes = this.plan.fixes ?? [];
			if (fixes.length && this.layoutState === 'ok') {
				const links = append(panel, $('.sa-props-links'));
				for (const fix of fixes) {
					propertyLink(links, fix.label, () => this.splitSlabAlong(fix), this.propertiesDisposables);
				}
			}
		}
		if (this.plotCheck?.plot) {
			appendPropertyHeading(panel, localize('floorPlan.plotHeading', "Plot"));
			appendPropertyNote(panel, this.plotCheck.envelope
				? localize('floorPlan.plotNote', "The plot (grey) and the buildable envelope inside its setbacks (dashed) come from the site in 01 Soil Report.")
				: localize('floorPlan.plotNoEnvelope', "The plot (grey) comes from the site in 01 Soil Report; its setbacks leave no buildable area."));
			propertyLink(append(panel, $('.sa-props-links')), localize('floorPlan.editPlot', "Edit the Plot in 01 Soil Report"), () => this.openPart('soil'), this.propertiesDisposables);
		}
	}

	/**
	 * The stiffness modifiers and design overwrites of the selected members (their own values over
	 * their object type's and the code's), each change one undoable edit of the floor plan.
	 */
	private renderModifierGroups(panel: HTMLElement, refs: readonly IModifierMemberRef[]): void {
		const layout = parse(this.planModel);
		const objects = parse(this.objects);
		const targets = memberTargets(layout, objects, parse(this.materials), refs);
		if (!targets.length) {
			return;
		}
		const code = readCodeStiffness(parse(this.settings), undefined);
		renderModifiers(panel, modifiersView('member', targets, code), this.propertiesDisposables, {
			contextViewService: this.contextViewService,
			editable: this.layoutState === 'ok',
			// Through the shared actions (#280): the panel's own edit is worked out first (a
			// refusal reads as before), the engine then makes it with the typical floor's twins.
			apply: (group, key, value) => {
				const result = setMembersField(parse(this.planModel), refs, objects, group, key, value);
				const ids = result.ok ? result.ids.map(r => r.id) : [];
				this.bulkAction(result, [{ action: 'member.fields.set', params: { ids, group, key, value: value ?? null } }], undefined, false,
					result.ok ? editNotice(group, key, result.ids.length) : undefined);
			},
			reset: group => {
				const result = resetMembersGroup(parse(this.planModel), refs, objects, group);
				const ids = result.ok ? result.ids.map(r => r.id) : [];
				this.bulkAction(result, [{ action: 'member.fields.reset', params: { ids, group } }], undefined, false,
					result.ok ? editNotice(group, undefined, result.ids.length) : undefined);
			},
		});
	}

	/** Line Load... and Point Load... for the selection, and the Loads list. */
	private renderLoads(panel: HTMLElement): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		this.loadsPanel.render(panel, this.propertiesDisposables, {
			layout: parse(this.planModel),
			objects: parse(this.objects),
			story: input?.story,
			selected: this.picked ? [this.picked] : this.selected,
			editable: this.layoutState === 'ok',
			notify: text => this.setNotice(text),
			edited: (label, write) => this.loadsEdited(label, write),
			rerender: () => this.renderProperties(),
			reveal: (member, story) => {
				if (input && input.story !== story) {
					void this.switchStory(story).then(() => {
						this.renderPlan();
						this.select([member]);
					});
					return;
				}
				this.select([member]);
			},
		});
	}

	/** The quick fix of a slab with a beam or wall across it: two slabs meeting on the member, one undoable edit. */
	private splitSlabAlong(fix: ISlabSplit): void {
		const result = splitSlab(parse(this.planModel), fix.slab, fix.member);
		this.planAction(result, { action: 'slab.split', params: { slab: fix.slab, along: fix.member } }, this.story, id => {
			this.setNotice(localize('floorPlan.slabSplit', "{0}: {1} and {2} now.", fix.label, fix.slab, id));
		});
	}

	/** Type, rotation and position of the selected member, changed as undoable edits. */
	private renderMemberEdits(panel: HTMLElement, member: Extract<ModelSelection, { kind: 'member' }>): void {
		const layout = parse(this.planModel);
		const list = isObject(layout) && Array.isArray(layout[member.group]) ? (layout[member.group] as unknown[]).filter(isObject) : [];
		const current = list.find(m => m.id === member.id);
		if (!current) {
			return;
		}
		const store = this.propertiesDisposables;
		if (member.group === 'footings') {
			// Shown on the plan for reference; 9 Substructure places and edits them.
			appendPropertyNote(panel, footingsOwnedMessage());
			propertyLink(append(panel, $('.sa-props-links')), localize('floorPlan.editInSubstructure', "Edit in 9 Substructure"), () => this.openPart('substructure'), store);
			return;
		}
		const objects = parse(this.objects);
		const wallType = isObject(objects) && Array.isArray(objects.objects) ? objects.objects.filter(isObject).find(o => o.id === current.type) : undefined;
		if (member.group === 'walls' && wallType?.structural === false) {
			// One way to enter a brick partition: as this wall or as a line load, never both.
			appendPropertyNote(panel, localize('floorPlan.partitionNote', "A partition (non-structural, drawn dashed): the analysis puts its weight over the full story height on the beam under it. Do not also give that beam a wall Line Load, or the wall counts twice; for a wall with openings, a Line Load (wall type × height − openings) is the better way."));
		}
		append(panel, $('.sa-props-section', undefined, localize('floorPlan.editSection', "Change")));
		const tool = (Object.keys(TOOL_GROUP) as PlacementTool[]).find(t => TOOL_GROUP[t] === member.group);
		const types = tool ? this.typesOfKinds(TOOL_KINDS[tool]) : [];
		if (types.length) {
			const cell = $('.floor-plan-prop-control');
			const picker = store.add(new SelectBox(types.map(([, name]) => ({ text: name })), Math.max(0, types.findIndex(([id]) => id === current.type)), this.contextViewService, defaultSelectBoxStyles, { ariaLabel: localize('floorPlan.memberTypeAria', "Object type of {0}", member.id) }));
			picker.render(cell);
			store.add(picker.onDidSelect(({ index }) => {
				const type = types[index]?.[0];
				if (type && type !== current.type) {
					const changed = () => this.setNotice(localize('floorPlan.typeChanged', "{0} is a {1} now.", member.id, type));
					if (member.group === 'footings') {
						this.setNotice(footingsOwnedMessage());
						return;
					}
					void this.memberAction([{ action: 'member.set', params: { ids: [member.id], type } }], this.storyOfMember(member), () => {
						const result = changeMemberType(parse(this.planModel), member.group, member.id, type);
						if (!result.ok) {
							this.setNotice(result.error);
						} else if (this.writeEdit(result.layout, this.storyOfMember(member))) {
							changed();
						}
					}).then(outcome => outcome && changed());
				}
			}));
			appendPropertyRow(panel, localize('floorPlan.memberType', "Type"), cell).classList.add('editable');
		}
		const input = (label: string, value: string, placeholder: string, onLeave: boolean, apply: (text: string) => void) => {
			const cell = $('.floor-plan-prop-control');
			const box = store.add(new InputBox(cell, this.contextViewService, { inputBoxStyles: defaultInputBoxStyles, placeholder, ariaLabel: `${label} ${member.id}` }));
			box.value = value;
			if (onLeave) {
				store.add(applyPropertyOnCommit(box.inputElement, apply));
			} else {
				store.add(addDisposableListener(box.inputElement, EventType.KEY_DOWN, e => {
					if (e.key === 'Enter') {
						e.preventDefault();
						e.stopPropagation();
						apply(box.value);
					}
				}));
			}
			appendPropertyRow(panel, label, cell).classList.add('editable');
		};
		if (member.group === 'columns') {
			input(localize('floorPlan.rotation', "Rotation (°)"), String(this.rotationOf(member)), localize('floorPlan.angleHint', "Angle in degrees"), true, text => this.rotateTo(parseAngle(text), member));
		}
		input(localize('floorPlan.moveBy', "Move by (mm)"), '', localize('floorPlan.displacementHint', "Δx, Δy in mm, e.g. 150, 0"), false, text => {
			const delta = parseDisplacement(text);
			if (delta) {
				this.moveBy(delta, member);
			} else {
				this.setNotice(localize('floorPlan.badDisplacement', "Type the displacement as two numbers in mm, e.g. 150, -200."));
			}
		});
		this.renderCopyInput(panel);
		appendPropertyNote(panel, localize('floorPlan.editNote', "Press Enter, or leave a changed value, to apply it (Move by and Copy by apply on Enter). Each change is one undoable edit."));
		this.renderModifierGroups(panel, [{ group: member.group, id: member.id }]);
		const links = append(panel, $('.sa-props-links'));
		this.renderBulkLinks(links);
		propertyLink(links, localize('floorPlan.deleteMember', "Delete {0}", member.id), () => this.deleteMember(member.group, member.id), store);
	}

	/**
	 * A text box in the properties panel that runs `apply` on Enter and, for a value (`onLeave`),
	 * also when it is left changed; an action field (Copy by) runs on Enter only.
	 */
	private propertyInput(panel: HTMLElement, label: string, value: string, placeholder: string, apply: (text: string) => void, onLeave = true): void {
		const store = this.propertiesDisposables;
		const cell = $('.floor-plan-prop-control');
		const box = store.add(new InputBox(cell, this.contextViewService, { inputBoxStyles: defaultInputBoxStyles, placeholder, ariaLabel: label }));
		box.value = value;
		if (onLeave) {
			store.add(applyPropertyOnCommit(box.inputElement, apply));
		} else {
			store.add(addDisposableListener(box.inputElement, EventType.KEY_DOWN, e => {
				if (e.key === 'Enter') {
					e.preventDefault();
					e.stopPropagation();
					apply(box.value);
				}
			}));
		}
		appendPropertyRow(panel, label, cell).classList.add('editable');
	}

	/**
	 * W4C-12: the cut height above the story's floor and the slice thickness of a point cloud
	 * underlay (mm), each one undoable edit of the underlay; the slice is read again on the change.
	 */
	private renderCloudSliceInputs(panel: HTMLElement, story: string, underlay: { readonly [key: string]: unknown }): void {
		const floor = storyFloor(storiesOf(parse(this.planModel)), story);
		const field = (key: 'cutHeight' | 'sliceThickness', label: string, fallback: number, min: number) => {
			const current = typeof underlay[key] === 'number' ? underlay[key] as number : fallback;
			this.propertyInput(panel, label, String(current), String(fallback), text => {
				const value = Number(text.trim());
				if (!text.trim() || !Number.isFinite(value) || value < min) {
					this.setNotice(localize('floorPlan.badCloudSlice', "Type a number in mm (at least {0}).", min));
					return;
				}
				this.changeUnderlay(story, u => ({ ...u, [key]: value }));
			});
		};
		field('cutHeight', localize('floorPlan.cloudCut', "Cut height above floor (mm)"), DEFAULT_CLOUD_CUT, -100000);
		field('sliceThickness', localize('floorPlan.cloudThickness', "Slice thickness (mm)"), DEFAULT_CLOUD_THICKNESS, 1);
		const cut = floor + (typeof underlay.cutHeight === 'number' ? underlay.cutHeight : DEFAULT_CLOUD_CUT);
		appendPropertyNote(panel, localize('floorPlan.cloudCutNote', "The scan is cut at +{0} mm: the story's floor (+{1}, the level of the story below) plus the cut height. Each story has its own underlay: attach the scan on each story to trace it there.", cut, floor));
	}

	/** "Copy by (mm)": dx, dy and how many copies (an array). */
	private renderCopyInput(panel: HTMLElement): void {
		this.propertyInput(panel, localize('floorPlan.copyBy', "Copy by (mm), times"), '', localize('floorPlan.copyHint', "Δx, Δy [, n], e.g. 6000, 0, 3"), text => {
			const match = /^\s*@?\s*(?<dx>[-+]?[\d.]+)\s*[,;\s]\s*(?<dy>[-+]?[\d.]+)(?:\s*[,;\s]\s*(?<n>\d+))?\s*$/.exec(text);
			if (match?.groups) {
				this.runCommand({ kind: 'copy', delta: [Number(match.groups.dx), Number(match.groups.dy)], times: match.groups.n ? Number(match.groups.n) : 1 });
			} else {
				this.setNotice(localize('floorPlan.badCopy', "Type the copy distance as two numbers in mm and, for an array, how many copies, e.g. 6000, 0, 3."));
			}
		}, false);
	}

	/** Mirror and Copy to Stories links for the selection. */
	private renderBulkLinks(links: HTMLElement): void {
		const store = this.propertiesDisposables;
		propertyLink(links, localize('floorPlan.mirrorLink', "Mirror..."), () => void this.pickMirror(), store);
		propertyLink(links, localize('floorPlan.copyToStoriesLink', "Copy to Stories..."), () => void this.pickCopyToStories(), store);
	}

	/**
	 * The properties of a multi-selection: how many of each kind, the object type per kind (a
	 * change applies to all of that kind), the rotation of columns and footings, and the bulk edits.
	 */
	private renderSelectionEdits(panel: HTMLElement): void {
		const layout = parse(this.planModel);
		const refs = this.selected;
		const store = this.propertiesDisposables;
		const common = commonFields(layout, refs);
		appendPropertyHeading(panel, selectionSummary(refs));
		const editable = this.layoutState === 'ok';
		for (const [group, count] of countByGroup(refs)) {
			const tool = (Object.keys(TOOL_GROUP) as PlacementTool[]).find(t => TOOL_GROUP[t] === group);
			const types = tool ? this.typesOfKinds(TOOL_KINDS[tool]) : [];
			const current = common.types.get(group);
			const label = localize('floorPlan.groupType', "Type of {0}", GROUP_LABEL[group]);
			if (!editable || !types.length || group === 'footings') {
				appendPropertyRow(panel, label, current ?? localize('floorPlan.various', "(various)"));
				continue;
			}
			const options = [...(current ? [] : [{ text: localize('floorPlan.variousTypes', "(various: choose one for all {0})", count) }]), ...types.map(([, name]) => ({ text: name }))];
			const offset = current ? 0 : 1;
			const cell = $('.floor-plan-prop-control');
			const picker = store.add(new SelectBox(options, current ? Math.max(0, types.findIndex(([id]) => id === current)) : 0, this.contextViewService, defaultSelectBoxStyles, { ariaLabel: label }));
			picker.render(cell);
			store.add(picker.onDidSelect(({ index }) => {
				const type = types[index - offset]?.[0];
				if (type && type !== current) {
					const result = setMembersType(parse(this.planModel), this.selected.filter(r => r.group === group), type);
					const local: BulkResult = result.ok ? { ok: true, layout: result.layout, ids: result.changed, placed: 0, skipped: result.skipped.length } : result;
					const changed = result.ok ? result.changed.map(r => r.id) : [];
					this.bulkAction(local, [{ action: 'member.set', params: { ids: changed, type } }], undefined, false, localize('floorPlan.typesChanged', "{0} {1} are {2} now.", count, GROUP_LABEL[group], type));
				}
			}));
			appendPropertyRow(panel, label, cell).classList.add('editable');
		}
		if (!editable) {
			return;
		}
		if (common.rotatable) {
			this.propertyInput(panel, localize('floorPlan.rotation', "Rotation (°)"), common.rotation === undefined ? '' : String(common.rotation), localize('floorPlan.angleAll', "Angle in degrees, for all"), text => this.runCommand({ kind: 'rotate', degrees: parseAngle(text), absolute: true }));
		}
		this.propertyInput(panel, localize('floorPlan.moveBy', "Move by (mm)"), '', localize('floorPlan.displacementHint', "Δx, Δy in mm, e.g. 150, 0"), text => {
			const delta = parseDisplacement(text);
			if (delta) {
				this.runCommand({ kind: 'move', delta });
			} else {
				this.setNotice(localize('floorPlan.badDisplacement', "Type the displacement as two numbers in mm, e.g. 150, -200."));
			}
		}, false);
		this.renderCopyInput(panel);
		this.renderModifierGroups(panel, refs);
		appendPropertyNote(panel, localize('floorPlan.bulkNote', "Press Enter, or leave a changed value, to apply it (Move by and Copy by apply on Enter); each change is one undoable edit of all {0} members. Moved members keep their nearest grid point plus an offset.", refs.length));
		const links = append(panel, $('.sa-props-links'));
		this.renderBulkLinks(links);
		propertyLink(links, localize('floorPlan.deleteSelected', "Delete {0} Members", refs.length), () => this.runCommand({ kind: 'delete' }), store);
	}

	/** Writes the first floor plan: the layout of an older `bim.json`, or the default grid. */
	private async createFloorPlan(): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (!input) {
			return;
		}
		let legacy: string | undefined;
		try {
			legacy = (await this.fileService.readFile(siblingPartFile(input.resource, 'bim'))).value.toString();
		} catch {
			legacy = undefined;
		}
		if (this.input === input) {
			this.fitPending = true;
			this.write(newFloorPlan(legacy));
		}
	}

	/**
	 * Grid Systems: adds a rotated orthogonal grid, a radial grid or a single angled line (by two
	 * points, or a point and an angle) to the floor plan, then opens Grids & Stories, where every
	 * system's lines are edited. One flow: the type, then its numbers, then the plan draws it.
	 */
	async openGridSystems(): Promise<void> {
		type Kind = 'orthogonal' | 'radial' | 'twoPoints' | 'pointAngle' | 'edit';
		const items: (IQuickPickItem & { kind: Kind })[] = [
			{ kind: 'orthogonal', label: localize('gridSys.orthogonal', "Rotated Orthogonal Grid"), detail: localize('gridSys.orthogonalDetail', "X and Y lines at an angle about an origin (a skewed wing of the building).") },
			{ kind: 'radial', label: localize('gridSys.radial', "Radial Grid"), detail: localize('gridSys.radialDetail', "Rays at angles and rings at radii about a centre (a curved or circular plan).") },
			{ kind: 'twoPoints', label: localize('gridSys.twoPoints', "Angled Grid Line by Two Points"), detail: localize('gridSys.twoPointsDetail', "One grid line through two points of the plan.") },
			{ kind: 'pointAngle', label: localize('gridSys.pointAngle', "Angled Grid Line by Point and Angle"), detail: localize('gridSys.pointAngleDetail', "One grid line from a point at an angle.") },
			{ kind: 'edit', label: localize('gridSys.edit', "Edit Grid Systems..."), detail: localize('gridSys.editDetail', "Open Grids & Stories: every grid system, its type, origin, angle and lines.") },
		];
		const picked = await this.quickInputService.pick(items, { placeHolder: localize('gridSys.placeholder', "Add a grid system to the floor plan") });
		if (!picked) {
			return;
		}
		if (picked.kind === 'edit') {
			this.openGrids();
			return;
		}
		const numbers = async (prompt: string, value: string, count?: number): Promise<number[] | undefined> => {
			const text = await this.quickInputService.input({
				prompt,
				value,
				validateInput: async v => {
					const parts = v.split(',').map(p => Number(p.trim()));
					return parts.some(p => !Number.isFinite(p)) || (count !== undefined && parts.length !== count) || !v.trim()
						? (count === 2 ? localize('gridSys.twoNumbers', "Enter two numbers separated by a comma.") : localize('gridSys.numbers', "Enter numbers separated by commas."))
						: undefined;
				},
			});
			return text === undefined ? undefined : text.split(',').map(p => Number(p.trim()));
		};
		const origin = await numbers(picked.kind === 'radial' ? localize('gridSys.centre', "Centre X, Y (mm)") : picked.kind === 'orthogonal' ? localize('gridSys.origin', "Origin X, Y (mm): where the first X and Y lines cross") : localize('gridSys.start', "First point X, Y (mm)"), '0, 0', 2);
		if (!origin) {
			return;
		}
		const layout = parse(this.planModel) as Record<string, unknown>;
		const grids = (typeof layout.grids === 'object' && layout.grids !== null ? layout.grids : {}) as Record<string, unknown>;
		let system: Record<string, unknown> | undefined;
		const [originX, originY] = origin;
		if (picked.kind === 'orthogonal') {
			const angle = await numbers(localize('gridSys.angle', "Angle of the system's X axis (°, anticlockwise from X)"), '30', 1);
			const xs = angle && await numbers(localize('gridSys.xSpacings', "X bay spacings (mm)"), '6000, 6000');
			const ys = xs && await numbers(localize('gridSys.ySpacings', "Y bay spacings (mm)"), '5000, 5000');
			system = angle && xs && ys ? newGridSystem(grids, { kind: 'orthogonal', originX, originY, angle: angle[0], xSpacings: xs, ySpacings: ys }) : undefined;
		} else if (picked.kind === 'radial') {
			const rays = await numbers(localize('gridSys.rays', "Ray angles (°, anticlockwise from X)"), '0, 30, 60, 90');
			const rings = rays && await numbers(localize('gridSys.rings', "Ring radii (mm)"), '6000, 12000');
			system = rays && rings ? newGridSystem(grids, { kind: 'radial', originX, originY, rayAngles: rays, ringRadii: rings.filter(r => r > 0) }) : undefined;
		} else if (picked.kind === 'twoPoints') {
			const end = await numbers(localize('gridSys.end', "Second point X, Y (mm)"), `${originX + 10000}, ${originY + 10000}`, 2);
			system = end && (end[0] !== originX || end[1] !== originY) ? newGridSystem(grids, { kind: 'lines', originX, originY, x2: end[0], y2: end[1] }) : undefined;
		} else {
			const angle = await numbers(localize('gridSys.lineAngle', "Direction of the line (°, anticlockwise from X)"), '45', 1);
			system = angle ? newGridSystem(grids, { kind: 'lines', originX, originY, lineAngle: angle[0] }) : undefined;
		}
		if (!system) {
			return;
		}
		// The shared action (`grid.system.add`, #280): the engine checks the system and adds it,
		// as the terminal's `saengine grid system add` and the assistant do.
		const added = system;
		const done = () => {
			this.setNotice(localize('gridSys.added', "Grid system {0} added; edit its lines in Grids & Stories.", String(added.id)));
			this.openGrids();
		};
		const outcome = await this.memberAction([{ action: 'grid.system.add', params: added }], undefined, () => {
			const systems = Array.isArray(grids.systems) ? grids.systems : [];
			this.write({ ...layout, grids: { ...grids, systems: [...systems, added] } });
			done();
		});
		if (outcome) {
			done();
		}
	}

	/**
	 * The grids and stories form: beside the plan on a wide screen, so its edits show in the plan
	 * as they are made; in this group on a laptop, where a split squeezes both (N-F8).
	 */
	private openGrids(): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (input) {
			const wide = getWindow(this.getContainer()).innerWidth >= 1500;
			void this.editorService.openEditor({ resource: input.resource, options: { override: GRIDS_EDITOR_ID } }, wide ? SIDE_GROUP : ACTIVE_GROUP);
		}
	}

	// ───────────────────────────── underlays and export ─────────────────────────────

	/** The underlay of `story` in the floor plan, if it has one. */
	private underlayOf(layout: unknown, story: string | undefined): { readonly [key: string]: unknown } | undefined {
		const list = isObject(layout) && Array.isArray(layout.underlays) ? layout.underlays.filter(isObject) : [];
		return list.find(u => u.story === story);
	}

	/** Where Hide/Show Underlay keeps whether each story's underlay shows: view state, not the floor plan. */
	private underlayViewKey(underlay: { readonly [key: string]: unknown }): string {
		return `${this.resource?.toString()}|${String(underlay.story)}|${String(underlay.file)}`;
	}

	/** Whether `underlay` shows: as Hide/Show Underlay last set it here, else as the file says. */
	private underlayVisible(underlay: { readonly [key: string]: unknown }): boolean {
		const hidden = this.readHiddenUnderlays();
		const key = this.underlayViewKey(underlay);
		return hidden[key] !== undefined ? !hidden[key] : underlay.visible !== false;
	}

	private readHiddenUnderlays(): { [key: string]: boolean } {
		try {
			const value = JSON.parse(this.viewStorage.get(HIDDEN_UNDERLAYS_KEY, StorageScope.WORKSPACE, '{}'));
			return isObject(value) ? value as { [key: string]: boolean } : {};
		} catch {
			return {};
		}
	}

	/** Hides or shows the grid lines: a view setting per user, never an edit of the floor plan. */
	toggleGridLines(): void {
		this.showGridLines = !this.showGridLines;
		this.viewStorage.store(SHOW_GRID_LINES_KEY, this.showGridLines, StorageScope.PROFILE, StorageTarget.USER);
		this.updateToolbar();
		this.renderPlan();
	}

	/** Hides or shows the story's underlay: a view setting (kept for the workspace), never an edit of the floor plan. */
	private toggleUnderlay(): void {
		const story = (this.input as FloorPlanEditorInput | undefined)?.story;
		const underlay = this.underlayOf(parse(this.planModel), story);
		const input = this.input as FloorPlanEditorInput | undefined;
		if (underlay && input) {
			const hidden = this.readHiddenUnderlays();
			hidden[this.underlayViewKey(underlay)] = this.underlayVisible(underlay);
			this.viewStorage.store(HIDDEN_UNDERLAYS_KEY, JSON.stringify(hidden), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			void this.syncUnderlay(parse(this.planModel), input);
			this.updateToolbar();
			this.renderProperties();
		}
	}

	/** Picks a DXF/DWG/PDF underlay or point cloud and attaches it to the current story; files from elsewhere are copied into the project. */
	private async attachUnderlay(pointCloudOnly = false): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		const story = input?.story;
		if (!input || !story) {
			return;
		}
		const folder = dirname(input.resource);
		const picked = await this.fileDialogService.showOpenDialog({
			title: pointCloudOnly
				? localize('floorPlan.pickPointCloud', "Attach a Point Cloud (LAS, XYZ, PTS, LAZ, E57)")
				: localize('floorPlan.pickUnderlayOrScan', "Attach a Drawing or Point Cloud (DXF, DWG, PDF, LAS, XYZ, PTS, LAZ, E57)"),
			canSelectFiles: true,
			canSelectMany: false,
			filters: pointCloudOnly
				? [
					{ name: localize('floorPlan.cloudFiles', "Point clouds (LAS, XYZ, PTS, LAZ, E57)"), extensions: ['las', 'xyz', 'pts', 'laz', 'e57'] },
				]
				: [
					{ name: localize('floorPlan.cadFiles', "Drawings (DXF, DWG, PDF)"), extensions: ['dxf', 'dwg', 'pdf'] },
					// Alpha 9 L2: laser scans, shown as the slice at the story's cut with the lines traced through it.
					{ name: localize('floorPlan.cloudFiles', "Point clouds (LAS, XYZ, PTS, LAZ, E57)"), extensions: ['las', 'xyz', 'pts', 'laz', 'e57'] },
				],
			defaultUri: folder,
		});
		const source = picked?.[0];
		if (!source || this.input !== input) {
			return;
		}
		let file = relativePath(folder, source);
		if (!file || file.startsWith('..')) {
			// Keep the project self-contained: underlays live in 05 Floor Plan/Underlays.
			const underlays = joinPath(folder, 'Underlays');
			let target = joinPath(underlays, basename(source));
			for (let n = 2; await this.fileService.exists(target); n++) {
				target = joinPath(underlays, basename(source).replace(/(\.(?:dxf|dwg|pdf|las|laz|e57|xyz|pts))$/i, ` (${n})$1`));
			}
			await this.fileService.copy(source, target);
			file = relativePath(folder, target)!;
		}
		const selected = this.selected;
		let page = 1;
		let placement: object = {};
		let stated: number | undefined;
		if (isPointCloud(file)) {
			// Scans are usually in metres: start at 1000 mm per unit (Calibrate Underlay Scale fixes it).
			placement = { scale: DEFAULT_CLOUD_SCALE };
			this.zoomToUnderlay = true;
		}
		if (isPdf(file)) {
			const path = joinPath(folder, file).fsPath;
			// A PDF of several sheets: which page is this story's plan (its page count only, read
			// without converting a page: a dense set took a minute before the picker showed).
			this.setNotice(localize('floorPlan.pdfReading', "Reading {0}...", file));
			this.frame.showProgress();
			let pages = 1;
			try {
				const answer = await this.commandService.executeCommand<{ ok?: boolean; pages?: number }>(PDF_TO_DXF_COMMAND, { path, pagesOnly: true });
				pages = answer?.ok && typeof answer.pages === 'number' ? answer.pages : 1;
			} finally {
				this.frame.hideProgress();
			}
			this.underlayPages = pages;
			if (pages > 1) {
				page = await this.askUnderlayPage(pages, 1) ?? 1;
			}
			// The page's linework (converted once and cached), placed at the scale its text states
			// (else 1:100) with its centre on the grid's: near its size before calibrating.
			this.setNotice(localize('floorPlan.pdfConverting', "Reading the linework of page {0} of {1} (a dense drawing takes up to a minute)...", page, file));
			this.frame.showProgress();
			try {
				const answer = await this.commandService.executeCommand<{ ok?: boolean; size?: unknown; scale?: unknown }>(PDF_TO_DXF_COMMAND, { path, page });
				if (answer?.ok) {
					stated = typeof answer.scale === 'number' ? answer.scale : undefined;
					placement = placementFields(firstPdfPlacement(answer.size, stated, gridCentre(parse(this.planModel))));
				}
			} catch {
				// Shown at paper size; the underlay's own problem is reported when it loads.
			} finally {
				this.frame.hideProgress();
			}
			this.zoomToUnderlay = true;
		}
		this.changeUnderlay(story, () => ({ story, file, ...(page > 1 ? { page } : {}), ...placement }));
		// The dialog's Enter must not reach the plan: keep the selection, focus back on the plan.
		this.select(prune(selected, this.plan?.members ?? []));
		this.frame.element.focus();
		const name = storiesOf(parse(this.planModel)).find(s => s.id === story)?.name ?? story;
		this.setNotice(isPdf(file)
			? (stated
				? localize('floorPlan.pdfAttachedStated', "Attached {0} as the underlay of {1} at 1:{2}, the scale its text states, centred on the grid: Calibrate Underlay Scale in More Actions sets its scale from two points and a known length; Move, Rotate, Align and Lock Underlay are there too.", file, name, stated)
				: localize('floorPlan.pdfAttachedAssumed', "Attached {0} as the underlay of {1} at an assumed 1:100 (its text states no scale), centred on the grid: Calibrate Underlay Scale in More Actions sets its scale from two points and a known length; Move, Rotate, Align and Lock Underlay are there too.", file, name))
			: localize('floorPlan.underlayAttached', "Attached {0} as the underlay of {1}; Hide Underlay in the toolbar hides it, Remove Underlay in More Actions removes it.", file, name));
	}

	/** Replaces (or with `undefined` removes) the underlay of `story`. */
	private changeUnderlay(story: string | undefined, change: ((underlay: { readonly [key: string]: unknown }) => object) | undefined): void {
		const layout = parse(this.planModel);
		if (!story || !isObject(layout) || layout.schema !== FLOOR_PLAN_SCHEMA_ID) {
			return;
		}
		const list = Array.isArray(layout.underlays) ? layout.underlays.filter(isObject) : [];
		const current = list.find(u => u.story === story);
		const others = list.filter(u => u !== current);
		const next = change ? [...others, change(current ?? { story })] : others;
		this.write({ ...layout, underlays: next });
	}

	/** Loads the current story's underlay into the CAD editor when it changed. */
	private async syncUnderlay(layout: unknown, input: FloorPlanEditorInput): Promise<void> {
		const editor = this.editor;
		const underlay = this.underlayOf(layout, input.story);
		const shown = underlay && this.underlayVisible(underlay) ? underlay : undefined;
		// Alpha 9 L2: a point cloud's slice follows the story's floor (the level below its top) and its slice settings.
		const slice = shown && isPointCloud(shown.file) ? cloudSlice(shown, storyFloor(storiesOf(layout), input.story)) : undefined;
		const key = shown ? JSON.stringify([shown.file, shown.page, shown.dx, shown.dy, shown.scale, shown.rotation, slice]) : '';
		if (!editor || key === this.underlayKey) {
			return;
		}
		this.underlayKey = key;
		this.underlayProblem = undefined;
		this.underlaySegments = [];
		if (!shown) {
			await editor.setUnderlay(undefined);
			return;
		}
		const file = String(shown.file);
		let dxf: string;
		let segments: unknown;
		try {
			let source = joinPath(dirname(input.resource), file);
			if (isPdf(file)) {
				// A PDF page's vector linework as DXF (paper mm), with its lines for the object snaps.
				const page = typeof shown.page === 'number' ? shown.page : 1;
				const answer = await this.commandService.executeCommand<{ ok?: boolean; dxf?: string; pages?: number; vector?: boolean; segments?: unknown; warnings?: string[]; message?: string }>(PDF_TO_DXF_COMMAND, { path: source.fsPath, page });
				if (!answer?.ok || typeof answer.dxf !== 'string') {
					throw new Error(answer?.message ?? localize('floorPlan.pdfUnavailable', "PDF drawings cannot be read here."));
				}
				this.underlayPages = typeof answer.pages === 'number' ? answer.pages : 1;
				if (answer.vector === false) {
					throw new Error(answer.warnings?.[0] ?? localize('floorPlan.pdfNoVector', "the page has no vector linework"));
				}
				segments = answer.segments;
				source = URI.file(answer.dxf);
			} else if (slice) {
				// Alpha 9 L2: the scan's slice at the story's cut as DXF, with the lines traced through it for the snaps.
				const answer = await this.commandService.executeCommand<{ ok?: boolean; dxf?: string; segments?: unknown; points?: number; warnings?: string[]; code?: string; message?: string }>(POINT_CLOUD_TO_DXF_COMMAND, { path: source.fsPath, ...slice });
				if (!answer?.ok || typeof answer.dxf !== 'string') {
					throw new Error(answer?.message ?? localize('floorPlan.cloudUnavailable', "point clouds cannot be read here"));
				}
				if (answer.warnings?.length) {
					this.setNotice(answer.warnings[0]);
				}
				segments = answer.segments;
				source = URI.file(answer.dxf);
			} else if (/\.dwg$/i.test(file)) {
				// A DWG is shown through its DXF copy, converted (and cached) by the backend.
				const answer = await this.commandService.executeCommand<{ ok?: boolean; dxf?: string; code?: string; message?: string }>(DWG_TO_DXF_COMMAND, { path: source.fsPath });
				if (answer?.code === 'no-converter' && CommandsRegistry.getCommand(COMPONENTS_ADD_COMMAND)) {
					this.notificationService.prompt(Severity.Info,
						localize('floorPlan.noLibreDwg', "LibreDWG is not installed, so the DWG underlay {0} cannot be shown. The setup's DWG import component adds it; or save the drawing as DXF.", file),
						[{ label: localize('floorPlan.addLibreDwg', "Add Component..."), run: () => this.commandService.executeCommand(COMPONENTS_ADD_COMMAND, 'libredwg') }]);
				}
				if (!answer?.ok || typeof answer.dxf !== 'string') {
					throw new Error(answer?.message ?? localize('floorPlan.dwgUnavailable', "DWG drawings cannot be converted here."));
				}
				source = URI.file(answer.dxf);
			}
			dxf = (await this.fileService.readFile(source)).value.toString();
		} catch (error) {
			if (this.editor !== editor || this.underlayKey !== key) {
				return;
			}
			this.underlayProblem = /\.(dwg|pdf|las|laz|e57|xyz|pts)$/i.test(file) && error instanceof Error && error.message
				? localize('floorPlan.underlayDwgFailed', "The underlay {0} could not be read: {1}", file, error.message)
				: localize('floorPlan.underlayMissing', "The underlay {0} could not be read.", file);
			await editor.setUnderlay(undefined);
			this.updateStatus();
			this.renderProperties();
			return;
		}
		if (this.editor !== editor || this.underlayKey !== key) {
			return;
		}
		const num = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
		try {
			await editor.setUnderlay({ name: basename(URI.file(file)), dxf: withoutLayers(dxf, PLAN_ANNOTATION_LAYERS), offset: [num(shown.dx, 0), num(shown.dy, 0)], scale: num(shown.scale, 1), rotation: num(shown.rotation, 0) });
			this.underlaySegments = planSegments(placementOf(shown), segments);
			if (this.zoomToUnderlay) {
				this.zoomToUnderlay = false;
				editor.zoomExtents();
			}
			this.updateToolbar();
		} catch (error) {
			this.underlayProblem = localize('floorPlan.underlayFailed', "The underlay {0} could not be shown: {1}", file, String(error));
			this.updateStatus();
			this.renderProperties();
		}
	}

	/** Starts a gesture on the current story's underlay: its points are clicked on the plan. */
	private startUnderlayPick(kind: UnderlayPick): void {
		const underlay = this.underlayOf(parse(this.planModel), this.story);
		if (!underlay || underlay.locked === true) {
			this.setNotice(underlay ? localize('floorPlan.underlayIsLocked', "The underlay is locked: Unlock Underlay in More Actions first.") : localize('floorPlan.noUnderlayToPlace', "Attach an underlay first."));
			return;
		}
		this.resetGesture();
		this.setTool('select');
		this.underlayPick = { kind, points: [] };
		this.setNotice({
			calibrate: localize('floorPlan.calibrateFirst', "Calibrate: click the first point of a known length on the drawing (it snaps to the drawing's lines); Esc cancels."),
			move: localize('floorPlan.moveUnderlayFirst', "Move Underlay: click the base point on the drawing; Esc cancels."),
			rotate: localize('floorPlan.rotateUnderlayFirst', "Rotate Underlay: click the point to turn it about; Esc cancels."),
			align: localize('floorPlan.alignFirst', "Align Underlay: click the start of a line of the drawing that should run along the grid; Esc cancels."),
		}[kind]);
		this.schedulePreview();
	}

	/** A click of an underlay gesture: Rotate takes one point (then the angle), the others two. */
	private underlayClick(point: CadPoint): void {
		const pick = this.underlayPick;
		const underlay = this.underlayOf(parse(this.planModel), this.story);
		if (!pick || !underlay) {
			this.underlayPick = undefined;
			return;
		}
		if (pick.kind === 'rotate') {
			this.underlayPick = undefined;
			void this.askUnderlayRotation(point);
			return;
		}
		if (!pick.points.length) {
			pick.points.push(point);
			this.setNotice({
				calibrate: localize('floorPlan.calibrateSecond', "Calibrate: click the other end of the known length."),
				move: localize('floorPlan.moveUnderlaySecond', "Move Underlay: click where the base point goes (a grid intersection, say)."),
				align: localize('floorPlan.alignSecond', "Align Underlay: click the end of that line."),
			}[pick.kind]);
			this.schedulePreview();
			return;
		}
		const [first] = pick.points;
		this.underlayPick = undefined;
		const placement = placementOf(underlay);
		if (pick.kind === 'calibrate') {
			void this.askCalibration(placement, first, point);
		} else if (pick.kind === 'move') {
			this.setUnderlayPlacement(moved(placement, first, point), localize('floorPlan.underlayMoved', "Moved the underlay."));
		} else {
			const angle = alignAngle(first, point);
			this.setUnderlayPlacement(rotated(placement, first, angle), localize('floorPlan.underlayAligned', "Turned the underlay {0}° so the line runs along the grid.", Math.round(angle * 100) / 100));
		}
		this.schedulePreview();
	}

	/** Asks the true length between the two clicked points and scales the underlay to it. */
	private async askCalibration(placement: IUnderlayPlacement, a: CadPoint, b: CadPoint): Promise<void> {
		const measured = Math.hypot(b[0] - a[0], b[1] - a[1]);
		if (measured < 1e-6) {
			this.setNotice(localize('floorPlan.calibrateSame', "The two points are the same: click two different points."));
			return;
		}
		const value = await this.quickInputService.input({
			title: localize('floorPlan.calibrateTitle', "Calibrate Underlay Scale"),
			prompt: localize('floorPlan.calibratePrompt', "The true length between the two points in mm (now {0} mm on the plan). The first point stays where it is.", Math.round(measured * 100) / 100),
			value: String(Math.round(measured)),
			validateInput: async text => Number(text) > 0 ? undefined : localize('floorPlan.positiveLength', "A length in mm greater than 0."),
		});
		const known = Number(value);
		const next = value !== undefined && known > 0 ? calibrated(placement, a, b, known) : undefined;
		if (next) {
			this.setUnderlayPlacement(next, localize('floorPlan.underlayCalibrated', "Calibrated the underlay: {0} mm is now {1} mm (scale {2}).", Math.round(measured * 100) / 100, known, Math.round(next.scale * 10000) / 10000));
		}
		this.frame.element.focus();
	}

	private async askUnderlayRotation(base: CadPoint): Promise<void> {
		const value = await this.quickInputService.input({
			title: localize('floorPlan.rotateUnderlayTitle', "Rotate Underlay"),
			prompt: localize('floorPlan.rotateUnderlayPrompt', "The angle to turn the underlay about the clicked point, in degrees (counter-clockwise positive)."),
			validateInput: async text => text.trim() && Number.isFinite(Number(text)) ? undefined : localize('floorPlan.angleNumber', "An angle in degrees."),
		});
		const angle = Number(value);
		const underlay = this.underlayOf(parse(this.planModel), this.story);
		if (value !== undefined && Number.isFinite(angle) && angle && underlay) {
			this.setUnderlayPlacement(rotated(placementOf(underlay), base, angle), localize('floorPlan.underlayRotated', "Turned the underlay {0}°.", angle));
		}
		this.frame.element.focus();
	}

	/** Writes the current story's underlay placement as one undoable edit of the floor plan. */
	private setUnderlayPlacement(placement: IUnderlayPlacement, notice: string): void {
		this.changeUnderlay(this.story, current => ({ ...current, ...placementFields(placement) }));
		this.setNotice(notice);
	}

	private toggleUnderlayLock(): void {
		const underlay = this.underlayOf(parse(this.planModel), this.story);
		if (underlay) {
			const locked = underlay.locked !== true;
			this.underlayPick = undefined;
			this.changeUnderlay(this.story, current => {
				const { locked: _, ...rest } = current;
				return locked ? { ...rest, locked } : rest;
			});
			this.setNotice(locked ? localize('floorPlan.underlayLockedNotice', "Locked the underlay: it can no longer be moved, turned or scaled.") : localize('floorPlan.underlayUnlockedNotice', "Unlocked the underlay."));
		}
	}

	private async askUnderlayPage(pages: number, current: number): Promise<number | undefined> {
		const items: (IQuickPickItem & { readonly page: number })[] = Array.from({ length: pages }, (_, i) => ({
			page: i + 1,
			label: localize('floorPlan.pageLabel', "Page {0}", i + 1),
			description: i + 1 === current ? localize('floorPlan.pageCurrent', "shown now") : undefined,
		}));
		const picked = await this.quickInputService.pick(items, { title: localize('floorPlan.pageTitle', "Underlay Page"), placeHolder: localize('floorPlan.pageHint', "The page of the PDF with this story's plan") });
		return picked?.page;
	}

	private async pickUnderlayPage(): Promise<void> {
		const underlay = this.underlayOf(parse(this.planModel), this.story);
		if (!underlay || !isPdf(underlay.file)) {
			return;
		}
		const current = typeof underlay.page === 'number' ? underlay.page : 1;
		const page = await this.askUnderlayPage(this.underlayPages, current);
		if (page && page !== current) {
			this.changeUnderlay(this.story, u => {
				const { page: _, ...rest } = u;
				return page > 1 ? { ...rest, page } : rest;
			});
			this.setNotice(localize('floorPlan.pageChanged', "The underlay shows page {0}; calibrate it again if the pages are at different scales.", page));
		}
		this.frame.element.focus();
	}

	// ───────────────────────────── the model workbook (Excel round trip) ─────────────────────────────

	/** Writes grids, stories, members, sections and member loads to an Excel workbook. */
	async exportWorkbook(): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (!input || !this.planModel) {
			return;
		}
		const exports = PROJECT_PARTS.find(p => p.id === 'exports')!;
		const target = await this.fileDialogService.showSaveDialog({
			title: localize('floorPlan.exportWorkbookTitle', "Export the Model to Excel"),
			defaultUri: joinPath(dirname(dirname(input.resource)), exports.folder, 'Model.xlsx'),
			filters: [{ name: localize('floorPlan.workbookFiles', "Excel Workbook"), extensions: ['xlsx'] }],
		});
		if (!target) {
			return;
		}
		this.frame.showProgress();
		try {
			const answer = await this.commandService.executeCommand<{ path?: string; sheets?: { [name: string]: number } }>(WORKBOOK_EXPORT_COMMAND, {
				outPath: target.fsPath,
				floorPlanText: this.planModel.getValue(),
				objectsText: this.objects?.getValue(),
				loadsText: this.loadsFile.model?.getValue(),
			});
			const rows = Object.values(answer?.sheets ?? {}).reduce((a, b) => a + b, 0);
			const text = localize('floorPlan.workbookExported', "Exported {0} rows to {1}: edit them, then Import from Excel brings them back.", rows, basename(target));
			this.setNotice(text);
			this.notificationService.prompt(Severity.Info, text, [
				{ label: localize('floorPlan.revealExport', "Reveal in File Explorer"), run: () => void this.commandService.executeCommand('revealFileInOS', target) },
			]);
		} catch (error) {
			this.setNotice(localize('floorPlan.workbookExportFailed', "The export to Excel failed: {0}", error instanceof Error ? error.message : String(error)));
		} finally {
			this.frame.hideProgress();
		}
	}

	/** Reads an edited workbook, shows what it changes and, when asked, writes the changed files. */
	async importWorkbook(): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		const planModel = this.planModel;
		if (!input || !planModel) {
			return;
		}
		const picked = await this.fileDialogService.showOpenDialog({
			title: localize('floorPlan.importWorkbookTitle', "Import the Model from Excel"),
			canSelectFiles: true,
			canSelectMany: false,
			filters: [{ name: localize('floorPlan.workbookFiles', "Excel Workbook"), extensions: ['xlsx'] }],
			defaultUri: joinPath(dirname(dirname(input.resource)), PROJECT_PARTS.find(p => p.id === 'exports')!.folder),
		});
		const source = picked?.[0];
		if (!source || this.input !== input) {
			return;
		}
		const texts = { floorPlanText: planModel.getValue(), objectsText: this.objects?.getValue(), loadsText: this.loadsFile.model?.getValue() };
		this.frame.showProgress();
		let result: IWorkbookImport;
		try {
			result = readWorkbookImport(await this.commandService.executeCommand(WORKBOOK_IMPORT_COMMAND, { path: source.fsPath, ...texts }));
		} catch (error) {
			this.setNotice(localize('floorPlan.workbookReadFailed', "The workbook could not be read: {0}", error instanceof Error ? error.message : String(error)));
			return;
		} finally {
			this.frame.hideProgress();
		}
		if (!result.ok) {
			const items: IQuickPickItem[] = result.problems.map(problem => ({ label: problem }));
			await this.quickInputService.pick(items, {
				title: localize('floorPlan.workbookProblems', "{0}: {1} problem(s), nothing imported", basename(source), result.problems.length),
				placeHolder: localize('floorPlan.workbookFix', "Correct these rows in the workbook and import it again"),
			});
			this.setNotice(localize('floorPlan.workbookNotImported', "Nothing imported from {0}: {1} problem(s).", basename(source), result.problems.length));
			return;
		}
		if (!result.changed.length) {
			this.setNotice(localize('floorPlan.workbookSame', "{0} matches the model: nothing to import.", basename(source)));
			return;
		}
		// The diff preview: Apply first, then each change under its sheet.
		type Item = IQuickPickItem & { readonly apply?: boolean };
		const summary = diffSummary(result.diff);
		const items: (Item | IQuickPickSeparator)[] = [{ apply: true, label: `$(check) ${localize('floorPlan.workbookApply', "Apply: {0}", summary)}` }];
		let sheet = '';
		for (const line of diffLines(result.diff)) {
			if (line.sheet !== sheet) {
				sheet = line.sheet;
				items.push({ type: 'separator', label: sheet });
			}
			items.push({ label: `$(${line.kind === 'added' ? 'add' : line.kind === 'removed' ? 'remove' : 'edit'}) ${line.text}` });
		}
		const choice = await this.quickInputService.pick(items, {
			title: localize('floorPlan.workbookPreview', "Import {0}: {1}", basename(source), summary),
			placeHolder: localize('floorPlan.workbookPreviewHint', "Check the changes; pick Apply to write them, Esc to leave the model as it is"),
		});
		if (!choice?.apply || this.input !== input) {
			return;
		}
		if (planModel.getValue() !== texts.floorPlanText) {
			this.setNotice(localize('floorPlan.workbookStale', "The floor plan changed while the preview was open: import the workbook again."));
			return;
		}
		await this.applyWorkbook(result.texts, basename(source), summary);
	}

	private async applyWorkbook(texts: { readonly [file: string]: string }, name: string, summary: string): Promise<void> {
		const label = localize('floorPlan.workbookImported', "Imported {0} ({1}).", name, summary);
		try {
			if (texts.objects !== undefined && this.objects && !this.objects.isDisposed()) {
				// Object types are 4 Objects' file: written and saved, outside this editor's undo history.
				const objects = this.objects;
				objects.pushStackElement();
				objects.pushEditOperations([], [{ range: objects.getFullModelRange(), text: texts.objects }], () => null);
				objects.pushStackElement();
				await this.textFileService.save(objects.uri);
			}
			if (texts.loads !== undefined) {
				const write = await this.loadsFile.write(JSON.parse(texts.loads) as IMemberLoads);
				if (write) {
					this.loadsEdited(label, write);
				}
			}
			if (texts.floorPlan !== undefined) {
				this.write(JSON.parse(texts.floorPlan));
				this.setNotice(label);
			}
		} catch (error) {
			this.setNotice(localize('floorPlan.workbookWriteFailed', "The import could not be written: {0}", error instanceof Error ? error.message : String(error)));
		}
	}

	/** Writes the structural plan of every story to `11 Exports/Floor Plan/<story>.dxf`. */
	async exportDxf(): Promise<void> {
		const input = this.input as FloorPlanEditorInput | undefined;
		const editor = this.editor;
		const layout = parse(this.planModel);
		if (!input || !editor || !isObject(layout) || layout.schema !== FLOOR_PLAN_SCHEMA_ID) {
			return;
		}
		const exports = PROJECT_PARTS.find(p => p.id === 'exports')!;
		const folder = joinPath(dirname(dirname(input.resource)), exports.folder, 'Floor Plan');
		const objects = parse(this.objects);
		const stories = storiesOf(layout);
		editor.setPreview({ layers: [], entities: [] });
		this.frame.showProgress();
		const files: URI[] = [];
		try {
			for (const story of stories) {
				// The standard layer colours, whatever the screen shows.
				editor.setGenerated(floorPlanDrawing(layout, objects, story.id).drawing);
				const name = `${story.id} ${story.name}`.replace(/[\\/:*?"<>|]/g, '-');
				const file = joinPath(folder, `${name}.dxf`);
				await this.fileService.writeFile(file, VSBuffer.fromString(editor.toDxf()));
				files.push(file);
			}
			// The CAD editor's DXF writer leaves values CAD programs repair on open (invalid
			// transparency, text styles, owner handles): the backend's ezdxf auditor repairs them.
			try {
				await this.commandService.executeCommand(CLEAN_DXF_COMMAND, { paths: files.map(f => f.fsPath) });
			} catch {
				// No backend: the files stay as written (they open, with repairs).
			}
			const text = localize('floorPlan.exported', "Exported the plans of {0} stories to {1}/Floor Plan.", stories.length, exports.folder);
			this.setNotice(text);
			const current = files[Math.max(0, stories.findIndex(s => s.id === input.story))];
			this.notificationService.prompt(Severity.Info, text, [
				{ label: localize('floorPlan.revealExport', "Reveal in File Explorer"), run: () => void this.commandService.executeCommand('revealFileInOS', current ?? folder) },
				...(current ? [{ label: localize('floorPlan.openExport', "Open {0} in CAD", basename(current)), run: () => void this.commandService.executeCommand(OPEN_DXF_IN_CAD_UI_COMMAND, current) }] : []),
			]);
		} catch (error) {
			this.setNotice(localize('floorPlan.exportFailed', "The export failed: {0}", String(error)));
		} finally {
			this.frame.hideProgress();
			this.renderPlan();
		}
	}

	private openPart(id: string): void {
		const input = this.input as FloorPlanEditorInput | undefined;
		if (input) {
			this.editorService.openEditor({ resource: siblingPartFile(input.resource, id) });
		}
	}

	private showMessage(text: string | undefined): void {
		clearNode(this.message);
		this.message.classList.toggle('visible', !!text);
		if (text) {
			this.message.textContent = text;
		}
	}

	/** Selects a floor plan drafting or editing tool from the Plan ribbon tab. */
	selectTool(tool: FloorPlanTool): void {
		if (this.layoutState === 'ok' || tool === 'select') {
			this.setTool(tool);
		}
	}

	zoomToExtents(): void {
		this.userView = false;
		this.editor?.zoomExtents();
	}

	openTypicalFloors(): Promise<void> {
		return this.editTypicalFloors();
	}

	convertDrafting(kind: 'beam' | 'wall' | 'slab'): Promise<void> {
		return this.pickConversion(kind);
	}

	toggleUnderlayVisibility(): void {
		this.toggleUnderlay();
	}

	attachUnderlayFile(): Promise<void> {
		return this.attachUnderlay(false);
	}

	attachPointCloudFile(): Promise<void> {
		return this.attachUnderlay(true);
	}

	removeUnderlayFile(): void {
		this.changeUnderlay((this.input as FloorPlanEditorInput | undefined)?.story, undefined);
	}

	beginUnderlayPick(kind: 'calibrate' | 'move' | 'rotate' | 'align'): void {
		this.startUnderlayPick(kind);
	}

	toggleUnderlayLocked(): void {
		this.toggleUnderlayLock();
	}

	selectUnderlayPage(): Promise<void> {
		return this.pickUnderlayPage();
	}

	openMemberLineLoad(): void {
		if (!this.loadsPanel.openLineLoad(this.selected)) {
			this.notificationService.info(localize('floorPlan.selectBeamForLineLoad', "Select one or more beams in the floor plan to add a line load."));
			return;
		}
		this.frame.setPropertiesVisible(true);
		this.renderProperties();
	}

	openMemberPointLoad(): void {
		if (!this.loadsPanel.openPointLoad(this.selected)) {
			this.notificationService.info(localize('floorPlan.selectMemberForPointLoad', "Select one beam or column in the floor plan to add a point load."));
			return;
		}
		this.frame.setPropertiesVisible(true);
		this.renderProperties();
	}

	openSubstructurePart(): void {
		this.openPart('substructure');
	}
}
