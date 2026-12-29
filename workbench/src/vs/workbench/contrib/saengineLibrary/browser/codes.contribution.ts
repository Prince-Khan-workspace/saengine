/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../base/common/codicons.js';
import { joinPath } from '../../../../base/common/resources.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import { EditorExtensions } from '../../../common/editor.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ISaengineProjectService, partById } from '../../../services/saengineProject/common/saengineProject.js';
import { SettingsEditor } from './settingsEditor.js';
import { LibraryEditorInput } from './libraryEditorInput.js';
import './codePacks.contribution.js';
import './settingsDataPanels.contribution.js';
import { addLibraryKinds } from './libraryEditors.contribution.js';

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
	EditorPaneDescriptor.create(SettingsEditor, LibraryEditorInput.SETTINGS_EDITOR_ID, localize('settingsEditorPane', "SAEngine Project Settings Editor")),
	[new SyncDescriptor(LibraryEditorInput)]
);

addLibraryKinds('settings');

// Settings: Reset Load Combinations to Code Defaults
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'saengine.settings.resetDefaults',
			title: localize2('settings.resetDefaults', "Reset Combinations to Code Defaults..."),
			icon: Codicon.discard,
		});
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		const editorService = accessor.get(IEditorService);
		const project = accessor.get(ISaengineProjectService).project;
		const active = editorService.activeEditorPane;
		if (active instanceof SettingsEditor) {
			await active.resetCombinations();
			return;
		}
		const part = partById('settings');
		if (!project || !part?.mainFile) {
			return;
		}
		const pane = await editorService.openEditor({ resource: joinPath(project.root, part.folder, part.mainFile), options: { pinned: true } });
		if (pane instanceof SettingsEditor) {
			await pane.resetCombinations();
		}
	}
});
