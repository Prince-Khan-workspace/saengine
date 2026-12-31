/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, clearNode, Dimension, EventType, getActiveElement, isEditableElement } from '../../../../base/browser/dom.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { RedoCommand, UndoCommand } from '../../../../editor/browser/editorExtensions.js';
import { ITextModelService } from '../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../nls.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IUndoRedoService } from '../../../../platform/undoRedo/common/undoRedo.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { describeGridChanges } from '../../../services/saengineProject/common/gridChanges.js';
import { gridLabel, IGridLine, nextGridLabel } from '../../../services/saengineProject/common/gridLabels.js';
import { GridGeometry } from '../../../services/saengineProject/common/gridGeometry.js';
import { gridLabels, newGridSystem, nextSystemLine } from '../../../services/saengineProject/common/gridSystems.js';
import { newFloorPlan } from '../../../services/saengineProject/common/partSources.js';
import { FLOOR_PLAN_SCHEMA, TEMPLATES } from '../../../services/saengineProject/common/projectLibraries.generated.js';
import { ISaengineProjectService, PROJECT_PARTS } from '../../../services/saengineProject/common/saengineProject.js';
import { dirname, joinPath } from '../../../../base/common/resources.js';
import { EditorFrame } from '../../saengineProject/browser/editorFrame.js';
import { clone, IDocumentFrameActions, IShapeError, isObject, JsonDocumentEditor } from './jsonDocumentEditor.js';
import { LibraryEditorInput } from './libraryEditorInput.js';
import { JsonObject, JsonValue, SchemaForm } from './schemaForm.js';
import { guardrailError } from '../../../services/saengineProject/common/guardrails.js';
import { confirmDelete } from '../../../services/saengineProject/common/confirmDelete.js';
import { IDialogService } from '../../../../platform/dialogs/common/dialogs.js';

const FLOOR_PLAN_SCHEMA_ID = 'saengine.floorPlan/1';

/** The plan view of the floor plan (contrib/saengineCad, FloorPlanEditorInput.EDITOR_ID). */
const FLOOR_PLAN_EDITOR_ID = 'workbench.editor.saengine.floorPlan';

/** Member lists of the floor plan; they are placed in its plan view, not in this form. */
const MEMBER_LISTS = ['columns', 'beams', 'walls', 'slabs', 'footings'];

/** Default spacing for the first added grid line or story, before there is one to repeat [mm]. */
const DEFAULT_SPACING = { x: 6000, y: 5000, story: 3200 };

export interface IStory { readonly id: string; readonly name: string; readonly elevation: number; readonly similarTo?: string }

/**
 * The grid line after `lines`: the next label (letters for X, numbers for Y, skipping labels
 * in `used`) at the last spacing.
 */
export function nextGridLine(lines: readonly IGridLine[], axis: 'x' | 'y', used: ReadonlySet<string>): IGridLine {
	const last = lines[lines.length - 1];
	let label = last ? nextGridLabel(last.label) : gridLabel(axis, 0);
	while (used.has(label)) {
		label = nextGridLabel(label);
	}
	const spacing = lines.length >= 2 ? last.position - lines[lines.length - 2].position : DEFAULT_SPACING[axis];
	return { label, position: last ? last.position + spacing : 0 };
}

/** The story above `stories`, at the last story height. */
export function nextStory(stories: readonly IStory[], name: (n: number) => string): IStory {
	const last = stories[stories.length - 1];
	const ids = new Set(stories.map(s => s.id));
	let n = stories.length;
	while (ids.has(`L${n}`)) {
		n++;
	}
	const height = stories.length >= 2 ? last.elevation - stories[stories.length - 2].elevation : DEFAULT_SPACING.story;
	return { id: `L${n}`, name: name(n), elevation: last ? last.elevation + height : 0 };
}

/**
 * A new tower above the podium: the next free id (T1, T2, ...) and, as its region, the whole grid
 * (first to last X and Y lines), for the engineer to narrow to the tower's lines.
 */
export function newTower(ids: readonly string[], grids: { readonly x: readonly IGridLine[]; readonly y: readonly IGridLine[] }, name: (n: number) => string): JsonObject {
	let n = ids.length + 1;
	while (ids.includes(`T${n}`)) {
		n++;
	}
	const xs = [grids.x[0]?.label, grids.x[grids.x.length - 1]?.label];
	const ys = [grids.y[0]?.label, grids.y[grids.y.length - 1]?.label];
	const corners: [string | undefined, string | undefined][] = [[xs[0], ys[0]], [xs[1], ys[0]], [xs[1], ys[1]], [xs[0], ys[1]]];
	return {
		id: `T${n}`,
		name: name(n),
		boundary: corners.map(([x, y]) => ({ x: x ?? 'A', y: y ?? '1' })),
	};
}

function formatMm(value: number): string {
	return `${Number(value.toFixed(3))}`;
}

/**
 * Form for the grids and stories of the floor plan (`05 Floor Plan/floor-plan.json`). Members
 * are placed on them in the plan view; this form only shows them as counts.
 *
 * In the shared editor frame: the form in the main area, the spacings, story heights and member
 * count it implies in the properties panel, "Open in Floor Plan" in the overflow menu.
 */
export class GridsEditor extends JsonDocumentEditor {

	static readonly ID = LibraryEditorInput.GRIDS_EDITOR_ID;

	private container!: HTMLElement;
	private problemBox: HTMLElement | undefined;
	private planCanvas: HTMLCanvasElement | undefined;
	private elevCanvas: HTMLCanvasElement | undefined;
	private datumSelection: { kind: 'gridX' | 'gridY' | 'story' | 'system'; index: number } | undefined;
	private showAdvancedForm = false;
	private bubbleMode: 'both' | 'start' | 'end' | 'none' = 'start';
	private showDatumDims = true;
	private readonly form: SchemaForm;

	/** The grids and stories last shown, to say what an undo, redo or Floor Plan edit changed. */
	private shownLayout: JsonObject | undefined;
	/** Set while this editor undoes or redoes, so the change is reported as "Undid" or "Redid". */
	private undoing: 'undo' | 'redo' | undefined;
	/** What the last undo, redo or outside change did to the grids and stories, for the status line. */
	private changeNote: string | undefined;

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ICommandService commandService: ICommandService,
		@IEditorService private readonly editors: IEditorService,
		@ITextModelService textModelService: ITextModelService,
		@ISaengineProjectService projectService: ISaengineProjectService,
		@IFileService private readonly fileService: IFileService,
		@IConfigurationService configurationService: IConfigurationService,
		@ITextFileService private readonly textFiles: ITextFileService,
		@IUndoRedoService private readonly undoRedoService: IUndoRedoService,
		@IDialogService private readonly dialogService: IDialogService,
	) {
		super(GridsEditor.ID, group, telemetryService, themeService, storageService, commandService, editors, textModelService, projectService);
		this.trackDeveloperMode(configurationService);
		this.form = instantiationService.createInstance(SchemaForm, {
			root: FLOOR_PLAN_SCHEMA,
			template: defName => clone((TEMPLATES[defName] ?? {}) as JsonObject),
			// A typical floor repeats another story's plan (see the floor plan's Typical Floors); the
			// podium top is a story, a tower's corners are on grid lines.
			// FD-19: a story is not similar to itself nor to the base (it has no plan of members).
			references: (path, owner) => path === 'stories.similarTo' ? this.similarCandidates(owner)
				: path === 'podiumTop' ? this.stories.map(s => s.id)
				: path === 'towers.boundary.x' ? [...this.grids.x.map(g => g.label), ...this.systemLabels()]
					: path === 'towers.boundary.y' ? [...this.grids.y.map(g => g.label), ...this.systemLabels()]
						: undefined,
			validate: (path, value) => this.validate(path, value),
			changed: (path, structural) => {
				this.changeNote = undefined;
				this.noteElevationEdit(path);
				this.changed(structural);
				if (!structural) {
					this.renderSummary();
					this.drawDatumPreviews();
				}
				this.renderStatus();
			},
			mode: () => undefined,
			newItem: (path, list) => this.newItem(path, list),
			confirmRemove: (path, _index, entry) => this.confirmRemove(path, entry),
		});
		this._register({ dispose: () => this.form.dispose() });
		this._register(themeService.onDidColorThemeChange(() => this.drawDatumPreviews()));
	}

	protected override createDocumentFrame(parent: HTMLElement): EditorFrame {
		return this._register(this.instantiationService.createInstance(EditorFrame, parent, {
			id: GridsEditor.ID,
			ariaLabel: localize('grids.toolbar', "Grids & Stories"),
			properties: { title: localize('grids.summary', "Summary") },
		}));
	}

	/**
	 * Below this width the Summary folds away, so the grid and story tables keep their columns
	 * (the form turns rows into cards under 600 px). It unfolds again when there is room.
	 */
	private static readonly NARROW = 900;
	private narrow: boolean | undefined;
	private foldedSummary = false;

	override layout(dimension: Dimension): void {
		const frame = this.documentFrame;
		const narrow = dimension.width < GridsEditor.NARROW;
		if (frame && narrow !== this.narrow) {
			// Only when the width crosses the line: the engineer may open the Summary again.
			if (narrow && frame.isPropertiesVisible) {
				frame.setPropertiesVisible(false);
				this.foldedSummary = true;
			} else if (!narrow && this.foldedSummary) {
				frame.setPropertiesVisible(true);
				this.foldedSummary = false;
			}
			this.narrow = narrow;
		}
		super.layout(dimension);
	}

	protected createBody(body: HTMLElement): void {
		this.documentFrame!.setTitle(localize('grids.title', "Building Datum Editor — Grids & Stories"));
		this.documentFrame!.setHelp(localize('grids.intro', "Building datum infrastructure: structural and architectural grid systems (Linear, Skewed, Radial) and story levels with auto-calculated heights."));
		this.container = append(body, $('.sa-form-page'));
	}

	protected override documentFrameActions(): IDocumentFrameActions {
		return this.document && this.documentFrame
			? { primary: [this.documentFrame.togglePropertiesAction] }
			: { primary: [] };
	}

	// ───────────────────────────── saving, undo and redo ─────────────────────────────

	/**
	 * Grid and story edits are saved at once when the floor plan had no other unsaved edits, so
	 * Grids & Stories is not a second unsaved document with its own save prompt (F13). With unsaved
	 * plan edits they wait, and are saved together with the Floor Plan.
	 */
	protected override commit(): void {
		const resource = this.resource;
		const wasDirty = !resource || this.textFiles.isDirty(resource);
		super.commit();
		this.shownLayout = this.gridLayout(); // its own edit is not news for the next undo's message
		if (resource && !wasDirty && this.textFiles.isDirty(resource)) {
			void this.textFiles.save(resource).then(() => this.renderStatus());
		}
		this.updateUndoRedo();
	}

	/** A copy of the document's grids and stories. */
	private gridLayout(): JsonObject | undefined {
		const layout: JsonObject | undefined = this.document && { grids: this.document.grids ?? null, stories: this.document.stories ?? null };
		return layout && clone(layout);
	}

	/**
	 * Undo and redo on the floor plan's file (one stack with the Floor Plan, which edits the same
	 * file); the status line says what it did to the grids and stories (F3).
	 */
	async undoRedo(redo: boolean): Promise<void> {
		const resource = this.resource;
		if (!resource) {
			return;
		}
		this.flush();
		const wasDirty = this.textFiles.isDirty(resource);
		this.undoing = redo ? 'redo' : 'undo';
		try {
			await (redo ? this.undoRedoService.redo(resource) : this.undoRedoService.undo(resource));
		} finally {
			this.undoing = undefined;
		}
		// Like an edit: saved at once when the floor plan had nothing else unsaved.
		if (!wasDirty && this.textFiles.isDirty(resource)) {
			await this.textFiles.save(resource);
			this.renderStatus();
		}
		this.updateUndoRedo();
	}

	private updateUndoRedo(): void {
	}

	protected override onWillLoadInput(): void {
		this.shownLayout = undefined;
		this.changeNote = undefined;
		this.elevationEdit = undefined;
	}

	/** After every reload (undo, redo, an edit in the Floor Plan), says what changed in the grids. */
	protected override load(): void {
		const before = this.shownLayout;
		super.load();
		const after = this.gridLayout();
		this.shownLayout = after;
		if (before && after) {
			const changes = describeGridChanges(before, after);
			const list = changes.slice(0, 3).join('; ') + (changes.length > 3 ? localize('grids.moreChanges', " and {0} more", changes.length - 3) : '');
			if (this.undoing) {
				this.changeNote = changes.length
					? (this.undoing === 'undo' ? localize('grids.undid', "Undid: {0}.", list) : localize('grids.redid', "Redid: {0}.", list))
					: (this.undoing === 'undo' ? localize('grids.undidPlan', "Undid an edit of the Floor Plan's members; the grids and stories did not change.") : localize('grids.redidPlan', "Redid an edit of the Floor Plan's members; the grids and stories did not change."));
			} else if (changes.length) {
				this.changeNote = localize('grids.changedOutside', "Changed in the Floor Plan (an edit or its undo): {0}.", list);
			}
			this.renderStatus();
		}
		this.updateUndoRedo();
	}

	/** The plan view of the same file (its default editor). */
	private async openFloorPlan(): Promise<void> {
		const resource = this.resource;
		if (resource) {
			await this.editors.openEditor({ resource, options: { override: FLOOR_PLAN_EDITOR_ID } }, this.group);
		}
	}

	protected shapeError(value: JsonObject): IShapeError | undefined {
		if (value.schema === FLOOR_PLAN_SCHEMA_ID) {
			return undefined;
		}
		if (value.part === 'floorPlan') {
			// The placeholder written for projects created before the floor plan owned the layout.
			return {
				message: localize('grids.empty', "This project has no floor plan yet. Creating it moves the grids, stories and members of an older building model here."),
				fix: { label: localize('grids.create', "Create Floor Plan"), run: () => this.createFloorPlan() },
			};
		}
		return { message: localize('grids.unexpected', "This file is not a SAEngine floor plan ({0}).", FLOOR_PLAN_SCHEMA_ID) };
	}

	private async createFloorPlan(): Promise<void> {
		const resource = this.resource;
		const part = PROJECT_PARTS.find(p => p.id === 'bim')!;
		let legacy: string | undefined;
		try {
			legacy = resource && (await this.fileService.readFile(joinPath(dirname(dirname(resource)), part.folder, part.mainFile!))).value.toString();
		} catch {
			legacy = undefined;
		}
		this.replaceDocument(newFloorPlan(legacy) as JsonObject);
	}

	// ───────────────────────────── grid lines and stories ─────────────────────────────

	private get grids(): { x: IGridLine[]; y: IGridLine[] } {
		const grids = isObject(this.document?.grids) ? this.document.grids : {};
		const lines = (value: JsonValue | undefined) => (Array.isArray(value) ? value.filter(isObject) : []) as unknown as IGridLine[];
		return { x: lines(grids.x), y: lines(grids.y) };
	}

	/** The labels of the other grid systems' lines (a grid point may name any two that cross). */
	private systemLabels(): string[] {
		return GridGeometry.ofPlan(this.document).axes.filter(a => a.system).map(a => a.label);
	}

	private get stories(): IStory[] {
		const stories = this.document?.stories;
		return (Array.isArray(stories) ? stories.filter(isObject) : []) as unknown as IStory[];
	}

	/**
	 * FD-18: a story's elevation edited: the story it was at (from the last saved layout), so the
	 * status line can offer to move the stories above by the same amount.
	 */
	private elevationEdit: { readonly index: number; readonly from: number } | undefined;

	private noteElevationEdit(path: string): void {
		const match = /^stories\.(\d+)\.elevation$/.exec(path);
		if (!match) {
			this.elevationEdit = undefined;
			return;
		}
		const index = Number(match[1]);
		if (this.elevationEdit?.index === index) {
			return; // still typing the same elevation: keep where it started
		}
		const saved = this.shownLayout?.stories;
		const before = Array.isArray(saved) && isObject(saved[index]) ? saved[index].elevation : undefined;
		this.elevationEdit = typeof before === 'number' ? { index, from: before } : undefined;
	}

	/** The stories above the edited one and the amount they would move by, when there is any. */
	private storyShift(): { readonly above: IStory[]; readonly delta: number } | undefined {
		const edit = this.elevationEdit;
		const story = edit && this.stories[edit.index];
		if (!edit || !story || typeof story.elevation !== 'number') {
			return undefined;
		}
		const delta = story.elevation - edit.from;
		const above = this.stories.filter(s => s !== story && s.elevation > edit.from);
		return delta && above.length ? { above, delta } : undefined;
	}

	/** Moves the stories above the edited one by its change of elevation (one undoable edit). */
	private shiftStoriesAbove(): void {
		const shift = this.storyShift();
		if (!shift) {
			return;
		}
		for (const story of shift.above) {
			(story as unknown as JsonObject).elevation = story.elevation + shift.delta;
		}
		this.elevationEdit = undefined;
		this.changeNote = localize('grids.shifted', "Moved {0} stories above by {1} mm.", shift.above.length, (shift.delta > 0 ? '+' : '') + shift.delta);
		this.changed(true);
		this.renderSummary();
		this.renderStatus();
	}

	/** The stories a story may be similar to: not itself, nor the lowest (the base, no plan). */
	private similarCandidates(owner: JsonObject | undefined): string[] {
		const sorted = [...this.stories].sort((a, b) => a.elevation - b.elevation);
		// The base level is no floor: it is similar to none and none to it (R2-22: BASE offered
		// L1-L4). A master is not itself similar to another (the backend's rule).
		if (!owner || owner.id === sorted[0]?.id) {
			return [];
		}
		return sorted.slice(1).filter(s => s.id !== owner.id && !s.similarTo).map(s => s.id);
	}

	/** The next grid line or story, continuing the sequence and spacing of the last two. */
	private newItem(path: string, list: readonly JsonValue[]): JsonObject | undefined {
		if (path === 'grids.systems') {
			return newGridSystem(this.document?.grids, { kind: 'orthogonal', angle: 30 }) as JsonObject;
		}
		const systemList = /^grids\.systems\.(x|y|rays|rings|lines)$/.exec(path);
		if (systemList) {
			return nextSystemLine(this.document?.grids, systemList[1] as 'x' | 'y' | 'rays' | 'rings' | 'lines', list.filter(isObject)) as JsonObject;
		}
		if (path === 'grids.x' || path === 'grids.y') {
			const used = gridLabels(this.document?.grids);
			const line = nextGridLine(list.filter(isObject) as unknown as IGridLine[], path === 'grids.x' ? 'x' : 'y', used);
			return { ...line };
		}
		if (path === 'stories') {
			const story = nextStory(list.filter(isObject) as unknown as IStory[], n => localize('building.levelName', "Level {0}", n));
			return { ...story };
		}
		if (path === 'towers') {
			return newTower(list.filter(isObject).map(t => String(t.id)), this.grids, n => localize('building.towerName', "Tower {0}", n));
		}
		return undefined;
	}

	/**
	 * U2: removing a storey or a grid line asks first, naming it and the members placed on it
	 * (they would refer to something that is gone). Other rows (towers, underlays) go at once.
	 */
	private async confirmRemove(fullPath: string, entry: JsonValue): Promise<boolean> {
		const path = fullPath.replace(/\.\d+(?=\.|$)/g, ''); // grids.systems.2.rays → grids.systems.rays
		// #300: a line of another grid system (a point names it as its x or y, in either order),
		// or a whole system (every one of its lines).
		const systemLine = /^grids\.systems\.(x|y|rays|rings|lines)$/.test(path);
		const wholeSystem = path === 'grids.systems';
		if (!isObject(entry) || (path !== 'stories' && path !== 'grids.x' && path !== 'grids.y' && !systemLine && !wholeSystem)) {
			return true;
		}
		const story = path === 'stories';
		const id = String(story || wholeSystem ? entry.id : entry.label);
		const labels = new Set(wholeSystem
			? (['x', 'y', 'rays', 'rings', 'lines'] as const).flatMap(k => Array.isArray(entry[k]) ? (entry[k] as JsonValue[]).filter(isObject).map(l => String(l.label)) : [])
			: [id]);
		const keys = path === 'grids.x' ? ['x'] : path === 'grids.y' ? ['y'] : ['x', 'y'];
		// A member names a storey by id (story, base, top) and a grid line by label (a point's x or y).
		const refers = (value: JsonValue): boolean => Array.isArray(value) ? value.some(refers)
			: isObject(value) && ((story ? ['story', 'base', 'top'].some(k => value[k] === id) : keys.some(k => typeof value[k] === 'string' && labels.has(value[k] as string)))
				|| Object.values(value).some(v => typeof v === 'object' && v !== null && refers(v)));
		const members = MEMBER_LISTS.flatMap(key => Array.isArray(this.document?.[key]) ? this.document[key] as JsonValue[] : [])
			.filter(m => isObject(m) && refers(m))
			.map(m => isObject(m) ? String(m.id) : '');
		if (wholeSystem && !members.length) {
			return true;
		}
		const name = story ? String(entry.name ?? id) : wholeSystem ? String(entry.name || id) : id;
		return confirmDelete(this.dialogService, {
			message: story
				? localize('grids.removeStory', "Delete storey {0}?", name)
				: wholeSystem
					? localize('grids.removeSystem', "Delete grid system {0}?", name)
					: localize('grids.removeGrid', "Delete grid line {0}?", id),
			items: members,
			consequences: members.length
				? localize('grids.removeMembers', "{0} member(s) above are placed on it and will be in error until they are moved or deleted in the floor plan.", members.length)
				: undefined,
			recovery: 'undo',
		});
	}

	/** Unique grid labels (across every grid system) and story ids, checked as they are typed. */
	private validate(path: string, value: string): string | undefined {
		const label = /^grids\.(?:(x|y)|systems\.(\d+)\.(x|y|rays|rings|lines))\.(\d+)\.label$/.exec(path);
		if (label) {
			const grids = isObject(this.document?.grids) ? this.document.grids : {};
			const systems = (Array.isArray(grids.systems) ? grids.systems : []).filter(isObject);
			const lists = [grids.x, grids.y, ...systems.flatMap(sys => [sys.x, sys.y, sys.rays, sys.rings, sys.lines])];
			const entries = lists.flatMap(list => Array.isArray(list) ? list.filter(isObject) : []);
			const ownList = label[1] ? grids[label[1]] : systems[Number(label[2])]?.[label[3]];
			const own = Array.isArray(ownList) ? ownList[Number(label[4])] : undefined;
			if (entries.some(g => g !== own && g.label === value)) {
				return localize('building.duplicateLabel', "Grid line {0} already exists.", value);
			}
		}
		const story = /^stories\.(\d+)\.id$/.exec(path);
		if (story) {
			const own = this.stories[Number(story[1])];
			if (this.stories.some(s => s !== own && s.id === value)) {
				return localize('building.duplicateStory', "Another story already uses the ID {0}.", value);
			}
		}
		// U2: storey heights and grid spacings outside physical sense are refused as typed (the
		// floor plan's guardrails, the same rules as the full check and the New Project wizard).
		return guardrailError('floorPlan', this.document, path, value);
	}

	// ───────────────────────────── rendering ─────────────────────────────

	protected render(): void {
		this.viewDisposables.clear();
		clearNode(this.container);
		this.problemBox = undefined;
		this.planCanvas = undefined;
		this.elevCanvas = undefined;
		if (!this.document) {
			return;
		}
		this.problemBox = append(this.container, $('.library-problems'));
		this.renderProblems();
		this.renderDatumWorkspace(this.container);
		this.renderSummary();
		if (this.showAdvancedForm) {
			this.form.render(append(this.container, $('.library-form.sa-datum-advanced-form')), FLOOR_PLAN_SCHEMA, this.document, MEMBER_LISTS);
		}
		this.drawDatumPreviews();
	}

	/** Renders the 3-Pane Building Datum Editor: Left Hierarchy Tree · Center Split Plan/Elevation · Right Datum Inspector. */
	private renderDatumWorkspace(parent: HTMLElement): void {
		const doc = this.document!;
		if (!isObject(doc.grids)) {
			doc.grids = { x: [], y: [] };
		}
		const gridsObj = doc.grids as JsonObject;
		if (!Array.isArray(gridsObj.x)) { gridsObj.x = []; }
		if (!Array.isArray(gridsObj.y)) { gridsObj.y = []; }
		if (!Array.isArray(doc.stories)) { doc.stories = []; }
		const xList = gridsObj.x as JsonObject[];
		const yList = gridsObj.y as JsonObject[];
		const sysList = Array.isArray(gridsObj.systems) ? (gridsObj.systems as JsonObject[]) : [];
		const storyList = doc.stories as JsonObject[];

		const shell = append(parent, $('.sa-datum-3pane'));

		// ── LEFT PANE: Grid Systems & Stories Hierarchy Tree ──
		const left = append(shell, $('.sa-datum-pane.sa-datum-tree'));
		const leftBar = append(left, $('.sa-datum-pane-hdr'));
		append(leftBar, $('span.sa-datum-pane-title', undefined, localize('datum.hierarchy', "Building Datums")));
		const advBtn = append(leftBar, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button', title: localize('datum.toggleAdvanced', "Toggle raw schema form (Towers / Underlays)") }, this.showAdvancedForm ? localize('datum.hideForm', "Hide Form") : localize('datum.advanced', "Advanced")));
		this.viewDisposables.add(addDisposableListener(advBtn, EventType.CLICK, () => {
			this.showAdvancedForm = !this.showAdvancedForm;
			this.render();
		}));

		const treeBody = append(left, $('.sa-datum-pane-body'));

		// Section: X Grid Lines
		const addSectionHeader = (title: string, btnLabel: string, onAdd: () => void) => {
			const hdr = append(treeBody, $('.sa-datum-sec-hdr'));
			append(hdr, $('span', undefined, title));
			const b = append(hdr, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, btnLabel));
			this.viewDisposables.add(addDisposableListener(b, EventType.CLICK, onAdd));
		};

		addSectionHeader(localize('datum.xGrids', "X Grid Lines ({0})", xList.length), '+ X', () => {
			const used = gridLabels(doc.grids);
			const next = nextGridLine(this.grids.x, 'x', used);
			xList.push({ ...next });
			this.datumSelection = { kind: 'gridX', index: xList.length - 1 };
			this.changed(true);
		});
		xList.forEach((g, idx) => {
			const row = append(treeBody, $('.sa-datum-row'));
			row.classList.toggle('selected', this.datumSelection?.kind === 'gridX' && this.datumSelection.index === idx);
			append(row, $('span.sa-datum-bubble', undefined, String(g.label ?? '?')));
			append(row, $('span.sa-datum-row-label', undefined, localize('datum.gridXItem', "Grid {0}", String(g.label ?? ''))));
			append(row, $('span.sa-datum-row-val', undefined, `${formatMm(Number(g.position) || 0)} mm`));
			this.viewDisposables.add(addDisposableListener(row, EventType.CLICK, () => {
				this.datumSelection = { kind: 'gridX', index: idx };
				this.render();
			}));
		});

		// Section: Y Grid Lines
		addSectionHeader(localize('datum.yGrids', "Y Grid Lines ({0})", yList.length), '+ Y', () => {
			const used = gridLabels(doc.grids);
			const next = nextGridLine(this.grids.y, 'y', used);
			yList.push({ ...next });
			this.datumSelection = { kind: 'gridY', index: yList.length - 1 };
			this.changed(true);
		});
		yList.forEach((g, idx) => {
			const row = append(treeBody, $('.sa-datum-row'));
			row.classList.toggle('selected', this.datumSelection?.kind === 'gridY' && this.datumSelection.index === idx);
			append(row, $('span.sa-datum-bubble', undefined, String(g.label ?? '?')));
			append(row, $('span.sa-datum-row-label', undefined, localize('datum.gridYItem', "Grid {0}", String(g.label ?? ''))));
			append(row, $('span.sa-datum-row-val', undefined, `${formatMm(Number(g.position) || 0)} mm`));
			this.viewDisposables.add(addDisposableListener(row, EventType.CLICK, () => {
				this.datumSelection = { kind: 'gridY', index: idx };
				this.render();
			}));
		});

		// Section: Additional Grid Systems (Orthogonal / Rotated / Radial)
		const sysHdr = append(treeBody, $('.sa-datum-sec-hdr'));
		append(sysHdr, $('span', undefined, localize('datum.systems', "Grid Systems ({0})", sysList.length)));
		const sysBtns = append(sysHdr, $('.sa-datum-sec-btns'));
		const addOrthoBtn = append(sysBtns, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button', title: localize('datum.addOrtho', "Add Rotated Linear Grid System") }, '+ Linear'));
		this.viewDisposables.add(addDisposableListener(addOrthoBtn, EventType.CLICK, () => {
			if (!Array.isArray(gridsObj.systems)) { gridsObj.systems = []; }
			const created = newGridSystem(doc.grids, { kind: 'orthogonal', angle: 30 }) as JsonObject;
			(gridsObj.systems as JsonObject[]).push(created);
			this.datumSelection = { kind: 'system', index: (gridsObj.systems as JsonObject[]).length - 1 };
			this.changed(true);
		}));
		const addRadialBtn = append(sysBtns, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button', title: localize('datum.addRadial', "Add Radial Grid System (Rays & Rings)") }, '+ Radial'));
		this.viewDisposables.add(addDisposableListener(addRadialBtn, EventType.CLICK, () => {
			if (!Array.isArray(gridsObj.systems)) { gridsObj.systems = []; }
			const created = newGridSystem(doc.grids, { kind: 'radial' }) as JsonObject;
			(gridsObj.systems as JsonObject[]).push(created);
			this.datumSelection = { kind: 'system', index: (gridsObj.systems as JsonObject[]).length - 1 };
			this.changed(true);
		}));
		sysList.forEach((s, idx) => {
			const row = append(treeBody, $('.sa-datum-row'));
			row.classList.toggle('selected', this.datumSelection?.kind === 'system' && this.datumSelection.index === idx);
			append(row, $('span.sa-datum-row-label', undefined, String(s.name || s.id || `S${idx + 1}`)));
			const tag = s.kind === 'radial' ? 'radial' : `${String(s.kind ?? 'linear')} ${Number(s.angle) || 0}°`;
			append(row, $('span.sa-datum-tag', undefined, tag));
			this.viewDisposables.add(addDisposableListener(row, EventType.CLICK, () => {
				this.datumSelection = { kind: 'system', index: idx };
				this.render();
			}));
		});

		// Section: Stories & Levels (sorted top-to-bottom like ETABS/Revit)
		const stHdr = append(treeBody, $('.sa-datum-sec-hdr'));
		append(stHdr, $('span', undefined, localize('datum.stories', "Stories & Levels ({0})", storyList.length)));
		const stBtns = append(stHdr, $('.sa-datum-sec-btns'));
		const addStBtn = append(stBtns, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, '+ Story'));
		this.viewDisposables.add(addDisposableListener(addStBtn, EventType.CLICK, () => {
			const next = nextStory(this.stories, n => localize('building.levelName', "Level {0}", n));
			storyList.push({ ...next });
			this.datumSelection = { kind: 'story', index: storyList.length - 1 };
			this.changed(true);
		}));
		const batchStBtn = append(stBtns, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button', title: localize('datum.add3Typical', "Batch-add 3 typical stories at current floor height") }, '+3 Typ'));
		this.viewDisposables.add(addDisposableListener(batchStBtn, EventType.CLICK, () => {
			const masterId = storyList.length > 1 ? String(storyList[storyList.length - 1].id ?? '') : undefined;
			for (let i = 0; i < 3; i++) {
				const next = nextStory(this.stories, n => localize('building.levelName', "Level {0}", n));
				storyList.push(masterId ? { ...next, similarTo: masterId } : { ...next });
			}
			this.datumSelection = { kind: 'story', index: storyList.length - 1 };
			this.changed(true);
		}));
		const indexedStories = storyList.map((s, idx) => ({ s, idx, elev: Number(s.elevation) || 0 }));
		const sortedAsc = [...indexedStories].sort((a, b) => a.elev - b.elev);
		const heightByIdx = new Map<number, number>();
		for (let i = 1; i < sortedAsc.length; i++) {
			heightByIdx.set(sortedAsc[i].idx, sortedAsc[i].elev - sortedAsc[i - 1].elev);
		}
		for (const item of [...sortedAsc].reverse()) {
			const row = append(treeBody, $('.sa-datum-row'));
			row.classList.toggle('selected', this.datumSelection?.kind === 'story' && this.datumSelection.index === item.idx);
			const role = item.s.similarTo ? 'TYP' : item.elev < 0 ? 'BSM' : item.idx === sortedAsc[sortedAsc.length - 1]?.idx && sortedAsc.length > 1 ? 'ROOF' : '';
			append(row, $('span.sa-datum-row-label', undefined, String(item.s.name || item.s.id)));
			if (role) {
				append(row, $('span.sa-datum-tag', undefined, role));
			}
			const dh = heightByIdx.get(item.idx);
			const valText = dh !== undefined ? `+${formatMm(item.elev)} · h=${formatMm(dh)}` : `${formatMm(item.elev)} mm`;
			append(row, $('span.sa-datum-row-val', undefined, valText));
			this.viewDisposables.add(addDisposableListener(row, EventType.CLICK, () => {
				this.datumSelection = { kind: 'story', index: item.idx };
				this.render();
			}));
		}

		// ── CENTER PANE: Interactive Split Plan + Elevation Viewport ──
		const center = append(shell, $('.sa-datum-pane.sa-datum-viewport'));
		const issues = this.validateDatums(xList, yList, storyList);
		if (issues.length) {
			append(center, $('.sa-datum-validation-banner', undefined, `⚠ ${issues.join(' · ')}`));
		}
		const planCard = append(center, $('.sa-datum-card'));
		const planHdr = append(planCard, $('.sa-datum-card-header'));
		append(planHdr, $('span.sa-datum-card-title', undefined, localize('datum.planPreview', "Plan Grid Preview (Linear / Rotated / Radial)")));
		const planCtrls = append(planHdr, $('.sa-datum-sec-btns'));
		const bubbleBtn = append(planCtrls, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button', title: localize('datum.bubbleTip', "Cycle Grid Bubble Display (Start / Both / End / None)") }, localize('datum.bubbles', "Bubbles: {0}", this.bubbleMode)));
		this.viewDisposables.add(addDisposableListener(bubbleBtn, EventType.CLICK, () => {
			const modes: readonly ('start' | 'both' | 'end' | 'none')[] = ['start', 'both', 'end', 'none'];
			this.bubbleMode = modes[(modes.indexOf(this.bubbleMode) + 1) % modes.length];
			bubbleBtn.textContent = localize('datum.bubbles', "Bubbles: {0}", this.bubbleMode);
			this.drawDatumPreviews();
		}));
		const dimBtn = append(planCtrls, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, this.showDatumDims ? localize('datum.dimsOn', "Dims: On") : localize('datum.dimsOff', "Dims: Off")));
		this.viewDisposables.add(addDisposableListener(dimBtn, EventType.CLICK, () => {
			this.showDatumDims = !this.showDatumDims;
			dimBtn.textContent = this.showDatumDims ? localize('datum.dimsOn', "Dims: On") : localize('datum.dimsOff', "Dims: Off");
			this.drawDatumPreviews();
		}));
		this.planCanvas = append(planCard, $<HTMLCanvasElement>('canvas.sa-datum-canvas', { width: 560, height: 240 }));
		this.viewDisposables.add(addDisposableListener(this.planCanvas, EventType.CLICK, e => this.handlePlanCanvasClick(e)));

		const elevCard = append(center, $('.sa-datum-card'));
		const elevHdr = append(elevCard, $('.sa-datum-card-header'));
		append(elevHdr, $('span.sa-datum-card-title', undefined, localize('datum.elevPreview', "Story Elevation Preview (Click Level to Inspect)")));
		append(elevHdr, $('span.sa-datum-card-meta', undefined, localize('datum.elevMeta', "Auto story heights")));
		this.elevCanvas = append(elevCard, $<HTMLCanvasElement>('canvas.sa-datum-canvas', { width: 560, height: 240 }));
		this.viewDisposables.add(addDisposableListener(this.elevCanvas, EventType.CLICK, e => this.handleElevCanvasClick(e)));

		// ── RIGHT PANE: Live Datum Properties Inspector ──
		const right = append(shell, $('.sa-datum-pane.sa-datum-inspector'));
		const rightHdr = append(right, $('.sa-datum-pane-hdr'));
		append(rightHdr, $('span.sa-datum-pane-title', undefined, localize('datum.properties', "Datum Properties")));
		const openBtn = append(rightHdr, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, localize('datum.openPlan', "Open Plan")));
		this.viewDisposables.add(addDisposableListener(openBtn, EventType.CLICK, () => void this.openFloorPlan()));
		const inspBody = append(right, $('.sa-datum-pane-body.sa-datum-insp-body'));
		this.renderDatumInspector(inspBody, xList, yList, sysList, storyList, heightByIdx);
	}

	private renderDatumInspector(body: HTMLElement, xList: JsonObject[], yList: JsonObject[], sysList: JsonObject[], storyList: JsonObject[], heightByIdx: ReadonlyMap<number, number>): void {
		const sel = this.datumSelection;
		const addField = (label: string, value: string, type: 'text' | 'number', onCommit: (val: string) => void) => {
			const grp = append(body, $('.sa-datum-field'));
			append(grp, $('label.sa-datum-field-lbl', undefined, label));
			const inp = append(grp, $<HTMLInputElement>('input.sa-datum-input', { type, value }));
			this.viewDisposables.add(addDisposableListener(inp, EventType.CHANGE, () => onCommit(inp.value)));
		};

		if (sel && (sel.kind === 'gridX' || sel.kind === 'gridY')) {
			const list = sel.kind === 'gridX' ? xList : yList;
			const g = list[sel.index];
			if (g) {
				append(body, $('.sa-datum-insp-heading', undefined, sel.kind === 'gridX' ? localize('datum.editX', "X Grid Line") : localize('datum.editY', "Y Grid Line")));
				addField(localize('datum.fldLabel', "Grid Label"), String(g.label ?? ''), 'text', v => {
					g.label = v.trim() || String(g.label ?? '');
					this.changed(false);
					this.render();
				});
				addField(localize('datum.fldPos', "Position (mm)"), String(Number(g.position) || 0), 'number', v => {
					const n = Number(v);
					if (!Number.isNaN(n)) {
						g.position = n;
						this.changed(false);
						this.drawDatumPreviews();
						this.renderSummary();
					}
				});
				const del = append(body, $<HTMLButtonElement>('button.sa-datum-danger-btn', { type: 'button' }, localize('datum.deleteGrid', "Delete Grid Line")));
				this.viewDisposables.add(addDisposableListener(del, EventType.CLICK, () => {
					const path = sel.kind === 'gridX' ? 'grids.x' : 'grids.y';
					void this.confirmRemove(path, g).then(ok => {
						if (ok) {
							list.splice(sel.index, 1);
							this.datumSelection = undefined;
							this.changed(true);
						}
					});
				}));
				return;
			}
		}

		if (sel && sel.kind === 'system' && sysList[sel.index]) {
			const s = sysList[sel.index];
			const origin = Array.isArray(s.origin) && s.origin.length >= 2 ? [Number(s.origin[0]) || 0, Number(s.origin[1]) || 0] : [0, 0];
			append(body, $('.sa-datum-insp-heading', undefined, localize('datum.editSys', "Grid System ({0})", String(s.kind ?? 'orthogonal'))));
			addField(localize('datum.fldSysName', "System Name"), String(s.name ?? s.id ?? ''), 'text', v => {
				s.name = v.trim();
				this.changed(false);
				this.render();
			});
			addField(localize('datum.fldOriginX', "Origin Offset X (mm)"), String(origin[0]), 'number', v => {
				const n = Number(v);
				if (!Number.isNaN(n)) {
					s.origin = [n, origin[1]];
					this.changed(false);
					this.drawDatumPreviews();
				}
			});
			addField(localize('datum.fldOriginY', "Origin Offset Y (mm)"), String(origin[1]), 'number', v => {
				const n = Number(v);
				if (!Number.isNaN(n)) {
					s.origin = [origin[0], n];
					this.changed(false);
					this.drawDatumPreviews();
				}
			});
			if (s.kind !== 'radial') {
				addField(localize('datum.fldAngle', "Rotation Angle (°)"), String(Number(s.angle) || 0), 'number', v => {
					const n = Number(v);
					if (!Number.isNaN(n)) {
						s.angle = n;
						this.changed(false);
						this.drawDatumPreviews();
					}
				});
			}
			const del = append(body, $<HTMLButtonElement>('button.sa-datum-danger-btn', { type: 'button' }, localize('datum.deleteSys', "Delete Grid System")));
			this.viewDisposables.add(addDisposableListener(del, EventType.CLICK, () => {
				void this.confirmRemove('grids.systems', s).then(ok => {
					if (ok) {
						sysList.splice(sel.index, 1);
						this.datumSelection = undefined;
						this.changed(true);
					}
				});
			}));
			return;
		}

		if (sel && sel.kind === 'story' && storyList[sel.index]) {
			const st = storyList[sel.index];
			append(body, $('.sa-datum-insp-heading', undefined, localize('datum.editStory', "Story / Level")));
			addField(localize('datum.fldStoryId', "Story ID"), String(st.id ?? ''), 'text', v => {
				st.id = v.trim() || String(st.id ?? '');
				this.changed(false);
				this.render();
			});
			addField(localize('datum.fldStoryName', "Story Name"), String(st.name ?? ''), 'text', v => {
				st.name = v.trim();
				this.changed(false);
				this.render();
			});
			addField(localize('datum.fldElev', "Elevation (mm)"), String(Number(st.elevation) || 0), 'number', v => {
				const n = Number(v);
				if (!Number.isNaN(n)) {
					this.noteElevationEdit(`stories.${sel.index}.elevation`);
					st.elevation = n;
					this.changed(false);
					this.renderStatus();
					this.render();
				}
			});
			// Similar To (Typical Floor Master) selector
			const candidates = this.similarCandidates(st);
			const simGrp = append(body, $('.sa-datum-field'));
			append(simGrp, $('label.sa-datum-field-lbl', undefined, localize('datum.fldSimilar', "Typical / Similar To")));
			const simSel = append(simGrp, $<HTMLSelectElement>('select.sa-datum-input'));
			append(simSel, $('option', { value: '' }, localize('datum.simNone', "None (Independent / Master)")));
			for (const cid of candidates) {
				const opt = append(simSel, $('option', { value: cid }, cid));
				if (String(st.similarTo ?? '') === cid) { (opt as HTMLOptionElement).selected = true; }
			}
			this.viewDisposables.add(addDisposableListener(simSel, EventType.CHANGE, () => {
				if (simSel.value) { st.similarTo = simSel.value; }
				else { delete st.similarTo; }
				this.changed(false);
				this.render();
			}));

			const dh = heightByIdx.get(sel.index);
			if (dh !== undefined) {
				append(body, $('.sa-datum-info-pill', undefined, localize('datum.autoHeight', "Auto Story Height: {0} mm", formatMm(dh))));
			}
			const shift = this.storyShift();
			if (shift) {
				const shiftBtn = append(body, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, localize('datum.shiftAbove', "Shift {0} Stories Above by {1} mm", shift.above.length, (shift.delta > 0 ? '+' : '') + shift.delta)));
				this.viewDisposables.add(addDisposableListener(shiftBtn, EventType.CLICK, () => this.shiftStoriesAbove()));
			}
			const copyBtn = append(body, $<HTMLButtonElement>('button.sa-datum-mini-btn', { type: 'button' }, localize('datum.copyStory', "Duplicate Story Above")));
			this.viewDisposables.add(addDisposableListener(copyBtn, EventType.CLICK, () => {
				const next = nextStory(this.stories, n => localize('building.levelName', "Level {0}", n));
				storyList.push({ ...next, ...(st.id ? { similarTo: String(st.id) } : {}) });
				this.datumSelection = { kind: 'story', index: storyList.length - 1 };
				this.changed(true);
			}));
			const del = append(body, $<HTMLButtonElement>('button.sa-datum-danger-btn', { type: 'button' }, localize('datum.deleteStory', "Delete Story")));
			this.viewDisposables.add(addDisposableListener(del, EventType.CLICK, () => {
				void this.confirmRemove('stories', st).then(ok => {
					if (ok) {
						storyList.splice(sel.index, 1);
						this.datumSelection = undefined;
						this.changed(true);
					}
				});
			}));
			return;
		}

		// Default overview when no item is selected
		append(body, $('.sa-datum-insp-heading', undefined, localize('datum.overview', "Building Datum Summary")));
		append(body, $('.sa-datum-hint', undefined, localize('datum.selectHint', "Select any grid line, grid system, or story on the left to inspect and edit its properties live.")));
		const xs = [...this.grids.x].sort((a, b) => a.position - b.position);
		const ys = [...this.grids.y].sort((a, b) => a.position - b.position);
		const sts = [...this.stories].sort((a, b) => a.elevation - b.elevation);
		const spanX = xs.length >= 2 ? xs[xs.length - 1].position - xs[0].position : 0;
		const spanY = ys.length >= 2 ? ys[ys.length - 1].position - ys[0].position : 0;
		const totalH = sts.length >= 2 ? sts[sts.length - 1].elevation - sts[0].elevation : 0;
		append(body, $('.sa-datum-info-pill', undefined, localize('datum.footprint', "Footprint: {0} × {1} mm", formatMm(spanX), formatMm(spanY))));
		append(body, $('.sa-datum-info-pill', undefined, localize('datum.totalHeight', "Total Height: {0} mm ({1} levels)", formatMm(totalH), sts.length)));
	}

	private drawDatumPreviews(): void {
		if (!this.document) {
			return;
		}
		const isDark = this.themeService.getColorTheme().type === 'dark' || this.themeService.getColorTheme().type === 'hcDark';
		const palette = isDark
			? { bg: '#181a1f', grid: '#4a5568', accent: '#60a5fa', text: '#e2e8f0', muted: '#94a3b8', bubbleBg: '#1e293b', bubbleBorder: '#60a5fa', level: '#38bdf8' }
			: { bg: '#ffffff', grid: '#94a3b8', accent: '#0f6cbd', text: '#1e293b', muted: '#64748b', bubbleBg: '#eff6ff', bubbleBorder: '#0f6cbd', level: '#0f6cbd' };
		this.drawPlanCanvas(palette);
		this.drawElevationCanvas(palette);
	}

	private drawPlanCanvas(p: { bg: string; grid: string; accent: string; text: string; muted: string; bubbleBg: string; bubbleBorder: string; level: string }): void {
		const canvas = this.planCanvas;
		const ctx = canvas?.getContext('2d');
		if (!canvas || !ctx) {
			return;
		}
		const w = canvas.width;
		const h = canvas.height;
		ctx.clearRect(0, 0, w, h);
		ctx.fillStyle = p.bg;
		ctx.fillRect(0, 0, w, h);

		const xs = [...this.grids.x].sort((a, b) => a.position - b.position);
		const ys = [...this.grids.y].sort((a, b) => a.position - b.position);
		if (!xs.length && !ys.length) {
			ctx.fillStyle = p.muted;
			ctx.font = '12px sans-serif';
			ctx.fillText(localize('datum.noGrids', "Add X and Y grid lines below to preview plan layout."), 16, h / 2);
			return;
		}

		const minX = xs.length ? xs[0].position : 0;
		const maxX = xs.length > 1 ? xs[xs.length - 1].position : minX + 10000;
		const minY = ys.length ? ys[0].position : 0;
		const maxY = ys.length > 1 ? ys[ys.length - 1].position : minY + 10000;
		const padL = 48, padR = 26, padT = 34, padB = 28;
		const spanX = Math.max(1, maxX - minX);
		const spanY = Math.max(1, maxY - minY);
		const scale = Math.min((w - padL - padR) / spanX, (h - padT - padB) / spanY);
		const ox = padL + ((w - padL - padR) - spanX * scale) / 2;
		const oy = padT + ((h - padT - padB) - spanY * scale) / 2;
		const toX = (mm: number) => ox + (mm - minX) * scale;
		const toY = (mm: number) => oy + (maxY - mm) * scale;

		ctx.strokeStyle = p.grid;
		ctx.lineWidth = 1;
		ctx.setLineDash([5, 3]);
		for (const gx of xs) {
			const cx = toX(gx.position);
			ctx.beginPath();
			ctx.moveTo(cx, padT - 6);
			ctx.lineTo(cx, h - padB + 6);
			ctx.stroke();
		}
		for (const gy of ys) {
			const cy = toY(gy.position);
			ctx.beginPath();
			ctx.moveTo(padL - 6, cy);
			ctx.lineTo(w - padR + 6, cy);
			ctx.stroke();
		}
		ctx.setLineDash([]);

		// Additional Grid Systems (Radial rings/rays + Rotated linear axes)
		const gridsObj = isObject(this.document?.grids) ? this.document.grids : undefined;
		const systems = Array.isArray(gridsObj?.systems) ? (gridsObj.systems as JsonObject[]) : [];
		for (const sys of systems) {
			const o = Array.isArray(sys.origin) && sys.origin.length >= 2 ? [Number(sys.origin[0]) || 0, Number(sys.origin[1]) || 0] : [minX + spanX / 2, minY + spanY / 2];
			const cx0 = toX(o[0]);
			const cy0 = toY(o[1]);
			ctx.strokeStyle = p.accent;
			ctx.lineWidth = 1;
			ctx.setLineDash([3, 3]);
			if (sys.kind === 'radial') {
				const rings = Array.isArray(sys.rings) ? (sys.rings as JsonObject[]) : [{ radius: 4000 }, { radius: 8000 }];
				let maxR = 4000;
				for (const r of rings) {
					const rad = Math.max(500, Number(r.radius) || 4000);
					maxR = Math.max(maxR, rad);
					ctx.beginPath();
					ctx.arc(cx0, cy0, rad * scale, 0, Math.PI * 2);
					ctx.stroke();
				}
				const rays = Array.isArray(sys.rays) ? (sys.rays as JsonObject[]) : [{ angle: 0 }, { angle: 45 }, { angle: 90 }, { angle: 135 }];
				for (const ray of rays) {
					const a = ((Number(ray.angle) || 0) * Math.PI) / 180;
					ctx.beginPath();
					ctx.moveTo(cx0, cy0);
					ctx.lineTo(cx0 + Math.cos(a) * maxR * scale, cy0 - Math.sin(a) * maxR * scale);
					ctx.stroke();
				}
			} else {
				const a = ((Number(sys.angle) || 0) * Math.PI) / 180;
				const len = Math.max(spanX, spanY) * 0.45 * scale;
				ctx.beginPath();
				ctx.moveTo(cx0 - Math.cos(a) * len, cy0 + Math.sin(a) * len);
				ctx.lineTo(cx0 + Math.cos(a) * len, cy0 - Math.sin(a) * len);
				ctx.stroke();
			}
			ctx.setLineDash([]);
		}

		// Grid bubbles (respecting bubbleMode)
		const drawBubble = (x: number, y: number, lbl: string) => {
			ctx.fillStyle = p.bubbleBg;
			ctx.strokeStyle = p.bubbleBorder;
			ctx.beginPath();
			ctx.arc(x, y, 10, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
			ctx.fillStyle = p.text;
			ctx.fillText(lbl, x, y);
		};
		ctx.font = '600 10px sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		if (this.bubbleMode !== 'none') {
			for (const gx of xs) {
				const cx = toX(gx.position);
				if (this.bubbleMode === 'start' || this.bubbleMode === 'both') { drawBubble(cx, 16, gx.label); }
				if (this.bubbleMode === 'end' || this.bubbleMode === 'both') { drawBubble(cx, h - 14, gx.label); }
			}
			for (const gy of ys) {
				const cy = toY(gy.position);
				if (this.bubbleMode === 'start' || this.bubbleMode === 'both') { drawBubble(20, cy, gy.label); }
				if (this.bubbleMode === 'end' || this.bubbleMode === 'both') { drawBubble(w - 14, cy, gy.label); }
			}
		}

		// Auto-dimension spacing labels along bottom
		if (this.showDatumDims) {
			ctx.fillStyle = p.muted;
			ctx.font = '10px sans-serif';
			for (let i = 1; i < xs.length; i++) {
				const mid = (toX(xs[i - 1].position) + toX(xs[i].position)) / 2;
				ctx.fillText(formatMm(xs[i].position - xs[i - 1].position), mid, h - 10);
			}
		}
	}

	private validateDatums(xList: readonly JsonObject[], yList: readonly JsonObject[], storyList: readonly JsonObject[]): string[] {
		const out: string[] = [];
		const seenLabels = new Set<string>();
		for (const g of [...xList, ...yList]) {
			const lbl = String(g.label ?? '').trim();
			if (!lbl) { out.push(localize('datum.valEmptyLbl', "Grid line missing label")); }
			else if (seenLabels.has(lbl)) { out.push(localize('datum.valDupLbl', "Duplicate grid label '{0}'", lbl)); }
			seenLabels.add(lbl);
		}
		const sortedStories = [...storyList].sort((a, b) => (Number(a.elevation) || 0) - (Number(b.elevation) || 0));
		for (let i = 1; i < sortedStories.length; i++) {
			if ((Number(sortedStories[i].elevation) || 0) === (Number(sortedStories[i - 1].elevation) || 0)) {
				out.push(localize('datum.valDupElev', "Duplicate elevation at {0} mm", String(sortedStories[i].elevation ?? 0)));
			}
		}
		return out.slice(0, 3);
	}

	private handlePlanCanvasClick(e: MouseEvent): void {
		const canvas = this.planCanvas;
		if (!canvas) { return; }
		const rect = canvas.getBoundingClientRect();
		const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
		const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
		const xs = this.grids.x;
		const ys = this.grids.y;
		if (!xs.length && !ys.length) { return; }
		const minX = xs.length ? Math.min(...xs.map(g => g.position)) : 0;
		const maxX = xs.length > 1 ? Math.max(...xs.map(g => g.position)) : minX + 10000;
		const minY = ys.length ? Math.min(...ys.map(g => g.position)) : 0;
		const maxY = ys.length > 1 ? Math.max(...ys.map(g => g.position)) : minY + 10000;
		const padL = 48, padR = 26, padT = 34, padB = 28;
		const spanX = Math.max(1, maxX - minX);
		const spanY = Math.max(1, maxY - minY);
		const scale = Math.min((canvas.width - padL - padR) / spanX, (canvas.height - padT - padB) / spanY);
		const ox = padL + ((canvas.width - padL - padR) - spanX * scale) / 2;
		const oy = padT + ((canvas.height - padT - padB) - spanY * scale) / 2;
		let best: { kind: 'gridX' | 'gridY'; index: number; dist: number } | undefined;
		xs.forEach((g, idx) => {
			const d = Math.abs(px - (ox + (g.position - minX) * scale));
			if (d < 14 && (!best || d < best.dist)) { best = { kind: 'gridX', index: idx, dist: d }; }
		});
		ys.forEach((g, idx) => {
			const d = Math.abs(py - (oy + (maxY - g.position) * scale));
			if (d < 14 && (!best || d < best.dist)) { best = { kind: 'gridY', index: idx, dist: d }; }
		});
		if (best) {
			this.datumSelection = { kind: best.kind, index: best.index };
			this.render();
		}
	}

	private handleElevCanvasClick(e: MouseEvent): void {
		const canvas = this.elevCanvas;
		if (!canvas || !this.stories.length) { return; }
		const rect = canvas.getBoundingClientRect();
		const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
		const minZ = Math.min(...this.stories.map(s => s.elevation));
		const maxZ = this.stories.length > 1 ? Math.max(...this.stories.map(s => s.elevation)) : minZ + 3200;
		const spanZ = Math.max(1, maxZ - minZ);
		const padT = 22, padB = 22;
		let bestIdx = -1;
		let bestDist = 18;
		this.stories.forEach((s, idx) => {
			const sy = canvas.height - padB - ((s.elevation - minZ) / spanZ) * (canvas.height - padT - padB);
			const d = Math.abs(py - sy);
			if (d < bestDist) { bestDist = d; bestIdx = idx; }
		});
		if (bestIdx >= 0) {
			this.datumSelection = { kind: 'story', index: bestIdx };
			this.render();
		}
	}

	private drawElevationCanvas(p: { bg: string; grid: string; accent: string; text: string; muted: string; bubbleBg: string; bubbleBorder: string; level: string }): void {
		const canvas = this.elevCanvas;
		const ctx = canvas?.getContext('2d');
		if (!canvas || !ctx) {
			return;
		}
		const w = canvas.width;
		const h = canvas.height;
		ctx.clearRect(0, 0, w, h);
		ctx.fillStyle = p.bg;
		ctx.fillRect(0, 0, w, h);

		const stories = [...this.stories].sort((a, b) => a.elevation - b.elevation);
		if (!stories.length) {
			ctx.fillStyle = p.muted;
			ctx.font = '12px sans-serif';
			ctx.fillText(localize('datum.noStories', "Add stories below to preview building elevation."), 16, h / 2);
			return;
		}

		const minZ = stories[0].elevation;
		const maxZ = stories.length > 1 ? stories[stories.length - 1].elevation : minZ + 3200;
		const spanZ = Math.max(1, maxZ - minZ);
		const padT = 22, padB = 22;
		const toY = (z: number) => h - padB - ((z - minZ) / spanZ) * (h - padT - padB);

		// Building massing silhouette
		const bx = 92, bw = 180;
		const topY = toY(maxZ), botY = toY(minZ);
		ctx.fillStyle = p.bubbleBg;
		ctx.strokeStyle = p.grid;
		ctx.lineWidth = 1;
		ctx.fillRect(bx, topY, bw, Math.max(4, botY - topY));
		ctx.strokeRect(bx, topY, bw, Math.max(4, botY - topY));

		for (let i = 0; i < stories.length; i++) {
			const st = stories[i];
			const y = toY(st.elevation);
			ctx.strokeStyle = p.level;
			ctx.lineWidth = i === 0 ? 1.8 : 1;
			ctx.beginPath();
			ctx.moveTo(60, y);
			ctx.lineTo(w - 16, y);
			ctx.stroke();

			// Story name on left
			ctx.fillStyle = p.text;
			ctx.font = '600 10px sans-serif';
			ctx.textAlign = 'right';
			ctx.textBaseline = 'middle';
			ctx.fillText(st.name || st.id, 54, y);

			// Elevation on right
			ctx.fillStyle = p.muted;
			ctx.font = '10px monospace';
			ctx.textAlign = 'left';
			const sign = st.elevation >= 0 ? '+' : '';
			const sim = st.similarTo ? ` (~${st.similarTo})` : '';
			ctx.fillText(`${sign}${formatMm(st.elevation)} mm${sim}`, bx + bw + 12, y - 5);

			// Auto-calculated story height between this level and the one below
			if (i > 0) {
				const prevY = toY(stories[i - 1].elevation);
				const dh = st.elevation - stories[i - 1].elevation;
				if (prevY - y >= 14) {
					ctx.fillStyle = p.accent;
					ctx.font = '600 9px sans-serif';
					ctx.textAlign = 'center';
					ctx.fillText(`h = ${formatMm(dh)} mm`, bx + bw / 2, (y + prevY) / 2);
				}
			}
		}
	}

	protected renderProblems(): void {
		const box = this.problemBox;
		if (!box) {
			return;
		}
		clearNode(box);
		box.classList.toggle('visible', this.problems.length > 0);
		for (const problem of this.problems) {
			const row = append(box, $('.library-problem'));
			append(row, $(`span${ThemeIcon.asCSSSelector(Codicon.warning)}`));
			append(row, $('span', undefined, problem.message));
		}
		this.renderStatus();
	}

	/** What the grids are for, or how many problems there are. */
	private renderStatus(): void {
		const count = this.problems.length;
		const unsaved = !!this.resource && this.textFiles.isDirty(this.resource);
		const shift = count ? undefined : this.storyShift();
		if (shift) {
			const amount = (shift.delta > 0 ? '+' : '') + shift.delta;
			this.documentFrame?.setStatus({
				severity: 'info',
				text: localize('grids.shiftOffer', "{0} moved by {1} mm; the {2} stories above kept their elevations.", this.stories[this.elevationEdit!.index]?.name ?? '', amount, shift.above.length),
				link: { label: localize('grids.shiftStories', "Move Them by {0} mm", amount), run: () => this.shiftStoriesAbove() },
			});
			return;
		}
		this.documentFrame?.setStatus(count
			? { severity: 'warning', text: count === 1 ? localize('grids.oneProblem', "1 problem: {0}", this.problems[0].message) : localize('grids.problems', "{0} problems. {1}", count, this.problems[0].message) }
			: this.changeNote
				? { severity: 'info', text: this.changeNote, link: { label: localize('grids.openFloorPlan', "Open in Floor Plan"), run: () => void this.openFloorPlan() } }
				: {
					text: unsaved
						? localize('grids.statusUnsaved', "Not saved yet: saved together with the Floor Plan (Ctrl+S), which has unsaved edits too.")
						: localize('grids.status', "Columns, beams, walls, slabs and footings are placed on these grids and stories in the Floor Plan."),
					link: { label: localize('grids.openFloorPlan', "Open in Floor Plan"), run: () => void this.openFloorPlan() },
				});
	}

	/** Spacings and story heights, derived from positions and elevations, in the properties panel. */
	private renderSummary(): void {
		const box = this.documentFrame?.properties;
		if (!box) {
			return;
		}
		clearNode(box);
		if (!this.document) {
			return;
		}
		const spacings = (lines: IGridLine[]) => {
			const sorted = [...lines].sort((a, b) => a.position - b.position);
			return sorted.slice(1).map((line, i) => `${sorted[i].label}–${line.label} ${formatMm(line.position - sorted[i].position)}`).join(', ') || '—';
		};
		const stories = [...this.stories].sort((a, b) => a.elevation - b.elevation);
		const heights = stories.slice(1).map((story, i) => `${stories[i].name} → ${story.name} ${formatMm(story.elevation - stories[i].elevation)}`).join(', ') || '—';
		const members = MEMBER_LISTS.map(key => {
			const list = this.document?.[key];
			return Array.isArray(list) ? list.length : 0;
		}).reduce((a, b) => a + b, 0);

		const item = (label: string, value: string) => {
			append(box, $('.sa-props-heading', undefined, label));
			append(box, $('.sa-props-note.grids-summary-value', undefined, value));
		};
		item(localize('building.xSpacing', "X spacing (mm)"), spacings(this.grids.x));
		item(localize('building.ySpacing', "Y spacing (mm)"), spacings(this.grids.y));
		const systems = isObject(this.document.grids) && Array.isArray(this.document.grids.systems) ? this.document.grids.systems.filter(isObject) : [];
		if (systems.length) {
			const kinds: Record<string, string> = {
				orthogonal: localize('building.systemOrthogonal', "orthogonal"),
				radial: localize('building.systemRadial', "radial"),
				lines: localize('building.systemLines', "angled lines"),
			};
			item(localize('building.gridSystems', "Other grid systems"), systems.map(s => `${s.name || s.id}: ${kinds[String(s.kind)] ?? s.kind}${s.kind !== 'lines' ? ` ${Number(s.angle) || 0}°` : ''}`).join(', '));
		}
		item(localize('building.storyHeights', "Story heights (mm)"), heights);
		const row = append(box, $('.sa-props-row.grids-members'));
		append(row, $('span.name', undefined, localize('building.members', "Placed members")));
		append(row, $('span.value', undefined, String(members)));
	}
}

/** Ctrl+Z / Ctrl+Y in Grids & Stories undo and redo its edits (outside a field, which undoes its own typing). */
function undoRedo(accessor: ServicesAccessor, redo: boolean): boolean | Promise<void> {
	const pane = accessor.get(IEditorService).activeEditorPane;
	if (!(pane instanceof GridsEditor) || isEditableElement(getActiveElement() as HTMLElement)) {
		return false;
	}
	return pane.undoRedo(redo);
}

UndoCommand.addImplementation(110, 'saengine-grids', accessor => undoRedo(accessor, false));
RedoCommand.addImplementation(110, 'saengine-grids', accessor => undoRedo(accessor, true));
