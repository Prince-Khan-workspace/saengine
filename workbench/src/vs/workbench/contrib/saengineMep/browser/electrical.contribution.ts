/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import './electricalDataPanels.contribution.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { localize2 } from '../../../../nls.js';
import { registeredMepDisciplines } from './mepDisciplines.js';
import { registerMepEditorCommand } from './mepEditorCommands.js';

registeredMepDisciplines.add('electrical');

registerMepEditorCommand('saengine.mep.editor.proposeEquipment', localize2('mep.rib.proposeElecTitle', "Propose Electrical Equipment"), Codicon.wand, e => e.proposeEquipment());
