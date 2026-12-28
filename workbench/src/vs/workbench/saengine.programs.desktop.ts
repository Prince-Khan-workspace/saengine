/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/*
 * The desktop side of the programs in this build (their engine commands); see
 * saengine.programs.common.ts.
 */

import './contrib/saengineSoil/electron-browser/soilBackend.contribution.js';
import './contrib/saengineFem/electron-browser/saengineFem.contribution.js';
import './contrib/saengineFem/electron-browser/runAll.contribution.js';
import './contrib/saengineLibrary/electron-browser/packages.contribution.js';
import './contrib/saengineAi/electron-browser/saengineAi.contribution.js';
import './contrib/saengineAi/electron-browser/aiChat.contribution.js';
import './contrib/saengineAutomation/electron-browser/automation.contribution.js';
