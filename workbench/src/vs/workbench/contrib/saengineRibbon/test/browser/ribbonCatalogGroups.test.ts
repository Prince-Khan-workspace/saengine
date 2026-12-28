/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MenuRegistry } from '../../../../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import '../../browser/ribbonActions.contribution.js';
import { registerCatalogGroups } from '../../browser/ribbonCatalog.contribution.js';
import { CATALOG_GROUPS } from '../../browser/ribbonCatalogGroups.generated.js';
import { getRibbonGroupLabel, parseRibbonGroup, RibbonMenus } from '../../browser/ribbonRegistry.js';

suite('SAEngine - ribbon tools of the parts', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('a program that owns none of these parts gets none of their tools', () => {
		const commands = CommandsRegistry.getCommands().size;
		registerCatalogGroups(CATALOG_GROUPS, { id: 'soil', name: 'SAEngine Soil', parts: ['soil'], homePart: 'soil' });
		assert.deepStrictEqual({ added: CommandsRegistry.getCommands().size - commands, soil: CATALOG_GROUPS.some(group => group.part === 'soil') }, { added: 0, soil: false });
	});

	test('the Project tab shows each group label once', () => {
		const labelByKey = new Map<string, string>();
		for (const item of MenuRegistry.getMenuItems(RibbonMenus.Project)) {
			if (item.group) {
				const { key, label } = parseRibbonGroup(item.group, getRibbonGroupLabel);
				labelByKey.set(key, label);
			}
		}
		for (const group of CATALOG_GROUPS) {
			if (group.tab === 'project') {
				labelByKey.set(group.key, group.label);
			}
		}
		const labels = [...labelByKey.values()];
		assert.deepStrictEqual(labels.filter((label, i) => labels.indexOf(label) !== i), []);
	});

	test('Floor Plan Loads > Beam, Point, and Wall Load route to floor-plan selection commands instead of generic feature panels', () => {
		const assignment = CATALOG_GROUPS.find(g => g.tab === 'planLoads' && g.key === 'catPlanLoadsAssignment');
		assert.ok(assignment);
		const byLabel = new Map(assignment.buttons.map(b => [b.label, b]));
		for (const [label, expectedId] of [
			['Beam Load', 'saengine.floorPlan.loads.beam'],
			['Point Load', 'saengine.floorPlan.loads.memberPoint'],
			['Wall Load', 'saengine.floorPlan.loads.wall'],
		] as const) {
			const button = byLabel.get(label);
			assert.ok(button, `Missing button ${label}`);
			assert.strictEqual(button.id, expectedId);
			assert.strictEqual(button.planned, false);
			assert.strictEqual(button.feature, undefined);
		}
	});
});
