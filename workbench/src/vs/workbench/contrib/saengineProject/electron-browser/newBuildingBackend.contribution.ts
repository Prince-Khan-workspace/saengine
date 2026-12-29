/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IFemSolverService } from '../../../../platform/saengine/common/femSolver.js';
import { resolvePython } from './pythonRuntime.js';

/**
 * Integrator glue: the backend of the New Project wizard (newBuildingWizard.ts calls it by id,
 * `saengine.library.generateBuilding` `{spec, destParent, name, site?}`): `library/generateBuilding`
 * generates the building from its grids and storeys into `<destParent>/<name>`
 * (saengine.project.new_building, saengine.library.generator), with the soil report's `site`
 * (its plot) when given, and answers `{root, name, notes, summary, settingsPatch, files}`, or
 * `{error}`.
 */
CommandsRegistry.registerCommand('saengine.library.generateBuilding', async (accessor, args: { readonly spec: object; readonly destParent: string; readonly name?: string; readonly site?: object }) => {
	const python = resolvePython(accessor);
	return accessor.get(IFemSolverService).engine(python, 'library/generateBuilding', {
		spec: args.spec,
		destParent: args.destParent,
		...(args.name ? { name: args.name } : {}),
		...(args.site ? { site: args.site } : {}),
	});
});
