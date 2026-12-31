/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ArchPlanner, ArchPlannerCallbacks } from '@saengine/arch-planner';
import { $, append } from '../../../../base/browser/dom.js';
import { resolveAmdNodeModulePath } from '../../../../amdX.js';

type ArchPlannerModule = typeof import('@saengine/arch-planner');

const PACKAGE = '@saengine/arch-planner';

let plannerModule: Promise<ArchPlannerModule> | undefined;

/**
 * Loads the native 2D Architectural Plan & Wall Elevation planner (`@saengine/arch-planner`).
 * Unlike mlightcad, ArchPlanner is pure HTML5 Canvas + `@saengine/bim-kernel`, uses zero
 * `innerHTML` (Trusted Types compliant), and supports unlimited simultaneous instances across
 * split editor panes.
 */
function loadArchPlannerModule(): Promise<ArchPlannerModule> {
	if (!plannerModule) {
		plannerModule = import(/* webpackIgnore: true */ /* @vite-ignore */ `${resolveAmdNodeModulePath(PACKAGE, 'dist/index.js')}`) as Promise<ArchPlannerModule>;
		plannerModule.catch(() => plannerModule = undefined);
	}
	return plannerModule;
}

const hosts = new WeakMap<ArchPlanner, HTMLElement>();

export async function createArchPlannerInstance(
	container: HTMLElement,
	options?: {
		readonly light?: boolean;
		readonly background?: number;
		readonly unitSystem?: 'si' | 'imperial';
		readonly callbacks?: ArchPlannerCallbacks;
	},
): Promise<ArchPlanner> {
	const { createArchPlanner } = await loadArchPlannerModule();
	const host = append(container, $('.cad-instance'));
	try {
		const planner = createArchPlanner({
			container: host,
			light: options?.light,
			unitSystem: options?.unitSystem,
			callbacks: options?.callbacks,
		});
		if (options?.background !== undefined) {
			planner.setBackground(options.background);
		}
		hosts.set(planner, host);
		return planner;
	} catch (error) {
		host.remove();
		throw error;
	}
}

export function disposeArchPlannerInstance(planner: ArchPlanner): void {
	try {
		planner.dispose();
	} finally {
		hosts.get(planner)?.remove();
		hosts.delete(planner);
	}
}
