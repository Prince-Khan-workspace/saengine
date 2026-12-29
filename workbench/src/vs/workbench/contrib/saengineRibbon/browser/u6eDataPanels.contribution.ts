/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { registerU6ePanels } from './u6ePanels.js';

/*
 * Panels whose engine methods belong to another program than their part, and the batch and
 * verification studies: the single app shows them, a separate program has them in its own list.
 */

registerU6ePanels([
	{ id: 'bim.ifcCheck', method: 'exports/structuralIfcCheck', part: 'bim3d', title: localize('u6e.bim.ifcCheck', "Structural IFC Check") },
	{ id: 'bim.studyDaylight', method: 'studies/daylightSolar', part: 'bim3d', title: localize('u6e.bim.studyDaylight', "Daylight & Solar Study") },
	{ id: 'bim.studyNoise', method: 'studies/noiseStudy', part: 'bim3d', title: localize('u6e.bim.studyNoise', "Noise Study") },
	{ id: 'bim.studyPhasing', method: 'studies/phasingSummary', part: 'bim3d', title: localize('u6e.bim.studyPhasing', "Phasing Summary") },
	{ id: 'bim.studySite', method: 'studies/plotPlanning', part: 'bim3d', title: localize('u6e.bim.studySite', "Plot Planning") },
	{ id: 'architecture.ifcCheck', method: 'exports/structuralIfcCheck', part: 'architecture', title: localize('u6e.arch.ifcCheck', "Structural IFC Check") },
	{ id: 'architecture.daylight', method: 'office/daylight', part: 'architecture', title: localize('u6e.arch.daylight', "Daylight Study") },
	{ id: 'architecture.sun', method: 'office/sun', part: 'architecture', title: localize('u6e.arch.sun', "Solar Exposure") },
	{ id: 'architecture.noise', method: 'office/noise', part: 'architecture', title: localize('u6e.arch.noise', "Road Noise Study") },
	{ id: 'studies.batchCheck', method: 'studies/batchCheck', part: 'studies', title: localize('u6e.studies.batchCheck', "Batch Check") },
	{ id: 'studies.verificationStatus', method: 'studies/verificationStatus', part: 'studies', title: localize('u6e.studies.verificationStatus', "Verification Status") },
	{ id: 'studies.verificationCases', method: 'verification/cases', part: 'studies', title: localize('u6e.studies.verificationCases', "Verification Cases") },
	{ id: 'studies.verificationRun', method: 'verification/run', part: 'studies', title: localize('u6e.studies.verificationRun', "Verification Run"), autoRun: false },
	{ id: 'studies.terrain', method: 'office/terrainMesh', part: 'studies', title: localize('u6e.studies.terrain', "Terrain Mesh") },
]);
