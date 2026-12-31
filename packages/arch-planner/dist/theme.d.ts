export interface ArchPlannerTheme {
    readonly background: string;
    readonly gridMinor: string;
    readonly gridMajor: string;
    readonly axisX: string;
    readonly axisY: string;
    readonly wallCoreFill: string;
    readonly wallFinishFill: string;
    readonly wallInsulationFill: string;
    readonly wallStroke: string;
    readonly wallSelectedStroke: string;
    readonly wallSelectedFill: string;
    readonly doorStroke: string;
    readonly doorSwing: string;
    readonly windowStroke: string;
    readonly windowGlass: string;
    readonly roomText: string;
    readonly roomSubtext: string;
    readonly gripFill: string;
    readonly gripStroke: string;
    readonly gripHoverFill: string;
    readonly dimLine: string;
    readonly dimPillBg: string;
    readonly dimPillBorder: string;
    readonly dimPillText: string;
    readonly snapMarker: string;
    readonly snapGuide: string;
    readonly previewStroke: string;
    readonly elevationBg: string;
    readonly elevationDatum: string;
}
export declare const DARK_THEME: ArchPlannerTheme;
export declare const LIGHT_THEME: ArchPlannerTheme;
/** Maps AutoCAD Color Index (ACI) to a readable CSS color on dark or light canvases. */
export declare function aciToCss(aci: number, light: boolean): string;
