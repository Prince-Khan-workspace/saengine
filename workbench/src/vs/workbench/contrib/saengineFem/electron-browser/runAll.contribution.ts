/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../base/common/resources.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ISaenginePartStatusService } from '../../../services/saengineProject/common/partStatus.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { CANCEL_RUN_ALL_COMMAND_ID, IRunAllService, RUN_ALL_COMMAND_ID, RunAllRunningContext, RunAllService } from './runAll.js';

const category = localize2('saengine.category', "SAEngine");

/** Set by the SAEngine model contribution while a project is open. */
const projectOpen = ContextKeyExpr.has('saengineProjectOpen');

registerSingleton(IRunAllService, RunAllService, InstantiationType.Delayed);

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: CANCEL_RUN_ALL_COMMAND_ID,
			title: localize2('runAll.stop', "Stop Run All"),
			category,
			icon: Codicon.debugStop,
			f1: true,
			precondition: RunAllRunningContext,
		});
	}

	override run(accessor: ServicesAccessor): void {
		accessor.get(IRunAllService).cancel();
	}
});

// While Run All runs, the title bar's Run All becomes Stop (G6).
MenuRegistry.appendMenuItem(MenuId.TitleBar, {
	command: {
		id: CANCEL_RUN_ALL_COMMAND_ID,
		title: localize2('runAll.stopShort', "Stop"),
		tooltip: localize('runAll.stopTooltip', "Stop Run All (the step going is stopped; the engine restarts when it is working on it)"),
		icon: Codicon.debugStop,
	},
	when: ContextKeyExpr.and(projectOpen, RunAllRunningContext),
	group: 'navigation',
	order: -1,
});

// W4A-32: the last run's steps after its notification has gone.
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.runAll.showSteps',
			title: localize2('runAll.showLastSteps', "Show Run All Steps"),
			category,
			f1: true,
			precondition: projectOpen,
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		if (!await accessor.get(IRunAllService).showLastSteps()) {
			notificationService.info(localize('runAll.noSteps', "Run All has not run in this window yet."));
		}
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: RUN_ALL_COMMAND_ID,
			title: localize2('runAll', "Run All"),
			category,
			icon: Codicon.runAll,
			f1: true,
			precondition: projectOpen,
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(IRunAllService).run();
	}
});

/** How long the part statuses settle before the background MEP check runs [ms]. */
const MEP_CHECK_DELAY = 3_000;

/**
 * N-E7: when 7 MEP has services that were never checked (or changed since), checks them in the
 * background, once per saved MEP text, so the part list says what fails without a visit to the
 * Coordination page. Never while Run All runs (its MEP step does the same).
 */
class MepBackgroundCheck extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.saengine.mepBackgroundCheck';

	private readonly scheduler = this._register(new RunOnceScheduler(() => void this.check(), MEP_CHECK_DELAY));
	/** The MEP status text a check was already made for (with the project), so a failing check is not repeated. */
	private checkedFor: string | undefined;

	constructor(
		@ISaenginePartStatusService private readonly statusService: ISaenginePartStatusService,
		@ISaengineProjectService private readonly projectService: ISaengineProjectService,
		@IRunAllService private readonly runAll: IRunAllService,
		@IFileService private readonly fileService: IFileService,
	) {
		super();
		this._register(statusService.onDidChange(() => this.scheduler.schedule()));
		this.scheduler.schedule();
	}

	private async check(): Promise<void> {
		const status = this.statusService.statusOf('mep');
		const project = this.projectService.project;
		const part = partById('mep');
		// "not checked", "plumbing not checked", ...: in progress without a current summary.
		if (!project || !part?.mainFile || this.runAll.running || status?.state !== 'inProgress' || !/not checked/.test(status.text)) {
			return;
		}
		let text: string;
		try {
			text = (await this.fileService.readFile(joinPath(project.root, part.folder, part.mainFile))).value.toString();
		} catch {
			return;
		}
		const key = `${project.root.toString()}|${text}`;
		if (key === this.checkedFor) {
			return;
		}
		this.checkedFor = key;
		await this.runAll.checkMepInBackground();
	}
}

registerWorkbenchContribution2(MepBackgroundCheck.ID, MepBackgroundCheck, WorkbenchPhase.Eventually);
