/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerCatalogGroups } from '../../saengineRibbon/browser/ribbonCatalog.contribution.js';
import { CATALOG_GROUPS } from './codesRibbonCatalog.generated.js';

// The ribbon tools of the Project Settings.
registerCatalogGroups(CATALOG_GROUPS);
