/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ArchPlanner, ArchPlannerCallbacks } from '@saengine/arch-planner';
import { $, append } from '../../../../base/browser/dom.js';
import { resolveAmdNodeModulePath } from '../../../../amdX.js';

type ArchPlannerModule = typeof import('@saengine/arch-planner');
type BimKernelModule = typeof import('@saengine/bim-kernel');

const PACKAGE = '@saengine/arch-planner';
const KERNEL_PACKAGE = '@saengine/bim-kernel';

let plannerModule: Promise<ArchPlannerModule> | undefined;
let kernelModule: Promise<BimKernelModule> | undefined;
let kernelModuleSync: BimKernelModule | undefined;

/**
 * Loads `@saengine/bim-kernel` via Electron's AMD/ESM node_modules path resolver so the renderer
 * never relies on bare npm module specifiers (which Chromium ESM rejects).
 */
export function loadBimKernelModule(): Promise<BimKernelModule> {
	if (!kernelModule) {
		kernelModule = (import(/* webpackIgnore: true */ /* @vite-ignore */ `${resolveAmdNodeModulePath(KERNEL_PACKAGE, 'dist/index.js')}`) as Promise<BimKernelModule>)
			.then(mod => {
				kernelModuleSync = mod;
				return mod;
			});
		kernelModule.catch(() => kernelModule = undefined);
	}
	return kernelModule;
}

export function getLoadedBimKernelModule(): BimKernelModule | undefined {
	return kernelModuleSync;
}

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
