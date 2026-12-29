/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MenuRegistry } from '../../../../../platform/actions/common/actions.js';
import '../../browser/ribbonActions.contribution.js';
import '../../browser/ribbonCatalog.contribution.js';
import { CATALOG_TAB_SCOPES, ICatalogGroup } from '../../browser/ribbonCatalog.generated.js';
import { CATALOG_GROUPS as CODES } from '../../../saengineLibrary/browser/codesRibbonCatalog.generated.js';
import { CATALOG_GROUPS as LIBRARIES } from '../../../saengineLibrary/browser/librariesRibbonCatalog.generated.js';
import { CATALOG_GROUPS as FLOOR_PLAN } from '../../../saengineCad/browser/floorPlanRibbonCatalog.generated.js';
import { CATALOG_GROUPS as BIM } from '../../../saengineLibrary/browser/bimRibbonCatalog.generated.js';
import { CATALOG_GROUPS as FEM } from '../../../saengineFem/browser/femRibbonCatalog.generated.js';
import { CATALOG_GROUPS as SUBSTRUCTURE } from '../../../saengineSubstructure/browser/substructureRibbonCatalog.generated.js';
import { CATALOG_GROUPS as BOQ } from '../../../saengineBoq/browser/boqRibbonCatalog.generated.js';
import { CATALOG_GROUPS as DRAWINGS } from '../../../saengineReport/browser/drawingsRibbonCatalog.generated.js';
import { CATALOG_GROUPS as COORDINATION } from '../../../saengineMep/browser/coordinationRibbonCatalog.generated.js';
import { CATALOG_GROUPS as PLUMBING } from '../../../saengineMep/browser/plumbingRibbonCatalog.generated.js';
import { CATALOG_GROUPS as HVAC } from '../../../saengineMep/browser/hvacRibbonCatalog.generated.js';
import { CATALOG_GROUPS as ELECTRICAL } from '../../../saengineMep/browser/electricalRibbonCatalog.generated.js';
import { CATALOG_GROUPS as FIRE } from '../../../saengineMep/browser/fireRibbonCatalog.generated.js';
import { CATALOG_GROUPS as REST_GROUPS } from '../../browser/ribbonCatalogGroups.generated.js';
import { getRibbonGroupLabel, parseRibbonGroup, RibbonMenus } from '../../browser/ribbonRegistry.js';

const CATALOGUES = [REST_GROUPS, CODES, LIBRARIES, FLOOR_PLAN, BIM, FEM, SUBSTRUCTURE, BOQ, DRAWINGS, COORDINATION, PLUMBING, HVAC, ELECTRICAL, FIRE];
const CATALOG_GROUPS = CATALOGUES.flat();

suite('SAEngine - ribbon tools of the parts', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('every tab with tools has them in one file, and the rest file holds no part', () => {
		const files = CATALOGUES.map(groups => new Set(groups.map(group => group.tab)));
		const tabs = files.flatMap(set => [...set]);
		assert.deepStrictEqual({
			twice: tabs.filter((tab, i) => tabs.indexOf(tab) !== i),
			rest: [...new Set(REST_GROUPS.map(group => group.part))].sort(),
		}, { twice: [], rest: ['overview', 'studies'] });
	});

	test('each program has the tools of its own windows', () => {
		const scopes = (groups: readonly ICatalogGroup[]) => [...new Set(groups.map(group => CATALOG_TAB_SCOPES[group.tab]))].sort();
		assert.deepStrictEqual({
			codes: scopes(CODES).every(scope => scope.split('.')[0] === 'settings'),
			libraries: scopes(LIBRARIES),
			floorPlan: scopes(FLOOR_PLAN),
			bim: scopes(BIM),
			fem: scopes(FEM).filter(scope => !scope.startsWith('fem.')),
			substructure: scopes(SUBSTRUCTURE),
			boq: scopes(BOQ),
			drawings: scopes(DRAWINGS),
			mep: [COORDINATION, PLUMBING, HVAC, ELECTRICAL, FIRE].map(scopes),
		}, {
			codes: true,
			libraries: ['materials', 'objects'],
			floorPlan: ['architecture', 'plan.grids', 'plan.members', 'plan.plan'],
			bim: ['bim.3d', 'bim.additions', 'bim.summary'],
			fem: ['studies'],
			substructure: ['foundations'],
			boq: ['boq'],
			drawings: ['documents.drawing', 'documents.report', 'documents.worksheet', 'exports'],
			mep: [['mep.coordination', 'mep.systems'], ['mep.plumbing'], ['mep.hvac', 'studies'], ['mep.electrical'], ['mep.fire']],
		});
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
