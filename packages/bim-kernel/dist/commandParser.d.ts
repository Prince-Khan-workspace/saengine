export type ArchToolName = 'select' | 'wall' | 'door' | 'window' | 'room' | 'separator' | 'curtainWall' | 'ceiling' | 'roof' | 'ramp' | 'railing' | 'component' | 'mass' | 'delete';
export type ArchBarAction = 'zoomExtents' | 'toggleElevation' | 'toggleSection' | 'toggleSectionB' | 'elevN' | 'elevS' | 'elevE' | 'elevW' | 'toggle3d' | 'undo' | 'redo' | 'closeChain' | 'finishChain';
export type ParsedCadCommand = {
    readonly kind: 'tool';
    readonly tool: ArchToolName;
} | {
    readonly kind: 'action';
    readonly action: ArchBarAction;
} | {
    readonly kind: 'point';
    readonly mode: 'absolute' | 'relative';
    readonly xMm: number;
    readonly yMm: number;
} | {
    readonly kind: 'polar';
    readonly distanceMm: number;
    readonly angleDeg: number;
} | {
    readonly kind: 'distance';
    readonly distanceMm: number;
} | {
    readonly kind: 'unknown';
    readonly raw: string;
};
/**
 * Parses AutoCAD-style architectural command bar input:
 * - Tool & action aliases (`W`, `DR`, `WN`, `RM`, `3D`, `EL`, `ZE`, `U`, `C`)
 * - Absolute coordinates (`4000,3000`, `4m, 3m`)
 * - Relative Cartesian coordinates (`@4000,0`, `@-2.5m, 1.5m`)
 * - Relative Polar coordinates (`@4000<45`, `@12'<90`)
 * - Direct distance along current cursor angle (`3500`, `3.5m`, `12'6"`)
 */
export declare function parseCadCommand(raw: string): ParsedCadCommand;
