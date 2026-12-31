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

const MIRROR_TO_HOME_GROUPS = new Set(['1_Draw', '2_Modify', '3_Inquiry', '4_Selection']);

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
	const mirrorToHome = sub.menuId === RibbonMenus.Draft && !sub.extraMenu && MIRROR_TO_HOME_GROUPS.has(sub.group);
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
	const mirrorToHome = spec.menuId === RibbonMenus.Draft && !spec.extraMenu && MIRROR_TO_HOME_GROUPS.has(spec.group);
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
	// Floor Plan Home: AutoCAD Annotation & Block panels
	{ menuId: RibbonMenus.Home, raw: '7_HomeAnnotate', key: 'HomeAnnotate', label: localize('home.grp.annotate', "Annotation"), priority: 28, when: FLOOR_PLAN_WHEN },
	{ menuId: RibbonMenus.Home, raw: '8a_HomeBlock', key: 'HomeBlock', label: localize('home.grp.block', "Block"), priority: 18, when: FLOOR_PLAN_WHEN },
	// View: Dockable Palettes
	{ menuId: RibbonMenus.View, raw: '2_Palettes', key: 'Palettes', label: localize('view.grp.palettes', "Palettes"), priority: 35, when: DRAFT_WHEN },
	// Manage (Plan / Draft CAD)
	{ menuId: RibbonMenus.Manage, raw: '1_ActionRecorder', key: 'ActionRecorder', label: localize('manage.grp.actionRecorder', "Action Recorder"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '2_Customization', key: 'Customization', label: localize('manage.grp.customization', "Customization"), priority: 45, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '4_Applications', key: 'Applications', label: localize('manage.grp.applications', "Applications"), priority: 30, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '5_Cleanup', key: 'Cleanup', label: localize('manage.grp.cleanup', "Cleanup"), priority: 25, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '6_Performance', key: 'Performance', label: localize('manage.grp.performance', "Performance"), priority: 15, when: DRAFT_WHEN },
	// Manage (AutoCAD Architecture)
	{ menuId: RibbonMenus.Manage, raw: '1_AcaStyles', key: 'AcaStyles', label: localize('aca.grp.styles', "Style & Display"), priority: 50, when: ARCHITECTURE_WHEN },
	{ menuId: RibbonMenus.Manage, raw: '2_AcaRenovation', key: 'AcaRenovation', label: localize('aca.grp.renovation', "Renovation"), priority: 40, when: ARCHITECTURE_WHEN },
	// Raster Tools
	{ menuId: RibbonMenus.Raster, raw: '1_Image', key: 'RasterImage', label: localize('raster.grp.image', "Image"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.Raster, raw: '2_Trace', key: 'RasterTrace', label: localize('raster.grp.trace', "Underlay & Trace"), priority: 35, when: DRAFT_WHEN },
	// Express Tools
	{ menuId: RibbonMenus.ExpressTools, raw: '1_Blocks', key: 'ExpressBlocks', label: localize('express.grp.blocks', "Blocks"), priority: 50, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '2_Text', key: 'ExpressText', label: localize('express.grp.text', "Text & Data"), priority: 40, when: DRAFT_WHEN },
	{ menuId: RibbonMenus.ExpressTools, raw: '3_Modify', key: 'ExpressModify', label: localize('express.grp.modify', "Modify & Repair"), priority: 30, when: DRAFT_WHEN },
	// Add-ins (Merged Add-ins + Featured Apps)
	{ menuId: RibbonMenus.AddIns, raw: '1_Extensions', key: 'AddInsExtensions', label: localize('addins.grp.extensions', "Add-ins & Featured Apps"), priority: 50, when: DRAFT_WHEN },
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
	{ id: 'saengine.cad.home.insertBlock', title: localize2('cad.home.insertBlk', "Insert Block"), label: localize('cad.home.insertBlkLbl', "Insert"), icon: Codicon.symbolMisc, menuId: RibbonMenus.Home, group: '8a_HomeBlock', order: 1, size: 'large', when: FLOOR_PLAN_WHEN, cadCommand: 'INSERT' },
	{ id: 'saengine.cad.home.createBlock', title: localize2('cad.home.createBlk', "Create Block"), label: localize('cad.home.createBlkLbl', "Create"), icon: Codicon.newFile, menuId: RibbonMenus.Home, group: '8a_HomeBlock', order: 2, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'BLOCK' },
	{ id: 'saengine.cad.home.bedit', title: localize2('cad.home.bedit', "Block Editor"), label: localize('cad.home.beditLbl', "Block Editor"), icon: Codicon.edit, menuId: RibbonMenus.Home, group: '8a_HomeBlock', order: 3, size: 'small', when: FLOOR_PLAN_WHEN, cadCommand: 'BEDIT' },

	// View -> Dockable Palettes
	{ id: 'saengine.cad.view.layerPalette', title: localize2('cad.view.layerPal', "Layer Properties Manager"), label: localize('cad.view.layerPalLbl', "Layer Manager"), icon: Codicon.layers, menuId: RibbonMenus.View, group: '2_Palettes', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleLayerManagerPalette() },
	{ id: 'saengine.cad.view.toolPalette', title: localize2('cad.view.toolPal', "Tool & Block Palette"), label: localize('cad.view.toolPalLbl', "Tool Palettes"), icon: Codicon.tools, menuId: RibbonMenus.View, group: '2_Palettes', order: 2, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleToolPalette() },

	// Manage (Plan / Draft CAD) — all wired to real implementations
	{ id: 'saengine.cad.manage.recordMacro', title: localize2('cad.manage.record', "Record Action Macro"), label: localize('cad.manage.recordLbl', "Record"), icon: Codicon.record, menuId: RibbonMenus.Manage, group: '1_ActionRecorder', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.toggleActionRecorder() },
	{ id: 'saengine.cad.manage.playMacro', title: localize2('cad.manage.play', "Play Action Macro"), label: localize('cad.manage.playLbl', "Play"), icon: Codicon.play, menuId: RibbonMenus.Manage, group: '1_ActionRecorder', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.playRecordedMacro() },
	{ id: 'saengine.cad.manage.cui', title: localize2('cad.manage.cui', "User Interface"), label: localize('cad.manage.cuiLbl', "User Interface"), icon: Codicon.layout, menuId: RibbonMenus.Manage, group: '2_Customization', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.openSettings' },
	{ id: 'saengine.cad.manage.toolPalettes', title: localize2('cad.manage.toolPal', "Tool Palettes"), label: localize('cad.manage.toolPalLbl', "Tool Palettes"), icon: Codicon.tools, menuId: RibbonMenus.Manage, group: '2_Customization', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleToolPalette() },
	{ id: 'saengine.cad.manage.aliases', title: localize2('cad.manage.aliases', "Edit Aliases"), label: localize('cad.manage.aliasesLbl', "Edit Aliases"), icon: Codicon.keyboard, menuId: RibbonMenus.Manage, group: '2_Customization', order: 3, size: 'small', when: DRAFT_WHEN, workbenchCommand: 'workbench.action.openGlobalKeybindings' },
	{ id: 'saengine.cad.manage.appload', title: localize2('cad.manage.appload', "Load Application"), label: localize('cad.manage.apploadLbl', "Load App"), icon: Codicon.extensions, menuId: RibbonMenus.Manage, group: '4_Applications', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.view.extensions' },
	{ id: 'saengine.cad.manage.runScript', title: localize2('cad.manage.script', "Run Script"), label: localize('cad.manage.scriptLbl', "Run Script"), icon: Codicon.terminalCmd, menuId: RibbonMenus.Manage, group: '4_Applications', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.runCadScript() },
	{ id: 'saengine.cad.manage.purge', title: localize2('cad.manage.purge', "Purge"), label: localize('cad.manage.purgeLbl', "Purge"), icon: Codicon.trash, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'PURGE' },
	{ id: 'saengine.cad.manage.audit', title: localize2('cad.manage.audit', "Audit"), label: localize('cad.manage.auditLbl', "Audit"), icon: Codicon.shield, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'AUDIT' },
	{ id: 'saengine.cad.manage.overkill', title: localize2('cad.manage.overkill', "Overkill"), label: localize('cad.manage.overkillLbl', "Overkill"), icon: Codicon.clearAll, menuId: RibbonMenus.Manage, group: '5_Cleanup', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'OVERKILL' },
	{ id: 'saengine.cad.manage.perf', title: localize2('cad.manage.perf', "Performance Analyzer"), label: localize('cad.manage.perfLbl', "Performance"), icon: Codicon.dashboard, menuId: RibbonMenus.Manage, group: '6_Performance', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.showPerformanceDiagnostics() },

	// Raster Tools — wired directly to FloorPlanEditor's real Underlay / Image engine
	{ id: 'saengine.cad.raster.attach', title: localize2('cad.raster.attach', "Attach Raster / PDF Underlay"), label: localize('cad.raster.attachLbl', "Attach Image"), icon: Codicon.fileMedia, menuId: RibbonMenus.Raster, group: '1_Image', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.attachUnderlayFile() },
	{ id: 'saengine.cad.raster.frame', title: localize2('cad.raster.frame', "Show / Hide Image Underlay"), label: localize('cad.raster.frameLbl', "Show / Hide"), icon: Codicon.eye, menuId: RibbonMenus.Raster, group: '1_Image', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayVisibility() },
	{ id: 'saengine.cad.raster.lock', title: localize2('cad.raster.lock', "Lock / Unlock Underlay"), label: localize('cad.raster.lockLbl', "Lock Image"), icon: Codicon.lock, menuId: RibbonMenus.Raster, group: '1_Image', order: 3, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.toggleUnderlayLocked() },
	{ id: 'saengine.cad.raster.remove', title: localize2('cad.raster.remove', "Remove Underlay"), label: localize('cad.raster.removeLbl', "Remove"), icon: Codicon.trash, menuId: RibbonMenus.Raster, group: '1_Image', order: 4, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.removeUnderlayFile() },
	{ id: 'saengine.cad.raster.calibrate', title: localize2('cad.raster.calibrate', "Calibrate Image Scale"), label: localize('cad.raster.calibrateLbl', "Calibrate"), icon: Codicon.symbolRuler, menuId: RibbonMenus.Raster, group: '2_Trace', order: 1, size: 'large', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('calibrate') },
	{ id: 'saengine.cad.raster.align', title: localize2('cad.raster.align', "Align Underlay to Plan"), label: localize('cad.raster.alignLbl', "Align"), icon: Codicon.compass, menuId: RibbonMenus.Raster, group: '2_Trace', order: 2, size: 'small', when: DRAFT_WHEN, runFloorPlan: e => e.beginUnderlayPick('align') },

	// Express Tools — wired to real @saengine/cad-editor commands
	{ id: 'saengine.cad.express.burst', title: localize2('cad.express.burst', "Burst Block"), label: localize('cad.express.burstLbl', "Burst"), icon: Codicon.sparkle, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'EXPLODE' },
	{ id: 'saengine.cad.express.laywalk', title: localize2('cad.express.laywalk', "Layer Walk"), label: localize('cad.express.laywalkLbl', "Layer Walk"), icon: Codicon.layersActive, menuId: RibbonMenus.ExpressTools, group: '1_Blocks', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'LAYWALK' },
	{ id: 'saengine.cad.express.txt2mtxt', title: localize2('cad.express.txt2mtxt', "Convert Text to MText"), label: localize('cad.express.txt2mtxtLbl', "Text to MText"), icon: Codicon.symbolText, menuId: RibbonMenus.ExpressTools, group: '2_Text', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'MTEXT' },
	{ id: 'saengine.cad.express.dataextract', title: localize2('cad.express.dataextract', "Data Extraction"), label: localize('cad.express.dataextractLbl', "Data Extract"), icon: Codicon.table, menuId: RibbonMenus.ExpressTools, group: '2_Text', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'DATAEXTRACTION' },
	{ id: 'saengine.cad.express.flatten', title: localize2('cad.express.flatten', "Flatten / Overkill"), label: localize('cad.express.flattenLbl', "Overkill"), icon: Codicon.foldDown, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 1, size: 'large', when: DRAFT_WHEN, cadCommand: 'OVERKILL' },
	{ id: 'saengine.cad.express.breakline', title: localize2('cad.express.breakline', "Break-Line Symbol"), label: localize('cad.express.breaklineLbl', "Break-Line"), icon: Codicon.pulse, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 2, size: 'small', when: DRAFT_WHEN, cadCommand: 'PLINE' },
	{ id: 'saengine.cad.express.recover', title: localize2('cad.express.recover', "Recover Drawing"), label: localize('cad.express.recoverLbl', "Recover"), icon: Codicon.wrench, menuId: RibbonMenus.ExpressTools, group: '3_Modify', order: 3, size: 'small', when: DRAFT_WHEN, cadCommand: 'RECOVER' },

	// Add-ins (Merged Add-ins + Featured Apps)
	{ id: 'saengine.cad.addins.manage', title: localize2('cad.addins.manage', "Manage Add-ins"), label: localize('cad.addins.manageLbl', "Add-ins"), icon: Codicon.extensions, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 1, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.view.extensions' },
	{ id: 'saengine.cad.addins.featured', title: localize2('cad.addins.featured', "Featured Apps"), label: localize('cad.addins.featuredLbl', "Featured Apps"), icon: Codicon.starFull, menuId: RibbonMenus.AddIns, group: '1_Extensions', order: 2, size: 'large', when: DRAFT_WHEN, workbenchCommand: 'workbench.extensions.action.showPopularExtensions' },

	// Architecture (AutoCAD Architecture) -> Manage & Render (all real working actions)
	{ id: 'saengine.arch.manage.styleManager', title: localize2('arch.manage.styles', "Style Manager"), label: localize('arch.manage.stylesLbl', "Style Manager"), icon: Codicon.symbolClass, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 1, size: 'large', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openTypesLibraryPanel() },
	{ id: 'saengine.arch.manage.displayManager', title: localize2('arch.manage.display', "Display Manager"), label: localize('arch.manage.displayLbl', "Display Manager"), icon: Codicon.eye, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 2, size: 'small', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openDisplayManager() },
	{ id: 'saengine.arch.manage.propertySets', title: localize2('arch.manage.propSets', "Property Sets & Schedules"), label: localize('arch.manage.propSetsLbl', "Property Sets"), icon: Codicon.table, menuId: RibbonMenus.Manage, group: '1_AcaStyles', order: 3, size: 'small', when: ARCHITECTURE_WHEN, runArchitecture: e => e.openSchedulesAndPropertySets() },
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
