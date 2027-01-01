/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CadEditor as CadEditorApi } from '@saengine/cad-editor';
import { $, addDisposableListener, append, EventType } from '../../../../base/browser/dom.js';
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuItemAction, MenuRegistry, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { ActiveEditorContext } from '../../../common/contextkeys.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ARCHITECTURE_WHEN, CAD_ONLY_WHEN, DRAFT_WHEN, DraftActiveContext, FLOOR_PLAN_WHEN, registerRibbonGroupLabel, registerRibbonGroupPriority, registerRibbonGroupWhen, registerRibbonItemHint, RibbonMenus } from '../../saengineRibbon/browser/ribbonRegistry.js';
import { executeActiveCadCommand, getActiveCadEditor, getActiveCadEditorPane, onDidChangeActiveCadEditor } from './activeCadEditor.js';
import { ArchitectureEditor } from './architectureEditor.js';
import { CAD_DRAFT_COMMANDS, DRAFT_RIBBON_GROUPS, DRAFT_RIBBON_SUBMENUS, ICadDraftCommandSpec } from './cadDraftCommands.js';
import { isLightCanvas } from './cadHost.js';
import { aciToCss, pickCadLayer } from './floorPlanCadBar.js';
import { FloorPlanEditor } from './floorPlanEditor.js';

const CAD_CATEGORY = localize2('saengine.cad.category', "CAD");
const CAD_STANDALONE_EDITOR_ID = 'workbench.editor.saengine.cad';
const CAD_TAB_MENUS = new Set([
	RibbonMenus.Home,
	RibbonMenus.Insert,
	RibbonMenus.Draft,
	RibbonMenus.Annotate,
	RibbonMenus.Parametric,
	RibbonMenus.View,
	RibbonMenus.Manage,
	RibbonMenus.Output,
	RibbonMenus.Raster,
	RibbonMenus.ExpressTools,
	RibbonMenus.AddIns,
	RibbonMenus.ArchitectureRender,
]);

const MIRROR_TO_HOME_GROUPS = new Set(['1_Draw', '2_Modify']);

// Keep AutoCAD Home -> Draw & Modify compact so Line, Polyline, Circle, Arc, Rectangle, Polygon,
// Ellipse, Spline, Hatch, Move, Copy, Rotate, Mirror, Offset, Trim, Extend, Fillet stay expanded.
const HOME_CORE_SUBMENU_IDS = new Set([
	'saengine.cad.circle',
	'saengine.cad.arc',
	'saengine.cad.hatch',
	'saengine.cad.arrayrect',
]);
const HOME_CORE_COMMAND_IDS = new Set([
	'saengine.cad.line',
	'saengine.cad.pline',
	'saengine.cad.rectang',
	'saengine.cad.polygon',
	'saengine.cad.ellipse',
	'saengine.cad.spline',
	'saengine.cad.point',
	'saengine.cad.move',
	'saengine.cad.copy',
	'saengine.cad.trim',
	'saengine.cad.rotate',
	'saengine.cad.mirror',
	'saengine.cad.scale',
	'saengine.cad.stretch',
	'saengine.cad.offset',
	'saengine.cad.extend',
	'saengine.cad.fillet',
	'saengine.cad.chamfer',
	'saengine.cad.explode',
	'saengine.cad.erase',
	'saengine.cad.pedit',
	'saengine.cad.break',
]);

for (const group of DRAFT_RIBBON_GROUPS) {
	registerRibbonGroupLabel(group.key, group.label);
	registerRibbonGroupPriority(group.key, group.collapsePriority);
	if (group.when) {
		registerRibbonGroupWhen(group.menuId, group.raw, group.when);
	}
	if (group.menuId === RibbonMenus.Draft && MIRROR_TO_HOME_GROUPS.has(group.raw)) {
		registerRibbonGroupWhen(RibbonMenus.Home, group.raw, FLOOR_PLAN_WHEN);
	}
}

for (const sub of DRAFT_RIBBON_SUBMENUS) {
	const mirrorToHome = sub.menuId === RibbonMenus.Draft && !sub.extraMenu && MIRROR_TO_HOME_GROUPS.has(sub.group) && HOME_CORE_SUBMENU_IDS.has(sub.primaryCommandId);
	MenuRegistry.appendMenuItem(sub.menuId, {
		group: sub.group,
		order: sub.order,
		submenu: sub.submenu,
		title: sub.title,
		icon: sub.icon,
		isSplitButton: true,
		when: mirrorToHome ? CAD_ONLY_WHEN : sub.when,
	});
	registerRibbonItemHint(sub.submenu.id, {
		size: sub.size,
		label: sub.title,
		primaryCommandId: sub.primaryCommandId,
	}, sub.menuId);
	if (mirrorToHome) {
		MenuRegistry.appendMenuItem(RibbonMenus.Home, {
			group: sub.group,
			order: sub.order,
			submenu: sub.submenu,
			title: sub.title,
			icon: sub.icon,
			isSplitButton: true,
			when: FLOOR_PLAN_WHEN,
		});
		registerRibbonItemHint(sub.submenu.id, {
			size: sub.size,
			label: sub.title,
			primaryCommandId: sub.primaryCommandId,
		}, RibbonMenus.Home);
	}
	if (sub.extraMenu) {
		MenuRegistry.appendMenuItem(sub.extraMenu.menuId, {
			group: sub.extraMenu.group,
			order: sub.extraMenu.order,
			submenu: sub.submenu,
			title: sub.title,
			icon: sub.icon,
			isSplitButton: true,
			when: sub.extraMenu.when,
		});
		registerRibbonItemHint(sub.submenu.id, {
			size: sub.extraMenu.size ?? sub.size,
			label: sub.title,
			primaryCommandId: sub.primaryCommandId,
		}, sub.extraMenu.menuId);
	}
}

function registerCadDraftCommand(spec: ICadDraftCommandSpec): void {
	const mirrorToHome = spec.menuId === RibbonMenus.Draft && !spec.extraMenu && MIRROR_TO_HOME_GROUPS.has(spec.group) && HOME_CORE_COMMAND_IDS.has(spec.id);
	const menus = spec.extraMenu
		? [
			{ id: spec.menuId, group: spec.group, order: spec.order, when: spec.when },
			{ id: spec.extraMenu.menuId, group: spec.extraMenu.group, order: spec.extraMenu.order, when: spec.extraMenu.when },
		]
		: mirrorToHome
			? [
				{ id: spec.menuId, group: spec.group, order: spec.order, when: CAD_ONLY_WHEN },
				{ id: RibbonMenus.Home, group: spec.group, order: spec.order, when: FLOOR_PLAN_WHEN },
			]
			: { id: spec.menuId, group: spec.group, order: spec.order, when: spec.when };
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: spec.id,
				title: spec.title,
				category: CAD_CATEGORY,
				icon: spec.icon,
				tooltip: spec.tooltip,
				metadata: { description: spec.tooltip },
				f1: true,
				precondition: DraftActiveContext,
				menu: menus,
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			await executeActiveCadCommand(accessor.get(IEditorService), spec.cadCommand);
		}
	});

	if (CAD_TAB_MENUS.has(spec.menuId)) {
		registerRibbonItemHint(spec.id, {
			size: spec.size ?? 'small',
			label: spec.title.value,
		}, spec.menuId);
	}
	if (mirrorToHome) {
		registerRibbonItemHint(spec.id, {
			size: spec.size ?? 'small',
			label: spec.title.value,
		}, RibbonMenus.Home);
	}
	if (spec.extraMenu && CAD_TAB_MENUS.has(spec.extraMenu.menuId)) {
		registerRibbonItemHint(spec.id, {
			size: spec.extraMenu.size ?? spec.size ?? 'small',
			label: spec.title.value,
		}, spec.extraMenu.menuId);
	}
}

for (const spec of CAD_DRAFT_COMMANDS) {
	registerCadDraftCommand(spec);
}

/** Renders the live Current Layer dropdown button inside Draft -> Layers reusing FloorPlanCadBar's layer list. */
function renderCurrentLayerDropdown(
	container: HTMLElement,
	instantiationService: IInstantiationService,
	action: MenuItemAction,
): IDisposable {
	const store = new DisposableStore();
	const editorService = instantiationService.invokeFunction(a => a.get(IEditorService));
	const themeService = instantiationService.invokeFunction(a => a.get(IThemeService));
	const hoverService = instantiationService.invokeFunction(a => a.get(IHoverService));

	const button = append(container, $<HTMLButtonElement>('button.sa-ribbon-btn.sa-ribbon-btn-small.sa-ribbon-layer-select'));
	button.type = 'button';
	button.setAttribute('aria-haspopup', 'listbox');
	const swatch = append(button, $('span.sa-ribbon-layer-swatch'));
	const labelEl = append(button, $('span.sa-ribbon-layer-name', undefined, '0'));
	append(button, $(`span.sa-ribbon-layer-caret${ThemeIcon.asCSSSelector(Codicon.chevronDown)}`)).setAttribute('aria-hidden', 'true');

	const editorListeners = store.add(new MutableDisposable<DisposableStore>());
	const hover = store.add(new MutableDisposable<IDisposable>());
	let boundEditor: CadEditorApi | undefined;

	const updateDisplay = () => {
		const editor = getActiveCadEditor(editorService);
		const isLight = isLightCanvas(themeService.getColorTheme());
		if (!editor) {
			labelEl.textContent = '0';
			swatch.style.background = 'transparent';
			button.setAttribute('aria-disabled', 'true');
			button.classList.add('sa-ribbon-disabled');
			const tip = localize('cad.currentLayer.none', "Current Layer (CLAYER): No active CAD drawing");
			button.setAttribute('aria-label', tip);
			hover.value = hoverService.setupManagedHover(getDefaultHoverDelegate('element'), button, tip);
			return;
		}
		button.removeAttribute('aria-disabled');
		button.classList.remove('sa-ribbon-disabled');
		try {
			const currentName = editor.layers.current();
			const props = editor.properties.get();
			const layer = editor.layers.list().find(l => l.name === currentName);
			const displayName = props.layer === 'varies' ? '*VARIES*' : currentName;
			labelEl.textContent = displayName;
			swatch.style.background = layer ? aciToCss(layer.color, isLight) : 'transparent';
			const tip = localize('cad.currentLayer.tip', "Current Layer / Move Selection to Layer ({0}) — CLAYER", currentName);
			button.setAttribute('aria-label', tip);
			hover.value = hoverService.setupManagedHover(getDefaultHoverDelegate('element'), button, tip);
		} catch {
			labelEl.textContent = '0';
			swatch.style.background = 'transparent';
		}
	};

	const bindEditor = () => {
		const editor = getActiveCadEditor(editorService);
		if (editor !== boundEditor) {
			boundEditor = editor;
			const sub = new DisposableStore();
			if (editor) {
				sub.add(toDisposable(editor.layers.onDidChangeLayers(updateDisplay)));
				sub.add(toDisposable(editor.selection.onDidChangeSelection(updateDisplay)));
				sub.add(toDisposable(editor.onDidChange(updateDisplay)));
			}
			editorListeners.value = sub;
		}
		updateDisplay();
	};

	store.add(editorService.onDidActiveEditorChange(bindEditor));
	store.add(onDidChangeActiveCadEditor(bindEditor));
	store.add(themeService.onDidColorThemeChange(updateDisplay));
	store.add(addDisposableListener(button, EventType.CLICK, () => {
		if (button.getAttribute('aria-disabled') === 'true') {
			return;
		}
		void action.run();
	}));

	bindEditor();
	return store;
}

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.cad.currentLayer',
			title: localize2('cad.cmd.currentLayer', "Current Layer"),
			category: CAD_CATEGORY,
			icon: Codicon.layersActive,
			tooltip: localize2('cad.tip.currentLayer', "Switch current drafting layer or move selected objects to a layer (CLAYER)"),
			metadata: { description: localize2('cad.meta.currentLayer', "Switch current drafting layer or move selected objects to a layer (CLAYER)") },
			f1: true,
			precondition: DraftActiveContext,
			menu: [
				{ id: RibbonMenus.Draft, group: '5_Layers', order: 2, when: CAD_ONLY_WHEN },
				{ id: RibbonMenus.Home, group: '8_Layers', order: 2, when: FLOOR_PLAN_WHEN },
			],
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const editorService = accessor.get(IEditorService);
		const pane = getActiveCadEditorPane(editorService);
		if (pane?.showCadLayerPicker) {
			await pane.showCadLayerPicker();
			return;
		}
		const editor = getActiveCadEditor(editorService);
		if (!editor) {
			return;
		}
		await pickCadLayer(editor, accessor.get(IQuickInputService), accessor.get(INotificationService));
	}
});

registerRibbonItemHint('saengine.cad.currentLayer', {
	size: 'small',
	renderCustom: renderCurrentLayerDropdown,
}, RibbonMenus.Draft);
registerRibbonItemHint('saengine.cad.currentLayer', {
	size: 'small',
	renderCustom: renderCurrentLayerDropdown,
}, RibbonMenus.Home);

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.cad.properties',
			title: localize2('cad.cmd.properties', "Properties"),
			category: CAD_CATEGORY,
			icon: Codicon.symbolProperty,
			tooltip: localize2('cad.tip.properties', "Open Properties palette / change object properties (PROPERTIES / CHPROP)"),
			metadata: { description: localize2('cad.meta.properties', "Open Properties palette / change object properties (PROPERTIES / CHPROP)") },
			f1: true,
			precondition: DraftActiveContext,
			menu: [
				{ id: RibbonMenus.Draft, group: '6_Properties', order: 3, when: CAD_ONLY_WHEN },
				{ id: RibbonMenus.Home, group: '9_Properties', order: 3, when: FLOOR_PLAN_WHEN },
			],
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib,
				primary: KeyMod.CtrlCmd | KeyCode.Digit1,
				when: ActiveEditorContext.isEqualTo(CAD_STANDALONE_EDITOR_ID),
			},
		});
	}

	override run(accessor: ServicesAccessor): void {
		const pane = getActiveCadEditorPane(accessor.get(IEditorService));
		if (pane?.focusCadProperties) {
			pane.focusCadProperties();
			return;
		}
		void executeActiveCadCommand(accessor.get(IEditorService), 'CHPROP');
	}
});

registerRibbonItemHint('saengine.cad.properties', {
	size: 'small',
	label: localize('cad.label.properties', "Properties"),
}, RibbonMenus.Draft);
registerRibbonItemHint('saengine.cad.properties', {
	size: 'small',
	label: localize('cad.label.properties', "Properties"),
}, RibbonMenus.Home);

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.cad.toggleCommandLine',
			title: localize2('cad.cmd.toggleCommandLine', "Command Line"),
			category: CAD_CATEGORY,
			icon: Codicon.terminal,
			tooltip: localize2('cad.tip.toggleCommandLine', "Show or hide the CAD command line (:)"),
			metadata: { description: localize2('cad.meta.toggleCommandLine', "Show or hide the CAD command line (:)") },
			f1: true,
			precondition: DraftActiveContext,
			menu: {
				id: RibbonMenus.View,
				group: '1_Navigate',
				order: 4,
				when: DRAFT_WHEN,
			},
		});
	}

	override run(accessor: ServicesAccessor): void {
		getActiveCadEditorPane(accessor.get(IEditorService))?.toggleCadCommandLine?.();
	}
});

registerRibbonItemHint('saengine.cad.toggleCommandLine', {
	size: 'small',
	label: localize('cad.label.toggleCommandLine', "Command Line"),
}, RibbonMenus.View);

// ─────────────────────────────────────────────────────────────────────────────
// Extended AutoCAD & AutoCAD Architecture Ribbon Tabs:
// Manage (Action Recorder, Customization, Applications, CAD Standards, Cleanup, Performance),
// Raster Tools, Express Tools, Add-ins (merged with Featured Apps), and Architecture Render/Manage.
// ─────────────────────────────────────────────────────────────────────────────

const EXTENDED_RIBBON_GROUPS: readonly { readonly menuId: typeof RibbonMenus[keyof typeof RibbonMenus]; readonly raw: string; readonly key: string; readonly label: string; readonly priority: number; readonly when?: typeof DRAFT_WHEN }[] = [
	// Floor Plan Home: AutoCAD Annotation, Block & Utilities panels
	{ menuId: RibbonMenus.Home, raw: '7_HomeAnnotate', key: 'HomeAnnotate', label: localize('home.grp.annotate', "Annotation"), priority: 150, when: FLOOR_PLAN_WHEN },
	{ menuId: RibbonMenus.Home, raw: '11_HomeBlock', key: 'HomeBlock', label: localize('home.grp.block', "Block"), priority: 140, when: FLOOR_PLAN_WHEN },
	{ menuId: RibbonMenus.Home, raw: '12_HomeUtilities', key: 'HomeUtilities', label: localize('home.grp.utilities', "Utilities"), priority: 25, when: FLOOR_PLAN_WHEN },
	// Insert: Complete AutoCAD Insert panels (Block + Reference already registered; add Point Cloud, Import, Data, Content)
	{ menuId: RibbonMenus.Insert, raw: '3_PointCloud', key: 'InsertPointCloud', label: localize('insert.grp.pointCloud', "Point Cloud"), priority: 28, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Insert, raw: '4_Import', key: 'InsertImport', label: localize('insert.grp.import', "Import"), priority: 26, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Insert, raw: '5_Data', key: 'InsertData', label: localize('insert.grp.data', "Data & Linking"), priority: 24, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Insert, raw: '6_Content', key: 'InsertContent', label: localize('insert.grp.content', "Content"), priority: 20, when: DRAFT_WHEN },
	// View: Complete AutoCAD View panels (Navigate + Viewport Tools + Visual Styles + Palettes + Interface)
	{ menuId: RibbonMenus.View, raw: '2_ViewportTools', key: 'ViewViewportTools', label: localize('view.grp.viewportTools', "Viewport Tools"), priority: 42, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.View, raw: '3_VisualStyles', key: 'ViewVisualStyles', label: localize('view.grp.visualStyles', "Visual Styles"), priority: 38, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.View, raw: '4_Palettes', key: 'ViewPalettes', label: localize('view.grp.palettes', "Palettes"), priority: 35, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.View, raw: '5_Interface', key: 'ViewInterface', label: localize('view.grp.interface', "Interface"), priority: 22, when: DRAFT_WHEN },
	// Output: Complete AutoCAD Output panels (Plot + Export + Data & Cleanup)
	{ menuId: RibbonMenus.Output, raw: '1_Plot', key: 'OutputPlot', label: localize('output.grp.plot', "Plot & Page Setup"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Output, raw: '2_Export', key: 'OutputExport', label: localize('output.grp.export', "Export"), priority: 40, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Output, raw: '3_DataCleanup', key: 'OutputDataCleanup', label: localize('output.grp.dataCleanup', "Data & Audit"), priority: 30, when: DRAFT_WHEN },
	// Manage (Plan / Draft CAD)
	{ menuId: RibbonMenus.Manage, raw: '1_ActionRecorder', key: 'ActionRecorder', label: localize('manage.grp.actionRecorder', "Action Recorder"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '2_Customization', key: 'Customization', label: localize('manage.grp.customization', "Customization"), priority: 45, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '3_Standards', key: 'CadStandards', label: localize('manage.grp.standards', "CAD Standards & Compare"), priority: 38, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '4_Applications', key: 'Applications', label: localize('manage.grp.applications', "Applications"), priority: 30, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '5_Cleanup', key: 'Cleanup', label: localize('manage.grp.cleanup', "Cleanup"), priority: 25, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '6_Performance', key: 'Performance', label: localize('manage.grp.performance', "Performance"), priority: 15, when: DRAFT_WHEN },
	// Manage (AutoCAD Architecture)
	{ menuId: RibbonMenus.Manage, raw: '1_AcaStyles', key: 'AcaStyles', label: localize('aca.grp.styles', "Style & Display"), priority: 50, when: ARCHITECTURE_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '2_AcaRenovation', key: 'AcaRenovation', label: localize('aca.grp.renovation', "Renovation"), priority: 40, when: ARCHITECTURE_WHEN },
	// Raster Tools
	{ menuId: RibbonMenus.Raster, raw: '1_Image', key: 'RasterImage', label: localize('raster.grp.image', "Image & Underlay"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Raster, raw: '2_Trace', key: 'RasterTrace', label: localize('raster.grp.trace', "Georeference & Align"), priority: 38, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Raster, raw: '3_Convert', key: 'RasterConvert', label: localize('raster.grp.convert', "Trace & Convert"), priority: 28, when: DRAFT_WHEN },
	// Express Tools
	{ menuId: RibbonMenus.ExpressTools, raw: '1_Blocks', key: 'ExpressBlocks', label: localize('express.grp.blocks', "Blocks"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '2_Text', key: 'ExpressText', label: localize('express.grp.text', "Text"), priority: 42, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '3_Modify', key: 'ExpressModify', label: localize('express.grp.modify', "Modify & Repair"), priority: 36, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '4_Layers', key: 'ExpressLayers', label: localize('express.grp.layers', "Layers"), priority: 30, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '5_Tools', key: 'ExpressToolsUtil', label: localize('express.grp.tools', "Tools"), priority: 24, when: DRAFT_WHEN },
	// Add-ins (Merged Add-ins + Featured Apps)
	{ menuId: RibbonMenus.AddIns, raw: '1_Extensions', key: 'AddInsExtensions', label: localize('addins.grp.extensions', "Add-ins & Featured Apps"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.AddIns, raw: '2_Automation', key: 'AddInsAutomation', label: localize('addins.grp.automation', "Scripts & Macros"), priority: 38, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.AddIns, raw: '3_AI', key: 'AddInsAI', label: localize('addins.grp.ai', "Assistant & Catalogue"), priority: 28, when: DRAFT_WHEN },
	// Architecture Render
	{ menuId: RibbonMenus.ArchitectureRender, raw: '1_VisualStyle', key: 'AcaVisualStyle', label: localize('aca.grp.visualStyle', "Visual Style"), priority: 50, when: ARCHITECTURE_WHEN },
	{ menuId: RibbonMenus.ArchitectureRender, raw: '2_Lighting', key: 'AcaLighting', label: localize('aca.grp.lighting', "Sun & Render"), priority: 35, when: ARCHITECTURE_WHEN },
];

for (const grp of EXTENDED_RIBBON_GROUPS) {
	registerRibbonGroupLabel(grp.key, grp.label);
	registerRibbonGroupPriority(grp.key, grp.priority);
	if (grp.when) {
		registerRibbonGroupWhen(grp.menuId, grp.raw, grp.when);
	}
}

interface IExtendedRibbonActionSpec {
	readonly id: string;
	readonly title: ReturnType<typeof localize2>;
	readonly label: string;
	readonly icon: ThemeIcon;
	readonly menuId: typeof RibbonMenus[keyof typeof RibbonMenus];
	readonly group: string;
	readonly order: number;
	readonly size: 'large' | 'small';
	readonly when: typeof DRAFT_WHEN;
	readonly cadCommand?: string;
	readonly workbenchCommand?: string;
	readonly runFloorPlan?: (editor: FloorPlanEditor) => Promise<void> | void;
	readonly runArchitecture?: (editor: ArchitectureEditor) => Promise<void> | void;
}

const EXTENDED_RIBBON_ACTIONS: readonly IExtendedRibbonActionSpec[] = [
	// Floor Plan Home -> Annotation & Block panels (true AutoCAD Home tab)
	{ id: 'saengine.cad.home.mtext', title: localize2('cad.home.mtext', "Multiline Text"), label: localize('cad.home.mtextLbl', "Text"), icon: Codicon.symbolText, menuId: RibbonMenus.Home, group: '7_HomeAnnotate', order: 1, size: 'large', when: FLOOR_PLAN_WHEN, cadCommand: 'MTEXT' },
	{ id: 'saengine.cad.home.dim', title: localize2('cad.home.dim', "Dimension"), label: localize('cad.home.dimLbl', "Dimension"), icon: Codicon.symbolRuler, menuId: RibbonMenus.Home, group: '7_HomeAnnotate', order: 2, size: 'large', when: FLOOR_PLAN_WHEN, cadCommand: 'DIMLINEAR' },
	{ id: 'saengine.cad.home.leader', title: localize2('cad.home.leader', "Leader"), label: localize('cad.home.leaderLbl', "Leader"), icon: Codicon.arrowUp, menuId: RibbonMenus.Home, group: '7_HomeAnnotate', order: 3, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'QLEADER' },
	{ id: 'saengine.cad.home.table', title: localize2('cad.home.table', "Table"), label: localize('cad.home.tableLbl', "Table"), icon: Codicon.table, menuId: RibbonMenus.Home, group: '7_HomeAnnotate', order: 4, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'TABLE' },
	{ id: 'saengine.cad.home.insertBlock', title: localize2('cad.home.insertBlk', "Insert Block"), label: localize('cad.home.insertBlkLbl', "Insert"), icon: Codicon.symbolMisc, menuId: RibbonMenus.Home, group: '11_HomeBlock', order: 1, size: 'large', when: FLOOR_PLAN_WHEN, cadCommand: 'INSERT' },
	{ id: 'saengine.cad.home.createBlock', title: localize2('cad.home.createBlk', "Create Block"), label: localize('cad.home.createBlkLbl', "Create"), icon: Codicon.newFile, menuId: RibbonMenus.Home, group: '11_HomeBlock', order: 2, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'BLOCK' },
	{ id: 'saengine.cad.home.bedit', title: localize2('cad.home.bedit', "Block Editor"), label: localize('cad.home.beditLbl', "Block Editor"), icon: Codicon.edit, menuId: RibbonMenus.Home, group: '11_HomeBlock', order: 3, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'BEDIT' },
	{ id: 'saengine.cad.home.measure', title: localize2('cad.home.measure', "Inquiry & QuickCalc Palette"), label: localize('cad.home.measureLbl', "Inquiry"), icon: Codicon.symbolRuler, menuId: RibbonMenus.Home, group: '12_HomeUtilities', order: 1, size: 'large', when: FLOOR_PLAN_WHEN, runFloorPlan: e => e.toggleInquiryPalette() },
	{ id: 'saengine.cad.home.qselect', title: localize2('cad.home.qselect', "Quick Select"), label: localize('cad.home.qselectLbl', "Quick Select"), icon: Codicon.filter, menuId: RibbonMenus.Home, group: '12_HomeUtilities', order: 2, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'QSELECT' },
	{ id: 'saengine.cad.home.selectSimilar', title: localize2('cad.home.selSim', "Select Similar Objects"), label: localize('cad.home.selSimLbl', "Select Similar"), icon: Codicon.checklist, menuId: RibbonMenus.Home, group: '12_HomeUtilities', order: 3, size: 'small', when: FLOOR_PLAN_WHEN, runFloorPlan: e => e.selectSimilarDrafting() },
	{ id: 'saengine.cad.home.matchprop', title: localize2('cad.home.matchprop', "Match Properties"), label: localize('cad.home.matchpropLbl', "Match Props"), icon: Codicon.paintcan, menuId: RibbonMenus.Home, group: '12_HomeUtilities', order: 4, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'MATCHPROP' },
	{ id: 'saengine.cad.home.propsPalette', title: localize2('cad.home.propsPal', "Properties Palette (Ctrl+1)"), label: localize('cad.home.propsPalLbl', "Properties"), icon: Codicon.settings, menuId: RibbonMenus.Home, group: '12_HomeUtilities', order: 5, size: 'small', when: FLOOR_PLAN_WHEN, runFloorPlan: e => e.togglePropertiesPalette() },

	// Insert -> Block Attributes, Reference (joins Attach Xref), Point Cloud, Import, Data & Linking, Content (no Location/Site Position per BIM docs)
	{ id: 'saengine.cad.insert.attedit', title: localize2('cad.ins.attedit', "Edit Block Attribute"), label: localize('cad.ins.atteditLbl', "Edit Attribute"), icon: Codicon.edit, menuId: RibbonMenus.Insert, group: '1_Block', order: 8, size: 'small', when: DRAFT_WHEN, cadCommand: 'ATTEDIT' },
	{ id: 'saengine.cad.insert.attsync', title: localize2('cad.ins.attsync', "Synchronize Attributes"), label: localize('cad.ins.attsyncLbl', "Sync Attrs"), icon: Codicon.sync, menuId: RibbonMenus.Insert, group: '1_Block', order: 9, size: 'small', when: DRAFT_WHEN, cadCommand: 'ATTSYNC' },
	{ id: 'saengine.cad.insert.attachUnderlay', title: localize2('cad.ins.underlay', "Attach PDF / Raster Image"), label: localize('cad.ins.underlayLbl', "Attach PDF / Image"), icon: Codicon.fileMedia, menuId: RibbonMenus.Insert, group: '2_Reference', order: 2, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.attachUnderlayFile() },
	{ id: 'saengine.cad.insert.xclip', title: localize2('cad.ins.xclip', "Clip External Reference"), label: localize('cad.ins.xclipLbl', "Clip"), icon: Codicon.screenCut, menuId: RibbonMenus.Insert, group: '2_Reference', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'XCLIP' },
	{ id: 'saengine.cad.insert.toggleUnderlay', title: localize2('cad.ins.toggleUnderlay', "Show / Hide Underlay"), label: localize('cad.ins.toggleUnderlayLbl', "Show / Hide"), icon: Codicon.eye, menuId: RibbonMenus.Insert, group: '2_Reference', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayVisibility() },
	{ id: 'saengine.cad.insert.lockUnderlay', title: localize2('cad.ins.lockUnderlay', "Lock / Unlock Underlay"), label: localize('cad.ins.lockUnderlayLbl', "Lock Ref"), icon: Codicon.lock, menuId: RibbonMenus.Insert, group: '2_Reference', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayLocked() },
	{ id: 'saengine.cad.insert.calibrateUnderlay', title: localize2('cad.ins.calibrate', "Calibrate Underlay Scale"), label: localize('cad.ins.calibrateLbl', "Adjust"), icon: Codicon.symbolRuler, menuId: RibbonMenus.Insert, group: '2_Reference', order: 6, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('calibrate') },
	{ id: 'saengine.cad.insert.xrefPalette', title: localize2('cad.ins.xrefPal', "External References Palette"), label: localize('cad.ins.xrefPalLbl', "Xref Palette"), icon: Codicon.references, menuId: RibbonMenus.Insert, group: '2_Reference', order: 7, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleXrefPalette() },
	{ id: 'saengine.cad.insert.pointCloud', title: localize2('cad.ins.pc', "Attach Point Cloud"), label: localize('cad.ins.pcLbl', "Point Cloud"), icon: Codicon.cloudUpload, menuId: RibbonMenus.Insert, group: '3_PointCloud', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.attachPointCloudFile() },
	{ id: 'saengine.cad.insert.importExcel', title: localize2('cad.ins.excel', "Import Model from Excel"), label: localize('cad.ins.excelLbl', "Import Excel"), icon: Codicon.table, menuId: RibbonMenus.Insert, group: '4_Import', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.importWorkbook() },
	{ id: 'saengine.cad.insert.importStructural', title: localize2('cad.ins.struct', "Import DXF / Structural File"), label: localize('cad.ins.structLbl', "Import CAD"), icon: Codicon.fileCode, menuId: RibbonMenus.Insert, group: '4_Import', order: 2, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.project.importStructural' },
	{ id: 'saengine.cad.insert.selectPdfPage', title: localize2('cad.ins.pdfPage', "Select PDF Underlay Page"), label: localize('cad.ins.pdfPageLbl', "PDF Page"), icon: Codicon.filePdf, menuId: RibbonMenus.Insert, group: '4_Import', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.selectUnderlayPage() },
	{ id: 'saengine.cad.insert.field', title: localize2('cad.ins.field', "Insert Dynamic Field"), label: localize('cad.ins.fieldLbl', "Field"), icon: Codicon.symbolField, menuId: RibbonMenus.Insert, group: '5_Data', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'FIELD' },
	{ id: 'saengine.cad.insert.combineText', title: localize2('cad.ins.combineTxt', "Combine Text to MText"), label: localize('cad.ins.combineTxtLbl', "Combine Text"), icon: Codicon.symbolText, menuId: RibbonMenus.Insert, group: '5_Data', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'MTEXT' },
	{ id: 'saengine.cad.insert.dataExtract', title: localize2('cad.ins.dataExt', "Extract Drawing Data"), label: localize('cad.ins.dataExtLbl', "Data Extract"), icon: Codicon.database, menuId: RibbonMenus.Insert, group: '5_Data', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'DATAEXTRACTION' },
	{ id: 'saengine.cad.insert.table', title: localize2('cad.ins.table', "Insert Data Table"), label: localize('cad.ins.tableLbl', "Data Link"), icon: Codicon.listFlat, menuId: RibbonMenus.Insert, group: '5_Data', order: 4, size: 'small', when: DRAFT_WHEN, cadCommand: 'TABLE' },
	{ id: 'saengine.cad.insert.toolPalette', title: localize2('cad.ins.toolPal', "Tool & Block Palette"), label: localize('cad.ins.toolPalLbl', "Block Palette"), icon: Codicon.tools, menuId: RibbonMenus.Insert, group: '6_Content', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleToolPalette() },
	{ id: 'saengine.cad.insert.layerMgr', title: localize2('cad.ins.layerMgr', "Layer Properties Manager"), label: localize('cad.ins.layerMgrLbl', "Layer Manager"), icon: Codicon.layers, menuId: RibbonMenus.Insert, group: '6_Content', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleLayerManagerPalette() },

	// View -> Navigate (Zoom In/Out/Extents + Grid Lines), Viewport Tools, Visual Styles, Palettes, Interface
	{ id: 'saengine.cad.view.zoomIn', title: localize2('cad.view.zoomIn', "Zoom In (+25%)"), label: localize('cad.view.zoomInLbl', "Zoom In"), icon: Codicon.zoomIn, menuId: RibbonMenus.View, group: '1_Navigate', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.zoomStep(1.25) },
	{ id: 'saengine.cad.view.zoomOut', title: localize2('cad.view.zoomOut', "Zoom Out (-20%)"), label: localize('cad.view.zoomOutLbl', "Zoom Out"), icon: Codicon.zoomOut, menuId: RibbonMenus.View, group: '1_Navigate', order: 6, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.zoomStep(0.8) },
	{ id: 'saengine.cad.view.zoomExtents', title: localize2('cad.view.zoomExt', "Zoom Extents (Fit 100%)"), label: localize('cad.view.zoomExtLbl', "Zoom Extents"), icon: Codicon.screenFull, menuId: RibbonMenus.View, group: '1_Navigate', order: 7, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.zoomExtentsAndSync() },
	{ id: 'saengine.cad.view.gridLines', title: localize2('cad.view.grid', "Toggle Structural Grid Lines"), label: localize('cad.view.gridLbl', "Grid Lines"), icon: Codicon.table, menuId: RibbonMenus.View, group: '1_Navigate', order: 8, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleGridLines() },
	{ id: 'saengine.cad.view.ucs', title: localize2('cad.view.ucs', "UCS Manager & Coordinate System"), label: localize('cad.view.ucsLbl', "UCS Manager"), icon: Codicon.compass, menuId: RibbonMenus.View, group: '2_ViewportTools', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.openUcsManagerDialog() },
	{ id: 'saengine.cad.view.namedViews', title: localize2('cad.view.named', "Named Views"), label: localize('cad.view.namedLbl', "Named Views"), icon: Codicon.bookmark, menuId: RibbonMenus.View, group: '2_ViewportTools', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.restoreNamedViewPrompt() },
	{ id: 'saengine.cad.view.viewcube', title: localize2('cad.view.vc', "Toggle ViewCube"), label: localize('cad.view.vcLbl', "ViewCube"), icon: Codicon.globe, menuId: RibbonMenus.View, group: '2_ViewportTools', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleViewCube() },
	{ id: 'saengine.cad.view.navbar', title: localize2('cad.view.nav', "Toggle Navigation Bar"), label: localize('cad.view.navLbl', "Nav Bar"), icon: Codicon.move, menuId: RibbonMenus.View, group: '2_ViewportTools', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleNavBar() },
	{ id: 'saengine.cad.view.paperSpace', title: localize2('cad.view.ps', "Toggle Model / Paper Space"), label: localize('cad.view.psLbl', "Paper Space"), icon: Codicon.preview, menuId: RibbonMenus.View, group: '2_ViewportTools', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.togglePaperSpace() },
	{ id: 'saengine.cad.view.styleWire', title: localize2('cad.view.wire', "2D Wireframe Visual Style"), label: localize('cad.view.wireLbl', "2D Wireframe"), icon: Codicon.symbolInterface, menuId: RibbonMenus.View, group: '3_VisualStyles', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.setVisualStyle('wireframe') },
	{ id: 'saengine.cad.view.styleMono', title: localize2('cad.view.mono', "Monochrome Plot Preview"), label: localize('cad.view.monoLbl', "Monochrome"), icon: Codicon.colorMode, menuId: RibbonMenus.View, group: '3_VisualStyles', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.setVisualStyle('monochrome') },
	{ id: 'saengine.cad.view.styleContrast', title: localize2('cad.view.contrast', "High Contrast Drafting"), label: localize('cad.view.contrastLbl', "High Contrast"), icon: Codicon.eye, menuId: RibbonMenus.View, group: '3_VisualStyles', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.setVisualStyle('contrast') },
	{ id: 'saengine.cad.view.properties', title: localize2('cad.view.props', "Properties Palette (Ctrl+1)"), label: localize('cad.view.propsLbl', "Properties"), icon: Codicon.settings, menuId: RibbonMenus.View, group: '4_Palettes', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.togglePropertiesPalette() },
	{ id: 'saengine.cad.view.layerPalette', title: localize2('cad.view.layerPal', "Layer Properties Manager"), label: localize('cad.view.layerPalLbl', "Layer Manager"), icon: Codicon.layers, menuId: RibbonMenus.View, group: '4_Palettes', order: 2, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleLayerManagerPalette() },
	{ id: 'saengine.cad.view.toolPalette', title: localize2('cad.view.toolPal', "Tool & Block Palette"), label: localize('cad.view.toolPalLbl', "Tool Palettes"), icon: Codicon.tools, menuId: RibbonMenus.View, group: '4_Palettes', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleToolPalette() },
	{ id: 'saengine.cad.view.xrefPalette', title: localize2('cad.view.xrefPal', "External References Palette"), label: localize('cad.view.xrefPalLbl', "Xref Palette"), icon: Codicon.references, menuId: RibbonMenus.View, group: '4_Palettes', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleXrefPalette() },
	{ id: 'saengine.cad.view.inquiryPalette', title: localize2('cad.view.inqPal', "Inquiry & QuickCalc Palette"), label: localize('cad.view.inqPalLbl', "QuickCalc"), icon: Codicon.symbolRuler, menuId: RibbonMenus.View, group: '4_Palettes', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleInquiryPalette() },
	{ id: 'saengine.cad.view.aiAssistant', title: localize2('cad.view.ai', "AI CAD Assistant"), label: localize('cad.view.aiLbl', "AI Assistant"), icon: Codicon.sparkle, menuId: RibbonMenus.View, group: '4_Palettes', order: 6, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.ai.openChat' },
	{ id: 'saengine.cad.view.theme', title: localize2('cad.view.theme', "Color Theme (Light / Dark)"), label: localize('cad.view.themeLbl', "Color Theme"), icon: Codicon.symbolColor, menuId: RibbonMenus.View, group: '5_Interface', order: 1, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.selectTheme' },
	{ id: 'saengine.cad.view.fullscreen', title: localize2('cad.view.full', "Clean Full Screen"), label: localize('cad.view.fullLbl', "Clean Screen"), icon: Codicon.screenFull, menuId: RibbonMenus.View, group: '5_Interface', order: 2, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.toggleFullScreen' },

	// Output -> Plot & Page Setup, Export, Data & Audit
	{ id: 'saengine.cad.output.plot', title: localize2('cad.out.plot', "Plot / Print Layout to PDF"), label: localize('cad.out.plotLbl', "Plot / Print"), icon: Codicon.filePdf, menuId: RibbonMenus.Output, group: '1_Plot', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.plotActiveLayout() },
	{ id: 'saengine.cad.output.publish', title: localize2('cad.out.publish', "Batch Publish Sheet Set (PUBLISH)"), label: localize('cad.out.publishLbl', "Publish Set"), icon: Codicon.files, menuId: RibbonMenus.Output, group: '1_Plot', order: 2, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.publishSheetSet() },
	{ id: 'saengine.cad.output.addVp', title: localize2('cad.out.addVp', "Add Floating Viewport (MVIEW)"), label: localize('cad.out.addVpLbl', "+ Viewport"), icon: Codicon.splitHorizontal, menuId: RibbonMenus.Output, group: '1_Plot', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.addPaperViewport() },
	{ id: 'saengine.cad.output.vpLayers', title: localize2('cad.out.vpLayers', "Per-Viewport Frozen Layers"), label: localize('cad.out.vpLayersLbl', "VP Layers"), icon: Codicon.layers, menuId: RibbonMenus.Output, group: '1_Plot', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.configureViewportFrozenLayers() },
	{ id: 'saengine.cad.output.layout1', title: localize2('cad.out.l1', "Switch to Layout1 (ISO A1)"), label: localize('cad.out.l1Lbl', "Layout1 (A1)"), icon: Codicon.browser, menuId: RibbonMenus.Output, group: '1_Plot', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.activateLayout('Layout1') },
	{ id: 'saengine.cad.output.layout2', title: localize2('cad.out.l2', "Switch to Layout2 (ISO A3)"), label: localize('cad.out.l2Lbl', "Layout2 (A3)"), icon: Codicon.browser, menuId: RibbonMenus.Output, group: '1_Plot', order: 6, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.activateLayout('Layout2') },
	{ id: 'saengine.cad.output.model', title: localize2('cad.out.model', "Return to Model Space"), label: localize('cad.out.modelLbl', "Model Space"), icon: Codicon.layout, menuId: RibbonMenus.Output, group: '1_Plot', order: 7, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.activateLayout('Model') },
	{ id: 'saengine.cad.output.exportDxf', title: localize2('cad.out.dxf', "Export Floor Plan as DXF"), label: localize('cad.out.dxfLbl', "Export DXF"), icon: Codicon.export, menuId: RibbonMenus.Output, group: '2_Export', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.exportDxf() },
	{ id: 'saengine.cad.output.exportExcel', title: localize2('cad.out.excel', "Export Model to Excel"), label: localize('cad.out.excelLbl', "Export Excel"), icon: Codicon.table, menuId: RibbonMenus.Output, group: '2_Export', order: 2, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.exportWorkbook() },
	{ id: 'saengine.cad.output.audit', title: localize2('cad.out.audit', "Audit Drawing Before Plot"), label: localize('cad.out.auditLbl', "Audit"), icon: Codicon.shield, menuId: RibbonMenus.Output, group: '3_DataCleanup', order: 1, size: 'small', when: DRAFT_WHEN, cadCommand: 'AUDIT' },
	{ id: 'saengine.cad.output.purge', title: localize2('cad.out.purge', "Purge Unused Blocks & Layers"), label: localize('cad.out.purgeLbl', "Purge"), icon: Codicon.trash, menuId: RibbonMenus.Output, group: '3_DataCleanup', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'PURGE' },

	// Manage (Plan / Draft CAD) — all wired to real implementations
	{ id: 'saengine.cad.manage.recordMacro', title: localize2('cad.manage.record', "Record Action Macro"), label: localize('cad.manage.recordLbl', "Record"), icon: Codicon.record, menuId: RibbonMenus.Manage, group: '1_ActionRecorder', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleActionRecorder() },
	{ id: 'saengine.cad.manage.playMacro', title: localize2('cad.manage.play', "Play Action Macro"), label: localize('cad.manage.playLbl', "Play"), icon: Codicon.play, menuId: RibbonMenus.Manage, group: '1_ActionRecorder', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.playRecordedMacro() },
	{ id: 'saengine.cad.manage.cui', title: localize2('cad.manage.cui', "User Interface"), label: localize('cad.manage.cuiLbl', "User Interface"), icon: Codicon.layout, menuId: RibbonMenus.Manage, group: '2_Customization', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.openSettings' },
	{ id: 'saengine.cad.manage.toolPalettes', title: localize2('cad.manage.toolPal', "Tool Palettes"), label: localize('cad.manage.toolPalLbl', "Tool Palettes"), icon: Codicon.tools, menuId: RibbonMenus.Manage, group: '2_Customization', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleToolPalette() },
	{ id: 'saengine.cad.manage.aliases', title: localize2('cad.manage.aliases', "Edit Aliases"), label: localize('cad.manage.aliasesLbl', "Edit Aliases"), icon: Codicon.keyboard, menuId: RibbonMenus.Manage, group: '2_Customization', order: 3, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.openGlobalKeybindings' },
	{ id: 'saengine.cad.manage.dwgCompare', title: localize2('cad.manage.dwgCompare', "Drawing Compare (DWGCOMPARE)"), label: localize('cad.manage.dwgCompareLbl', "Compare"), icon: Codicon.diff, menuId: RibbonMenus.Manage, group: '3_Standards', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.compareDrawingDxf() },
	{ id: 'saengine.cad.manage.checkStandards', title: localize2('cad.manage.checkStandards', "CAD Standards Checker (CHECKSTANDARDS)"), label: localize('cad.manage.checkStandardsLbl', "Standards"), icon: Codicon.checklist, menuId: RibbonMenus.Manage, group: '3_Standards', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.checkCadStandards() },
	{ id: 'saengine.cad.manage.laytrans', title: localize2('cad.manage.laytrans', "Layer Translator (LAYTRANS)"), label: localize('cad.manage.laytransLbl', "Layer Trans"), icon: Codicon.arrowSwap, menuId: RibbonMenus.Manage, group: '3_Standards', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.openLayerTranslator() },
	{ id: 'saengine.cad.manage.siteCrs', title: localize2('cad.manage.siteCrs', "Geographic Coordinate System (site.json)"), label: localize('cad.manage.siteCrsLbl', "Site / CRS"), icon: Codicon.globe, menuId: RibbonMenus.Manage, group: '3_Standards', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.openGeographicLocationManager() },
	{ id: 'saengine.cad.manage.appload', title: localize2('cad.manage.appload', "Load Application"), label: localize('cad.manage.apploadLbl', "Load App"), icon: Codicon.extensions, menuId: RibbonMenus.Manage, group: '4_Applications', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.view.extensions' },
	{ id: 'saengine.cad.manage.runScript', title: localize2('cad.manage.script', "Run Script"), label: localize('cad.manage.scriptLbl', "Run Script"), icon: Codicon.terminalCmd, menuId: RibbonMenus.Manage, group: '4_Applications', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.runCadScript() },
	{ id: 'saengine.cad.manage.purge', title: localize2('cad.manage.purge', "Purge"), label: localize('cad.manage.purgeLbl', "Purge"), icon: Codicon.trash, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'PURGE' },
	{ id: 'saengine.cad.manage.audit', title: localize2('cad.manage.audit', "Audit"), label: localize('cad.manage.auditLbl', "Audit"), icon: Codicon.shield, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'AUDIT' },
	{ id: 'saengine.cad.manage.overkill', title: localize2('cad.manage.overkill', "Overkill"), label: localize('cad.manage.overkillLbl', "Overkill"), icon: Codicon.clearAll, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'OVERKILL' },
	{ id: 'saengine.cad.manage.recovery', title: localize2('cad.manage.recovery', "Drawing Recovery Manager"), label: localize('cad.manage.recoveryLbl', "Recovery"), icon: Codicon.history, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.openRecoveryManager() },
	{ id: 'saengine.cad.manage.saveTemplate', title: localize2('cad.manage.saveTpl', "Save Drawing Template (.sa-template.json)"), label: localize('cad.manage.saveTplLbl', "Save Template"), icon: Codicon.saveAs, menuId: RibbonMenus.Manage, group: '6_Performance', order: 1, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.saveDrawingTemplate() },
	{ id: 'saengine.cad.manage.applyTemplate', title: localize2('cad.manage.applyTpl', "Apply Drawing Template"), label: localize('cad.manage.applyTplLbl', "Apply Template"), icon: Codicon.fileCode, menuId: RibbonMenus.Manage, group: '6_Performance', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.applyDrawingTemplate() },
	{ id: 'saengine.cad.manage.polarSnap', title: localize2('cad.manage.polarSnap', "Polar Tracking & Grid/Snap Settings"), label: localize('cad.manage.polarSnapLbl', "Polar & Snap"), icon: Codicon.settings, menuId: RibbonMenus.Manage, group: '6_Performance', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.configurePolarAndSnapDialog() },
	{ id: 'saengine.cad.manage.perf', title: localize2('cad.manage.perf', "Performance Analyzer"), label: localize('cad.manage.perfLbl', "Performance"), icon: Codicon.dashboard, menuId: RibbonMenus.Manage, group: '6_Performance', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.showPerformanceDiagnostics() },

	// Raster Tools — wired directly to FloorPlanEditor's real Underlay / Image / Trace engine
	{ id: 'saengine.cad.raster.attach', title: localize2('cad.raster.attach', "Attach Raster / PDF Underlay"), label: localize('cad.raster.attachLbl', "Attach Image"), icon: Codicon.fileMedia, menuId: RibbonMenus.Raster, group: '1_Image', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.attachUnderlayFile() },
	{ id: 'saengine.cad.raster.pointCloud', title: localize2('cad.raster.pc', "Attach Point Cloud"), label: localize('cad.raster.pcLbl', "Point Cloud"), icon: Codicon.cloudUpload, menuId: RibbonMenus.Raster, group: '1_Image', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.attachPointCloudFile() },
	{ id: 'saengine.cad.raster.frame', title: localize2('cad.raster.frame', "Show / Hide Image Underlay"), label: localize('cad.raster.frameLbl', "Show / Hide"), icon: Codicon.eye, menuId: RibbonMenus.Raster, group: '1_Image', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayVisibility() },
	{ id: 'saengine.cad.raster.lock', title: localize2('cad.raster.lock', "Lock / Unlock Underlay"), label: localize('cad.raster.lockLbl', "Lock Image"), icon: Codicon.lock, menuId: RibbonMenus.Raster, group: '1_Image', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayLocked() },
	{ id: 'saengine.cad.raster.remove', title: localize2('cad.raster.remove', "Remove Underlay"), label: localize('cad.raster.removeLbl', "Remove"), icon: Codicon.trash, menuId: RibbonMenus.Raster, group: '1_Image', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.removeUnderlayFile() },
	{ id: 'saengine.cad.raster.calibrate', title: localize2('cad.raster.calibrate', "Calibrate Image Scale"), label: localize('cad.raster.calibrateLbl', "Calibrate"), icon: Codicon.symbolRuler, menuId: RibbonMenus.Raster, group: '2_Trace', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('calibrate') },
	{ id: 'saengine.cad.raster.align', title: localize2('cad.raster.align', "Align Underlay to Plan"), label: localize('cad.raster.alignLbl', "Align"), icon: Codicon.compass, menuId: RibbonMenus.Raster, group: '2_Trace', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('align') },
	{ id: 'saengine.cad.raster.move', title: localize2('cad.raster.move', "Move Underlay Origin"), label: localize('cad.raster.moveLbl', "Move"), icon: Codicon.move, menuId: RibbonMenus.Raster, group: '2_Trace', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('move') },
	{ id: 'saengine.cad.raster.rotate', title: localize2('cad.raster.rotate', "Rotate Underlay"), label: localize('cad.raster.rotateLbl', "Rotate"), icon: Codicon.sync, menuId: RibbonMenus.Raster, group: '2_Trace', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('rotate') },
	{ id: 'saengine.cad.raster.pdfPage', title: localize2('cad.raster.pdfPage', "Select PDF Page"), label: localize('cad.raster.pdfPageLbl', "PDF Page"), icon: Codicon.filePdf, menuId: RibbonMenus.Raster, group: '2_Trace', order: 5, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.selectUnderlayPage() },
	{ id: 'saengine.cad.raster.tracePline', title: localize2('cad.raster.trace', "Trace Polyline over Underlay"), label: localize('cad.raster.traceLbl', "Trace Polyline"), icon: Codicon.edit, menuId: RibbonMenus.Raster, group: '3_Convert', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'PLINE' },
	{ id: 'saengine.cad.raster.toBeam', title: localize2('cad.raster.toBeam', "Convert Traced Lines to Beams"), label: localize('cad.raster.toBeamLbl', "To Beam"), icon: Codicon.dash, menuId: RibbonMenus.Raster, group: '3_Convert', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.convertDrafting('beam') },
	{ id: 'saengine.cad.raster.toWall', title: localize2('cad.raster.toWall', "Convert Traced Lines to Walls"), label: localize('cad.raster.toWallLbl', "To Wall"), icon: Codicon.browser, menuId: RibbonMenus.Raster, group: '3_Convert', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.convertDrafting('wall') },
	{ id: 'saengine.cad.raster.toSlab', title: localize2('cad.raster.toSlab', "Convert Traced Loop to Slab"), label: localize('cad.raster.toSlabLbl', "To Slab"), icon: Codicon.symbolArray, menuId: RibbonMenus.Raster, group: '3_Convert', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.convertDrafting('slab') },

	// Express Tools — complete 5-panel AutoCAD Express Tools wired to real @saengine/cad-editor commands
	{ id: 'saengine.cad.express.burst', title: localize2('cad.express.burst', "Burst Block"), label: localize('cad.express.burstLbl', "Burst"), icon: Codicon.sparkle, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'EXPLODE' },
	{ id: 'saengine.cad.express.bedit', title: localize2('cad.express.bedit', "Edit Block Definition"), label: localize('cad.express.beditLbl', "Block Editor"), icon: Codicon.edit, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'BEDIT' },
	{ id: 'saengine.cad.express.wblock', title: localize2('cad.express.wblock', "Write Block to File"), label: localize('cad.express.wblockLbl', "Write Block"), icon: Codicon.saveAs, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'WBLOCK' },
	{ id: 'saengine.cad.express.purge', title: localize2('cad.express.purge', "Purge Unused"), label: localize('cad.express.purgeLbl', "Purge"), icon: Codicon.trash, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 4, size: 'small', when: DRAFT_WHEN, cadCommand: 'PURGE' },
	{ id: 'saengine.cad.express.txt2mtxt', title: localize2('cad.express.txt2mtxt', "Convert Text to MText"), label: localize('cad.express.txt2mtxtLbl', "Text to MText"), icon: Codicon.symbolText, menuId: RibbonMenus.ExpressTools, group: '2_Text', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'MTEXT' },
	{ id: 'saengine.cad.express.find', title: localize2('cad.express.find', "Find & Replace Text"), label: localize('cad.express.findLbl', "Find Text"), icon: Codicon.search, menuId: RibbonMenus.ExpressTools, group: '2_Text', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'FIND' },
	{ id: 'saengine.cad.express.textFront', title: localize2('cad.express.textFront', "Bring Text to Front"), label: localize('cad.express.textFrontLbl', "Text to Front"), icon: Codicon.arrowUp, menuId: RibbonMenus.ExpressTools, group: '2_Text', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'TEXTTOFRONT' },
	{ id: 'saengine.cad.express.flatten', title: localize2('cad.express.flatten', "Overkill Duplicate Geometry"), label: localize('cad.express.flattenLbl', "Overkill"), icon: Codicon.foldDown, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'OVERKILL' },
	{ id: 'saengine.cad.express.breakline', title: localize2('cad.express.breakline', "Break-Line Symbol"), label: localize('cad.express.breaklineLbl', "Break-Line"), icon: Codicon.pulse, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'PLINE' },
	{ id: 'saengine.cad.express.join', title: localize2('cad.express.join', "Join Segments"), label: localize('cad.express.joinLbl', "Join"), icon: Codicon.link, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'JOIN' },
	{ id: 'saengine.cad.express.recover', title: localize2('cad.express.recover', "Recover Drawing"), label: localize('cad.express.recoverLbl', "Recover"), icon: Codicon.wrench, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 4, size: 'small', when: DRAFT_WHEN, cadCommand: 'RECOVER' },
	{ id: 'saengine.cad.express.laywalk', title: localize2('cad.express.laywalk', "Layer Walk"), label: localize('cad.express.laywalkLbl', "Layer Walk"), icon: Codicon.layersActive, menuId: RibbonMenus.ExpressTools, group: '4_Layers', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'LAYWALK' },
	{ id: 'saengine.cad.express.layiso', title: localize2('cad.express.layiso', "Isolate Layer"), label: localize('cad.express.layisoLbl', "Isolate"), icon: Codicon.eye, menuId: RibbonMenus.ExpressTools, group: '4_Layers', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'LAYISO' },
	{ id: 'saengine.cad.express.layuniso', title: localize2('cad.express.layuniso', "Unisolate Layers"), label: localize('cad.express.layunisoLbl', "Unisolate"), icon: Codicon.eyeClosed, menuId: RibbonMenus.ExpressTools, group: '4_Layers', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'LAYUNISO' },
	{ id: 'saengine.cad.express.laymrg', title: localize2('cad.express.laymrg', "Merge Layers"), label: localize('cad.express.laymrgLbl', "Merge"), icon: Codicon.merge, menuId: RibbonMenus.ExpressTools, group: '4_Layers', order: 4, size: 'small', when: DRAFT_WHEN, cadCommand: 'LAYMRG' },
	{ id: 'saengine.cad.express.dataextract', title: localize2('cad.express.dataextract', "Data Extraction"), label: localize('cad.express.dataextractLbl', "Data Extract"), icon: Codicon.table, menuId: RibbonMenus.ExpressTools, group: '5_Tools', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'DATAEXTRACTION' },
	{ id: 'saengine.cad.express.qselect', title: localize2('cad.express.qselect', "Quick Select"), label: localize('cad.express.qselectLbl', "Quick Select"), icon: Codicon.filter, menuId: RibbonMenus.ExpressTools, group: '5_Tools', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'QSELECT' },
	{ id: 'saengine.cad.express.measure', title: localize2('cad.express.measure', "Measure Geometry"), label: localize('cad.express.measureLbl', "Measure"), icon: Codicon.symbolRuler, menuId: RibbonMenus.ExpressTools, group: '5_Tools', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'MEASUREGEOM' },

	// Add-ins (Merged Add-ins + Featured Apps + Scripts & Macros + AI Assistant)
	{ id: 'saengine.cad.addins.manage', title: localize2('cad.addins.manage', "Manage Add-ins"), label: localize('cad.addins.manageLbl', "Add-ins"), icon: Codicon.extensions, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.view.extensions' },
	{ id: 'saengine.cad.addins.featured', title: localize2('cad.addins.featured', "Featured Apps"), label: localize('cad.addins.featuredLbl', "Featured Apps"), icon: Codicon.starFull, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 2, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.extensions.action.showPopularExtensions' },
	{ id: 'saengine.cad.addins.components', title: localize2('cad.addins.components', "Installer Components"), label: localize('cad.addins.componentsLbl', "Components"), icon: Codicon.package, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 3, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.components.show' },
	{ id: 'saengine.cad.addins.updates', title: localize2('cad.addins.updates', "Check for Updates"), label: localize('cad.addins.updatesLbl', "Check Updates"), icon: Codicon.refresh, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 4, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.update.check' },
	{ id: 'saengine.cad.addins.runScript', title: localize2('cad.addins.script', "Run CAD Script"), label: localize('cad.addins.scriptLbl', "Run Script"), icon: Codicon.terminalCmd, menuId: RibbonMenus.AddIns, group: '2_Automation', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.runCadScript() },
	{ id: 'saengine.cad.addins.recordMacro', title: localize2('cad.addins.recMacro', "Record Action Macro"), label: localize('cad.addins.recMacroLbl', "Record Macro"), icon: Codicon.record, menuId: RibbonMenus.AddIns, group: '2_Automation', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleActionRecorder() },
	{ id: 'saengine.cad.addins.playMacro', title: localize2('cad.addins.playMacro', "Play Action Macro"), label: localize('cad.addins.playMacroLbl', "Play Macro"), icon: Codicon.play, menuId: RibbonMenus.AddIns, group: '2_Automation', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.playRecordedMacro() },
	{ id: 'saengine.cad.addins.runActions', title: localize2('cad.addins.runActions', "Run Actions File..."), label: localize('cad.addins.runActionsLbl', "Run Actions"), icon: Codicon.playCircle, menuId: RibbonMenus.AddIns, group: '2_Automation', order: 4, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.actions.runFromFile' },
	{ id: 'saengine.cad.addins.aiChat', title: localize2('cad.addins.ai', "Open AI Assistant"), label: localize('cad.addins.aiLbl', "AI Assistant"), icon: Codicon.sparkle, menuId: RibbonMenus.AddIns, group: '3_AI', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'saengine.ai.openChat' },
	{ id: 'saengine.cad.addins.catalogue', title: localize2('cad.addins.cat', "Action Catalogue"), label: localize('cad.addins.catLbl', "Action Catalogue"), icon: Codicon.book, menuId: RibbonMenus.AddIns, group: '3_AI', order: 2, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'saengine.actions.showCatalogue' },

	// Architecture (AutoCAD Architecture) -> Manage & Render (all real working actions)
	{ id: 'saengine.arch.manage.styleManager', title: localize2('arch.manage.styles', "Style Manager"), label: localize('arch.manage.stylesLbl', "Style Manager"), icon: Codicon.symbolClass, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 1, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openTypesLibraryPanel() },
	{ id: 'saengine.arch.manage.displayManager', title: localize2('arch.manage.display', "Display Manager"), label: localize('arch.manage.displayLbl', "Display Manager"), icon: Codicon.eye, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 2, size: 'small', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openDisplayManager() },
	{ id: 'saengine.arch.manage.propertySets', title: localize2('arch.manage.propSets', "Property Sets & Schedules"), label: localize('arch.manage.propSetsLbl', "Property Sets"), icon: Codicon.table, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 3, size: 'small', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openSchedulesAndPropertySets() },
	{ id: 'saengine.arch.manage.aecAnalysis', title: localize2('arch.manage.aecAnalysis', "AEC Space Area/Volume & Clash Check"), label: localize('arch.manage.aecAnalysisLbl', "Space & Clash"), icon: Codicon.checklist, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 4, size: 'small', when: ARCHITECTURE_WHEN, runArchitecture: e => e.runAecInterferenceAndSpaceAnalysis() },
	{ id: 'saengine.arch.manage.renovation', title: localize2('arch.manage.renovation', "Renovation Mode"), label: localize('arch.manage.renovationLbl', "Renovation"), icon: Codicon.layers, menuId: RibbonMenus.Manage, group: '2_AcaRenovation', order: 1, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.cycleOrPickRenovationMode() },
	{ id: 'saengine.arch.render.wireframe', title: localize2('arch.render.wireframe', "2D Wireframe"), label: localize('arch.render.wireframeLbl', "2D Wireframe"), icon: Codicon.symbolInterface, menuId: RibbonMenus.ArchitectureRender, group: '1_VisualStyle', order: 1, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.setVisualStyleMode('wireframe') },
	{ id: 'saengine.arch.render.realistic', title: localize2('arch.render.realistic', "Realistic 3D"), label: localize('arch.render.realisticLbl', "Realistic 3D"), icon: Codicon.globe, menuId: RibbonMenus.ArchitectureRender, group: '1_VisualStyle', order: 2, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.setVisualStyleMode('realistic3d') },
	{ id: 'saengine.arch.render.sun', title: localize2('arch.render.sun', "Sun & Sky Study"), label: localize('arch.render.sunLbl', "Sun & Sky"), icon: Codicon.lightbulb, menuId: RibbonMenus.ArchitectureRender, group: '2_Lighting', order: 1, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.pickSunAndSkyPreset() },
];

for (const spec of EXTENDED_RIBBON_ACTIONS) {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: spec.id,
				title: spec.title,
				category: CAD_CATEGORY,
				icon: spec.icon,
				f1: true,
				menu: {
					id: spec.menuId,
					group: spec.group,
					order: spec.order,
					when: spec.when,
				},
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			if (spec.workbenchCommand) {
				await accessor.get(ICommandService).executeCommand(spec.workbenchCommand);
				return;
			}
			if (spec.runFloorPlan) {
				const pane = accessor.get(IEditorService).activeEditorPane;
				if (pane instanceof FloorPlanEditor) {
					await spec.runFloorPlan(pane);
				}
				return;
			}
			if (spec.runArchitecture) {
				const pane = accessor.get(IEditorService).activeEditorPane;
				if (pane instanceof ArchitectureEditor) {
					await spec.runArchitecture(pane);
				}
				return;
			}
			if (spec.cadCommand) {
				await executeActiveCadCommand(accessor.get(IEditorService), spec.cadCommand);
			}
		}
	});
	registerRibbonItemHint(spec.id, {
		size: spec.size,
		label: spec.label,
	}, spec.menuId);
}
