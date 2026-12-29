/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerCatalogGroups } from './ribbonCatalog.contribution.js';
import { CATALOG_GROUPS } from './ribbonCatalogGroups.generated.js';

// The ribbon tools that belong to no single program: the project overview's and the site studies.
registerCatalogGroups(CATALOG_GROUPS);
