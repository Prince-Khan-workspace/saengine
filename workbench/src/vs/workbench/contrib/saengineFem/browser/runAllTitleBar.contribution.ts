/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append } from '../../../../base/browser/dom.js';
import { BaseActionViewItem, IBaseActionViewItemOptions } from '../../../../base/browser/ui/actionbar/actionViewItems.js';
import { IAction } from '../../../../base/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../nls.js';
import { IActionViewItemService } from '../../../../platform/actions/browser/actionViewItemService.js';
import { MenuId, MenuRegistry } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { DEVELOPER_MODE_CONTEXT } from '../../../services/saengineProject/common/developerMode.js';
import { ProjectOpenContext } from '../../saengineProject/browser/projectMenu.js';

/*
 * Run All in the title bar and on F5. The command itself is `../electron-browser/runAll.ts`.
 */

const RUN_ALL_COMMAND = 'saengine.runAll';
/** Run All's Stop, and the key set while Run All runs. */
const STOP_RUN_ALL_COMMAND = 'saengine.runAll.cancel';
const RunAllRunning = ContextKeyExpr.has('saengineRunAllRunning');

// F5 runs everything, as in the analysis programs engineers know (G19); in developer mode F5 debugs.
KeybindingsRegistry.registerKeybindingRule({
	id: RUN_ALL_COMMAND,
	primary: KeyCode.F5,
	when: ContextKeyExpr.and(ProjectOpenContext, ContextKeyExpr.not(DEVELOPER_MODE_CONTEXT)),
	weight: KeybindingWeight.WorkbenchContrib + 10,
});

MenuRegistry.appendMenuItem(MenuId.TitleBar, {
	command: {
		id: RUN_ALL_COMMAND,
		title: localize2('saengine.runAll', "Run All"),
		tooltip: localize('saengine.runAll.tooltip', "Run the analysis and the design of the project"),
		icon: Codicon.play,
	},
	// While it runs, Stop takes its place (registered with Run All).
	when: ContextKeyExpr.and(ProjectOpenContext, RunAllRunning.negate()),
	group: 'navigation',
	order: -1,
});

/** The primary action of the window: an icon and a label in button colours. */
class RunAllTitleBarItem extends BaseActionViewItem {

	private label: HTMLElement | undefined;

	constructor(action: IAction, options: IBaseActionViewItemOptions, private readonly icon: ThemeIcon = Codicon.play) {
		super(undefined, action, options);
	}

	override render(container: HTMLElement): void {
		super.render(container);
		container.classList.add('saengine-run-all');
		container.setAttribute('role', 'button');
		const content = append(container, $('.saengine-run-all-content'));
		append(content, $(ThemeIcon.asCSSSelector(this.icon)));
		this.label = append(content, $('span.saengine-run-all-label'));
		this.updateLabel();
		this.updateEnabled();
	}

	protected override updateLabel(): void {
		if (this.label) {
			this.label.textContent = this.action.label;
		}
		this.element?.setAttribute('aria-label', this.action.label);
	}

	protected override updateEnabled(): void {
		this.element?.classList.toggle('disabled', !this.action.enabled);
	}
}

class RunAllTitleBarContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.runAllTitleBar';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		this._register(actionViewItemService.register(MenuId.TitleBar, RUN_ALL_COMMAND, (action, options) => instantiationService.createInstance(RunAllTitleBarItem, action, options, Codicon.play)));
		this._register(actionViewItemService.register(MenuId.TitleBar, STOP_RUN_ALL_COMMAND, (action, options) => instantiationService.createInstance(RunAllTitleBarItem, action, options, Codicon.debugStop)));
	}
}

registerWorkbenchContribution2(RunAllTitleBarContribution.ID, RunAllTitleBarContribution, WorkbenchPhase.BlockStartup);
