/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

/*
 * The screens of the programs in this build. SAEngine holds every program; a program that is built
 * alone replaces this file and saengine.programs.desktop.ts with its own lists. What every program
 * has stays in workbench.common.main.ts.
 */

// The ribbon tools of the parts
import './contrib/saengineSoil/browser/soilRibbon.contribution.js';
import './contrib/saengineRibbon/browser/ribbonCatalogGroups.contribution.js';
import './contrib/saengineRibbon/browser/u6eDataPanels.contribution.js';

// The project's pages of single programs: New Project, model import, Revit link, Exports
import './contrib/saengineProject/browser/u3Panels.contribution.js';
import './contrib/saengineProject/browser/structuralImport.contribution.js';
import './contrib/saengineProject/browser/revitLink.contribution.js';
import './contrib/saengineProject/browser/newBuildingWizard.contribution.js';
import './contrib/saengineProject/browser/exports.contribution.js';
import './contrib/saengineFem/browser/runAllTitleBar.contribution.js';

// Batches of editing actions, which change any part
import './contrib/saengineProject/browser/actions.contribution.js';

// The parts
import './contrib/saengineLibrary/browser/saengineLibrary.contribution.js';
import './contrib/saengineCad/browser/saengineCad.contribution.js';
import './contrib/saengineStructure/browser/saengineStructure.contribution.js';
import './contrib/saengineBoq/browser/saengineBoq.contribution.js';
import './contrib/saengineOffice/browser/officeTools.contribution.js';
import './contrib/saengineSoil/browser/saengineSoil.contribution.js';
import './contrib/saengineSubstructure/browser/saengineSubstructure.contribution.js';
import './contrib/saengineMep/browser/saengineMep.contribution.js';
import './contrib/saengineReport/browser/saengineReport.contribution.js';
import './contrib/saengineModel/browser/saengineModel.contribution.js';
import './contrib/saengineFem/browser/saengineFem.contribution.js';
