/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerMepService } from '../../saengineProject/electron-browser/engineRequests.js';

registerMepService('saengine.electrical.report', 'mep/electricalReport', ['demand', 'checks']);
registerMepService('saengine.electrical.proposeEquipment', 'mep/electricalProposeEquipment', ['equipment']);
registerMepService('saengine.electrical.openings', 'mep/electricalOpenings', ['openings']);
registerMepService('saengine.electrical.uses', 'mep/electricalUses', ['uses']);
