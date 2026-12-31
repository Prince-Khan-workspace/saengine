/*---------------------------------------------------------------------------------------------
 *  Copyright (c) SAEngine contributors. All rights reserved.
 *  Licensed under the AGPL-3.0-only license. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ParsedCadCommand, Point2D, SnapResult, SnapSettings } from '@saengine/bim-kernel';
import { $, addDisposableListener, append, EventType } from '../../../../base/browser/dom.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { getLoadedBimKernelModule, loadBimKernelModule } from './archPlannerHost.js';

const ARCH_SNAP_STORAGE_KEY = 'saengine.architecture.snapSettings';
const ARCH_DISPLAY_STORAGE_KEY = 'saengine.architecture.displayOptions';
const POLAR_STEPS = [90, 45, 30, 15] as const;

const DEFAULT_SNAP_SETTINGS: SnapSettings = {
	enabled: true,
	endpoint: true,
	midpoint: true,
	intersection: true,
	perpendicular: true,
	grid: true,
	ortho: false,
	polar: true,
	polarStepDeg: 45,
	otrack: true,
	radiusMm: 250,
};

export interface IArchDisplayOptions {
	readonly showHatch: boolean;
	readonly showAutoDims: boolean;
	readonly showRooms: boolean;
	readonly showAnnotations: boolean;
}

export interface IArchCadBarCallbacks {
	readonly onSnapSettingsChanged: (settings: SnapSettings) => void;
	readonly onDisplayOptionsChanged?: (options: IArchDisplayOptions) => void;
	readonly onCommand: (command: ParsedCadCommand) => void;
	readonly onFocusCanvas: () => void;
}

/**
 * Interactive AutoCAD-style bottom drafting bar for `ArchitectureEditor`:
 * - Left: live world coordinate readout (mm) + active snap indicator
 * - Center: command & coordinate input (`W`, `DR`, `WN`, `3D`, `EL`, `4000,3000`, `@4000<45`, `3.5m`)
 * - Right: interactive OSNAP (F3), GRID (F7), ORTHO (F8), POLAR (F10 + step angle), and OTRACK (F11) toggles
 */
export class ArchCadBar extends Disposable {

	readonly element: HTMLElement;
	private readonly coordsEl: HTMLElement;
	private readonly snapBadgeEl: HTMLElement;
	private readonly cmdInput: HTMLInputElement;
	private readonly osnapBtn: HTMLButtonElement;
	private readonly gridBtn: HTMLButtonElement;
	private readonly orthoBtn: HTMLButtonElement;
	private readonly polarBtn: HTMLButtonElement;
	private readonly polarAngleBtn: HTMLButtonElement;
	private readonly otrackBtn: HTMLButtonElement;
	private readonly hatchBtn: HTMLButtonElement;
	private readonly dimsBtn: HTMLButtonElement;
	private readonly roomsBtn: HTMLButtonElement;
	private readonly annoBtn: HTMLButtonElement;

	private settings: SnapSettings;
	private displayOptions: IArchDisplayOptions;

	constructor(
		parent: HTMLElement,
		private readonly storageService: IStorageService,
		private readonly callbacks: IArchCadBarCallbacks,
	) {
		super();
		void loadBimKernelModule();
		this.settings = this.loadSettings();
		this.displayOptions = this.loadDisplayOptions();

		this.element = append(parent, $('.floor-plan-status-bar.arch-cad-bar'));

		// Left: coordinates + snap badge
		const left = append(this.element, $('.cad-bar-left.arch-cad-coords'));
		this.coordsEl = append(left, $('span.arch-coords-text'));
		this.coordsEl.textContent = 'X: —, Y: —';
		this.snapBadgeEl = append(left, $('span.arch-snap-badge'));

		// Center: live CAD command / coordinate input
		const cmdWrap = append(this.element, $('.arch-cad-cmd-wrap'));
		const prompt = append(cmdWrap, $('span.arch-cad-prompt'));
		prompt.textContent = 'CMD>';
		this.cmdInput = append(cmdWrap, $('input.arch-cad-input')) as HTMLInputElement;
		this.cmdInput.type = 'text';
		this.cmdInput.spellcheck = false;
		this.cmdInput.autocomplete = 'off';
		this.cmdInput.placeholder = localize('archCad.cmdPlaceholder', "W, DR, WN, 3D, EL, @4000,0, @3m<45, 3500...");
		this.cmdInput.title = localize('archCad.cmdTooltip', "Type a tool alias (W, DR, WN, RM, 3D, EL, ZE), absolute (4000,3000), relative (@4000,0), polar (@4000<45), or distance (3.5m)");

		this._register(addDisposableListener(this.cmdInput, EventType.KEY_DOWN, e => {
			if (e.key === 'Enter') {
				e.preventDefault();
				e.stopPropagation();
				const raw = this.cmdInput.value.trim();
				this.cmdInput.value = '';
				if (raw) {
					const kernel = getLoadedBimKernelModule();
					if (kernel) {
						this.callbacks.onCommand(kernel.parseCadCommand(raw));
					} else {
						void loadBimKernelModule().then(k => this.callbacks.onCommand(k.parseCadCommand(raw)));
					}
				}
			} else if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				this.cmdInput.value = '';
				this.cmdInput.blur();
				this.callbacks.onFocusCanvas();
			}
		}));

		// Right: interactive drafting toggles
		const toggles = append(this.element, $('.cad-bar-drafting'));
		const makeToggle = (label: string, tooltip: string, onClick: () => void): HTMLButtonElement => {
			const btn = append(toggles, $('button.cad-bar-btn')) as HTMLButtonElement;
			btn.type = 'button';
			btn.textContent = label;
			btn.title = tooltip;
			this._register(addDisposableListener(btn, EventType.CLICK, onClick));
			return btn;
		};

		this.osnapBtn = makeToggle('OSNAP', localize('archCad.osnap', "Object Snap (F3)"), () => this.toggle('enabled'));
		this.gridBtn = makeToggle('GRID', localize('archCad.grid', "Snap to Structural Grid (F7)"), () => this.toggle('grid'));
		this.orthoBtn = makeToggle('ORTHO', localize('archCad.ortho', "Orthogonal Mode — 90° lock (F8)"), () => this.toggle('ortho'));

		const polarGroup = append(toggles, $('.cad-bar-group'));
		this.polarBtn = append(polarGroup, $('button.cad-bar-btn.grouped-left')) as HTMLButtonElement;
		this.polarBtn.type = 'button';
		this.polarBtn.textContent = 'POLAR';
		this.polarBtn.title = localize('archCad.polar', "Polar Tracking (F10)");
		this._register(addDisposableListener(this.polarBtn, EventType.CLICK, () => this.toggle('polar')));

		this.polarAngleBtn = append(polarGroup, $('button.cad-bar-btn.grouped-right')) as HTMLButtonElement;
		this.polarAngleBtn.type = 'button';
		this.polarAngleBtn.title = localize('archCad.polarStep', "Cycle Polar increment angle (90°, 45°, 30°, 15°)");
		this._register(addDisposableListener(this.polarAngleBtn, EventType.CLICK, () => this.cyclePolarStep()));

		this.otrackBtn = makeToggle('OTRACK', localize('archCad.otrack', "Object Snap Tracking guides (F11)"), () => this.toggle('otrack'));
		this.hatchBtn = makeToggle('HATCH', localize('archCad.hatch', "Toggle architectural wall material hatches (brick, concrete, insulation)"), () => this.toggleDisplay('showHatch'));
		this.dimsBtn = makeToggle('DIMS', localize('archCad.dims', "Toggle automatic exterior dimension chains"), () => this.toggleDisplay('showAutoDims'));
		this.roomsBtn = makeToggle('ROOMS', localize('archCad.rooms', "Toggle automatic room area tags (m² / ft²) and interior clear dimensions"), () => this.toggleDisplay('showRooms'));
		this.annoBtn = makeToggle('ANNO', localize('archCad.anno', "Toggle structural grid bubbles (A, B, C / 1, 2, 3) and section/elevation callout markers"), () => this.toggleDisplay('showAnnotations'));

		this.syncButtons();
	}

	getSettings(): SnapSettings {
		return this.settings;
	}

	getDisplayOptions(): IArchDisplayOptions {
		return this.displayOptions;
	}

	toggleDisplayOption(key: keyof IArchDisplayOptions): void {
		this.toggleDisplay(key);
	}

	focusCommand(initialChar?: string): void {
		this.cmdInput.focus();
		if (initialChar) {
			this.cmdInput.value = initialChar;
		}
	}

	isCommandFocused(): boolean {
		return this.element.ownerDocument.activeElement === this.cmdInput;
	}

	setCursor(point: Point2D | undefined, snap?: SnapResult): void {
		if (!point) {
			this.coordsEl.textContent = 'X: —, Y: —';
			this.snapBadgeEl.textContent = '';
			this.snapBadgeEl.classList.remove('visible');
			return;
		}
		this.coordsEl.textContent = `X: ${Math.round(point[0])}, Y: ${Math.round(point[1])} mm`;
		if (snap && snap.kind !== 'free') {
			this.snapBadgeEl.textContent = snap.label || snap.kind.toUpperCase();
			this.snapBadgeEl.classList.add('visible');
		} else {
			this.snapBadgeEl.textContent = '';
			this.snapBadgeEl.classList.remove('visible');
		}
	}

	/** Handles AutoCAD F-key drafting shortcuts (`F3`, `F7`, `F8`, `F10`, `F11`). Returns true if handled. */
	handleFunctionKey(key: string): boolean {
		switch (key) {
			case 'F3': this.toggle('enabled'); return true;
			case 'F7': this.toggle('grid'); return true;
			case 'F8': this.toggle('ortho'); return true;
			case 'F10': this.toggle('polar'); return true;
			case 'F11': this.toggle('otrack'); return true;
			default: return false;
		}
	}

	private toggle(key: 'enabled' | 'grid' | 'ortho' | 'polar' | 'otrack'): void {
		const nextValue = !this.settings[key];
		let next: SnapSettings = { ...this.settings, [key]: nextValue };
		// AutoCAD convention: Ortho and Polar are mutually exclusive when turning one on
		if (key === 'ortho' && nextValue) {
			next = { ...next, polar: false };
		} else if (key === 'polar' && nextValue) {
			next = { ...next, ortho: false };
		}
		this.updateSettings(next);
	}

	private cyclePolarStep(): void {
		const idx = POLAR_STEPS.indexOf(this.settings.polarStepDeg as typeof POLAR_STEPS[number]);
		const nextStep = POLAR_STEPS[(idx + 1) % POLAR_STEPS.length];
		this.updateSettings({ ...this.settings, polar: true, ortho: false, polarStepDeg: nextStep });
	}

	private updateSettings(next: SnapSettings): void {
		this.settings = next;
		this.saveSettings(next);
		this.syncButtons();
		this.callbacks.onSnapSettingsChanged(next);
	}

	private toggleDisplay(key: keyof IArchDisplayOptions): void {
		this.displayOptions = { ...this.displayOptions, [key]: !this.displayOptions[key] };
		this.saveDisplayOptions(this.displayOptions);
		this.syncButtons();
		this.callbacks.onDisplayOptionsChanged?.(this.displayOptions);
	}

	private syncButtons(): void {
		this.osnapBtn.classList.toggle('active', this.settings.enabled);
		this.gridBtn.classList.toggle('active', this.settings.enabled && this.settings.grid);
		this.orthoBtn.classList.toggle('active', this.settings.enabled && this.settings.ortho);
		this.polarBtn.classList.toggle('active', this.settings.enabled && this.settings.polar);
		this.polarAngleBtn.textContent = `${this.settings.polarStepDeg}°`;
		this.polarAngleBtn.classList.toggle('active', this.settings.enabled && this.settings.polar);
		this.otrackBtn.classList.toggle('active', this.settings.enabled && this.settings.otrack);
		this.hatchBtn.classList.toggle('active', this.displayOptions.showHatch);
		this.dimsBtn.classList.toggle('active', this.displayOptions.showAutoDims);
		this.roomsBtn.classList.toggle('active', this.displayOptions.showRooms);
		this.annoBtn.classList.toggle('active', this.displayOptions.showAnnotations);
	}

	private loadSettings(): SnapSettings {
		try {
			const raw = this.storageService.get(ARCH_SNAP_STORAGE_KEY, StorageScope.PROFILE);
			if (raw) {
				const parsed = JSON.parse(raw) as Partial<SnapSettings>;
				return { ...DEFAULT_SNAP_SETTINGS, ...parsed };
			}
		} catch {
			// Ignore malformed storage
		}
		return { ...DEFAULT_SNAP_SETTINGS };
	}

	private saveSettings(settings: SnapSettings): void {
		try {
			this.storageService.store(ARCH_SNAP_STORAGE_KEY, JSON.stringify(settings), StorageScope.PROFILE, StorageTarget.USER);
		} catch {
			// Ignore storage errors
		}
	}

	private loadDisplayOptions(): IArchDisplayOptions {
		try {
			const raw = this.storageService.get(ARCH_DISPLAY_STORAGE_KEY, StorageScope.PROFILE);
			if (raw) {
				const parsed = JSON.parse(raw) as Partial<IArchDisplayOptions>;
				return {
					showHatch: parsed.showHatch ?? true,
					showAutoDims: parsed.showAutoDims ?? true,
					showRooms: parsed.showRooms ?? true,
					showAnnotations: parsed.showAnnotations ?? true,
				};
			}
		} catch {
			// Ignore malformed storage
		}
		return { showHatch: true, showAutoDims: true, showRooms: true, showAnnotations: true };
	}

	private saveDisplayOptions(options: IArchDisplayOptions): void {
		try {
			this.storageService.store(ARCH_DISPLAY_STORAGE_KEY, JSON.stringify(options), StorageScope.PROFILE, StorageTarget.USER);
		} catch {
			// Ignore storage errors
		}
	}
}
