/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/*
 * The desktop side of the programs in this build (their engine commands); see
 * saengine.programs.common.ts.
 */

import './contrib/saengineProject/electron-browser/engineWatchdog.contribution.js';
import './contrib/saengineProject/electron-browser/newBuildingBackend.contribution.js';
import './contrib/saengineSoil/electron-browser/soilBackend.contribution.js';
import './contrib/saengineLibrary/electron-browser/librariesBackend.contribution.js';
import './contrib/saengineLibrary/electron-browser/bimBackend.contribution.js';
import './contrib/saengineCad/electron-browser/floorPlanBackend.contribution.js';
import './contrib/saengineBoq/electron-browser/boqBackend.contribution.js';
import './contrib/saengineReport/electron-browser/drawingsBackend.contribution.js';
import './contrib/saengineReport/electron-browser/exportAutomation.contribution.js';
import './contrib/saengineOffice/electron-browser/officeBackend.contribution.js';
import './contrib/saengineSubstructure/electron-browser/substructureBackend.contribution.js';
import './contrib/saengineMep/electron-browser/mepBackend.contribution.js';
import './contrib/saengineMep/electron-browser/plumbingBackend.contribution.js';
import './contrib/saengineMep/electron-browser/hvacBackend.contribution.js';
import './contrib/saengineMep/electron-browser/electricalBackend.contribution.js';
import './contrib/saengineMep/electron-browser/fireBackend.contribution.js';
import './contrib/saengineFem/electron-browser/saengineFem.contribution.js';
import './contrib/saengineFem/electron-browser/femRuns.contribution.js';
import './contrib/saengineFem/electron-browser/runAll.contribution.js';
import './contrib/saengineLibrary/electron-browser/packages.contribution.js';
import './contrib/saengineAi/electron-browser/saengineAi.contribution.js';
import './contrib/saengineAi/electron-browser/aiChat.contribution.js';
import './contrib/saengineAutomation/electron-browser/automation.contribution.js';
