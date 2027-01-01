# SAEngine 2D Draft CAD & Architecture — Master Implementation Plan

**Branch:** `side/new-cad-bim`  
**Scope Correction:** Explicitly scoped as **2D Draft CAD** (`Plan`) + **AEC Authoring** (`Architecture / Base`) + **Building Datum Editor** (`Grids & Stories`) until a dedicated 3D CAD solid/surface kernel is integrated.  
**Priority Order:** Properties Palette → Grips → Selection System → Style Managers → Precision Settings → Drawing Recovery → AEC Object Completeness → Paper Space & Interop → Backlog.  
**Status Taxonomy (enforced on every feature):**
- `Complete` — Full intended behavior, tested (engine + UI), and DXF/JSON persisted.
- `Functional` — Works for supported geometry with documented limitations.
- `Partial` — Subset of operations or entity types supported.
- `UI only` — Control exists in ribbon/palette; underlying operation incomplete.
- `Deferred` — Explicitly out of scope for current phase.

---

## Phase 0 · Architecture & Contract Revisions (Docs + Schemas)

1. **Rename Scope to `2D Draft CAD`**
   - Update `docs/bim-feature-transfer-and-ui-architecture.md` and UI copy to describe `Plan` as **2D Draft CAD** (removing "2D/3D AutoCAD-style Drafting" claims until a genuine 3D CAD engine exists).
2. **Decouple Project Site & Georeferencing from `soil.json`**
   - Introduce project-level `site.json` (`saengine.site/1`): WGS84 origin, CRS/EPSG, True North, Project North offset, site boundary polygon, elevation datum.
   - Soil Report (`01 Soil Report/soil.json`), Floor Plan (`C-SITE` reference), and BIM all consume `site.json` (with automatic read fallback to `soil.json` for legacy projects).
3. **Enforce Raster → BIM Conversion Boundary**
   - Keep `Raster` ribbon strictly for image/PDF underlay workflows (Attach, Calibrate, Align, Clip, Adjust, Trace).
   - Route `convertDrafting('beam' | 'wall' | 'slab')` through a BIM Conversion handoff service (optional shortcut in Raster, semantic object ownership in BIM).
4. **Codify `Architecture / Base` vs. Dedicated `BIM` Boundary**
   - `Architecture / Base`: AEC CAD objects, architectural styles, display configurations, basic property sets, local door/window/room schedules, renovation phases.
   - `Dedicated BIM`: Authoritative shared semantic building model (`saengine.bim/1`), cross-discipline object graph, centralized structural/architectural/MEP schedules, IFC4 export.

---

## Phase 1 · P0: Properties Palette, Grips, Selection System & Core Drafting Reliability

### 1.1 Dedicated Properties Palette & Quick Properties (Priority #1)
- [ ] **Full Properties Palette** (new `Properties` tab in right-hand dockable drawer alongside `Layers | Tools | Xrefs`, plus `Ctrl+1` / `PROPERTIES` toggle):
  - General: Layer, Color (`ByLayer`, `ByBlock`, explicit ACI/RGB), Linetype, Linetype Scale, Lineweight, Transparency, Plot Style.
  - Geometry & Position: Entity-specific editable fields (Line start/end/length/angle; Circle center/radius/diameter/area; Polyline vertices/closed/area/length; Arc center/radius/angles; Text/MText content/height/rotation/justification; Block name/scale/rotation/attributes; Dimension override/style; Hatch pattern/scale/angle).
  - Multi-Selection: Common property aggregation (`*VARIES*` when mixed) and bulk editing inside a single undoable transaction via `editor.properties.get()` / `editor.properties.set()`.
- [ ] **Quick Properties Popover**: Compact floating card shown on object selection/hover (toggleable `QP` button in status bar) with top editable fields per entity type.

### 1.2 Multifunctional Object Grips (Priority #2)
*Backing engine already exists in `packages/cad-editor/src/gripEdit.ts`, `gripGeometry.ts`, and `editor.grips`.*
- [ ] **Wire & Verify Interactive Grips** in `floorPlanEditor.ts`:
  - Render endpoint/midpoint/center/quadrant/vertex handles on selected entities (`GRIPS`, `GRIPSIZE`, `GRIPOBJLIMIT`).
  - Direct drag for **Grip STRETCH** without launching a command.
  - Spacebar cycling across **STRETCH / MOVE / ROTATE / SCALE / MIRROR** grip modes.
  - Polyline hover menu: Add Vertex, Remove Vertex, Convert Segment to Arc.
  - Base point (`B`) and Copy (`C`) modifiers during grip edit, with full undo/redo.

### 1.3 Complete Selection System (Priority #3)
*Backing engine exists in `selectionModes.ts`, `selectionGeometry.ts`, and `floorPlanSelectionCycle.ts`.*
- [ ] **Window Selection** (left-to-right blue box — completely inside).
- [ ] **Crossing Selection** (right-to-left green dashed box — intersecting).
- [ ] **Fence Selection (`F`)** — path intersection selection.
- [ ] **Window Polygon (`WP`) & Crossing Polygon (`CP`)** + **Lasso (`LASSO`)**.
- [ ] **Selection Cycling (`SELECTIONCYCLING`)** — clickable overlap chooser popover (`floorPlanSelectionCycle.ts`).
- [ ] **Selection Filters (`QSELECT` / `FILTER`)** — modal dialog backed by `filterSelection()` (entity type, layer, color, linetype, lineweight).
- [ ] **Previous Selection (`P`)** — restore last selection set via `editor.selection.previous()`.
- [ ] **Select Similar (`SELECTSIMILAR`)** — select entities matching type + layer/style of current selection.
- [ ] **Implied (Noun-Verb) Selection** — verify pre-selection works consistently across all Modify commands.
- [ ] **Group Selection Modes (`PICKSTYLE`)** — toggle selecting whole group vs. individual members.
- [ ] **Isolate / Hide / Unisolate Objects (`ISOLATEOBJECTS`, `HIDEOBJECTS`, `UNISOLATEOBJECTS`)**.

### 1.4 Core Drafting & Editing Completeness
*Audit, surface on ribbon/CLI, and add integration tests for every command:*
- [ ] `ERASE` (`E` / `Delete`) — explicit ribbon button, CLI, and noun-verb support *(Critical)*.
- [ ] `PEDIT` — join, close/open, edit vertex, width, fit/spline, decurve *(Critical)*.
- [ ] `BREAK` (between two points) & `BREAKATPOINT` *(High)*.
- [ ] `DIVIDE` & `MEASURE` along curves/polylines *(High — wire existing `inquiryCommands.ts`)*.
- [ ] `BOUNDARY` (`BO`) — enclosed loop boundary detection *(High — wire existing `hatchCommands.ts`)*.
- [ ] `HATCHEDIT` — edit existing hatch pattern, scale, angle, origin, boundary *(High — wire existing `hatchCommands.ts`)*.
- [ ] `CENTERLINE` & `CENTERMARK` — associative centerlines and center marks *(High — wire existing `annotateGapsCommands.ts` + add `CENTERMARK`)*.
- [ ] `SPLINEDIT` — fit point/CV edit, refine, convert to polyline *(Medium)*.
- [ ] `MLEDIT` — multiline tee/cross/corner/cut editing *(Medium)*.
- [ ] `REVERSE` — reverse polyline/line/spline vertex order *(Medium)*.
- [ ] `REGION` / `UNION` / `SUBTRACT` / `INTERSECT` / `MASSPROP` *(Medium — wire existing `annotateGapsCommands.ts`)*.

### 1.5 Entity Model & DXF Round-Trip Reliability
- [ ] Verify all 12 entity types (`Line`, `LWPolyline`, `Arc`, `Circle`, `Ellipse`, `Spline`, `Text/MText`, `Dimension`, `Leader`, `Hatch`, `Block/Attribute`, `Xref`) against the 8-point contract (stable handle, geometry, layer, properties/styles, transforms, selection/edit, DXF serialization, undo/redo).
- [ ] Build automated DXF round-trip test suite (`packages/cad-editor/test/dxf-roundtrip-suite.test.mjs`) testing `openDxf → edit → toDxf → openDxf` across block attributes, dynamic blocks, text/dim styles, hatches, linetypes, Xrefs, layouts, proxy entities, and custom/XDATA properties.
- [ ] Publish verified 3-tier **DWG Interoperability Matrix** (**DWG Import** vs. **DWG Export** vs. **DWG Round-Trip**).

---

## Phase 2 · P1: Style Managers, Precision Settings & Drawing Lifecycle

### 2.1 Style & Standards Managers (Priority #4)
Build clean Trusted-Types-safe modal/dockable managers over existing engine APIs (and add missing persistence):
- [ ] **Linetype Manager** (`LINETYPE` — `ACADISO_LINETYPES`, load/delete/current, `LTSCALE`, `CELTSCALE`) *(Critical)*.
- [ ] **Text Style Manager** (`STYLE` — font, height, width factor, oblique angle, annotative flag) *(Critical)*.
- [ ] **Dimension Style Manager** (`DIMSTYLE` — units, precision, arrows, text, fit, primary/alternate units, tolerances) *(Critical)*.
- [ ] **Units & Precision Manager** (`UNITS` — length/angle format, precision, insertion scale `INSUNITS`) *(Critical)*.
- [ ] **Multileader Style Manager** (`MLEADERSTYLE`) *(High — wire `stylesAuditCommands.ts`)*.
- [ ] **Table Style Manager** (`TABLESTYLE`) *(High — wire `stylesAuditCommands.ts`)*.
- [ ] **Hatch Pattern Manager** (`HATCH` pattern library, preview swatches, scale, angle, origin) *(High)*.
- [ ] **Layer States Manager** (`LAYERSTATE` — save, restore, delete, export/import layer visibility/freeze/lock/color snapshots) *(High)*.
- [ ] **Layer Filters Manager** (property filters & group filters inside Layer Manager palette for large drawings) *(High)*.
- [ ] **Block Attribute Manager** (`BATTMAN` — reorder, edit tags/prompts/defaults, `ATTSYNC`) *(High)*.
- [ ] **Visual Style Manager** (custom background, monochrome/contrast/wireframe presets) *(Medium)*.

### 2.2 Precision & Drafting Settings (Priority #5)
- [ ] **OSNAP Settings Manager Dialog (`OSNAP` / `DSETTINGS`)**: Individual checkboxes + Select All/Clear All for all 14 modes: Endpoint, Midpoint, Center, Geometric Center, Node, Quadrant, Intersection, Extension, Insertion, Perpendicular, Tangent, Nearest, Apparent Intersection, Parallel.
- [ ] **Object Snap Overrides**: Shift+Right-Click menu & CLI one-shot overrides (`END`, `MID`, `CEN`, `INT`, `PER`, `TAN`, `NEA`, `M2P`, `FROM`).
- [ ] **Snap & Grid Spacing Config**: X/Y snap spacing, X/Y grid spacing, major line frequency, adaptive grid, isometric snap.
- [ ] **Polar Tracking Config**: Increment angles (`90°/45°/30°/22.5°/15°/10°/5°`), custom additional angles, relative-to-last-segment toggle.
- [ ] **Dynamic Input (`DYN`) & Coordinate Entry Config**: Pointer input (Cartesian/Polar, Relative/Absolute `@dx,dy`, `#x,y`, `@dist<angle`), dimension input, dynamic prompts.
- [ ] **UCS Manager (`UCS` / `UCSMAN`)**: Define 2D UCS by Origin, 3-Point, Object, or Z-Rotation; save named UCS; one-click **UCS Previous / World (`WCS`)** wired to `WCS ⌄` pill below ViewCube; **Dynamic UCS (`DUCS`)** toggle.
- [ ] **Elevation (`ELEV`) & Thickness (`THICKNESS`)** sysvars + **Drawing Limits (`LIMITS`)** & scale settings.

### 2.3 Drawing Lifecycle, Templates & Recovery (Priority #6)
- [ ] **File Operations**: New Drawing, Open Drawing, Save / Save As, Recent Documents list, Drawing Properties / Metadata (`DWGPROPS`), External Dependencies viewer, Drawing Version Compatibility selector (DXF R2000–R2018).
- [ ] **Drawing Template Manager (`.dwt` / `.sa-template.json`)**: Save-as-template & New-from-template bundling units, drafting settings, layers, linetypes, text/dim/table/mleader styles, layouts, and title blocks.
- [ ] **Automatic Save & Backup Files**: Configurable autosave interval (`.saengine-autosave/`), `.bak` creation on save.
- [ ] **Drawing Recovery Manager**: Auto-opens after crash/dirty exit, runs `auditDrawing(db, true)` / `RECOVER` + `PURGE`, shows recoverable snapshots with timestamps.
- [ ] **Clipboard Interoperability**: `COPYCLIP`, `COPYBASE`, `PASTECLIP` via DXF fragment serialization.

---

## Phase 3 · P1: Documentation, Inquiry, Blocks & Xrefs

### 3.1 Documentation & Annotation Enhancements
- [ ] Single-line text (`TEXT`), inline editing (`TEXTEDIT`/`DDEDIT`), `TEXTALIGN`, justification controls, `TEXTMASK` background mask, `SPELL` check, `FIND` & Replace.
- [ ] Revision clouds (`REVCLOUD`) with revision table/metadata tracking.
- [ ] Dimension suite completeness: Ordinate (`DIMORDINATE`), Arc-Length (`DIMARC`), Jogged (`DIMJOGGED`), Baseline (`DIMBASELINE`), Continue (`DIMCONTINUE`), Dimension Break (`DIMBREAK`), Inspection (`DIMINSPECT`), Reassociation (`DIMREASSOCIATE`), Dimension Overrides (`DIMOVERRIDE`), GD&T Feature Control Frames (`TOLERANCE`).
- [ ] **Annotative Objects & Scales (`CANNOSCALE`)**: Annotative flag on text/dims/leaders/hatches/blocks with automatic scale-list updates.
- [ ] Keynotes & reference notes linked to project keynote table.
- [ ] Auto-numbering / renumbering utility (`TCOUNT` / sequential tag increment).

### 3.2 Dedicated Inquiry & Engineering Measurement Panel
Replace minimal Utilities dropdown with a full **Inquiry** panel:
- [ ] Standard CAD Inquiry: `DIST`, `AREA`, `LIST`, `ID`, `MASSPROP`, `MEASUREGEOM`, `QUICKCALC` (dockable engineering calculator), `STATUS`, Entity Count by type, Layer Statistics.
- [ ] Engineering-Specific Measurements (BOQ/BIM-ready): Cumulative polyline length, centerline length, enclosed room area & perimeter, polygon centroid, coordinate table extraction, elevation interrogation.

### 3.3 Dynamic Blocks & Block Editor
*Build on existing `blockEditor.ts` and `dynamicBlocks.ts` (`BPARAMETER`, `-DYNPROP`):*
- [ ] **Block Editor Palette**: Parameters (Linear, Polar, Rotation, Alignment, Flip, Visibility, Lookup) + Actions (Stretch, Move, Rotate, Scale, Array) + Parameter Sets.
- [ ] **Visibility States** & **Lookup Tables** (e.g., single parametric door block with width/swing variants).
- [ ] **Test Block Environment (`BTESTBLOCK`)**, Block Replacement (`BLOCKREPLACE`), Block Redefinition, Nested Block Inspector, Attribute Extraction & Sync (`BATTMAN` / `ATTSYNC`).

### 3.4 External References (Xref) & Underlay Management
*Wire `CadEditorOptions.readFile` in `floorPlanEditor.ts` to existing `xrefCommands.ts`:*
- [ ] Full **Xref Manager** in `Xrefs` palette tab: Attach, Reload, Reload All, Unload, Detach, Bind / Insert.
- [ ] Reference Status badges (`Resolved`, `Missing`, `Unloaded`, `Modified`), Path Editor (Relative / Absolute / Relocate).
- [ ] Xref Layer Overrides (fade, color/linetype override per Xref) & Xref Compare.
- [ ] **PDF Underlay Controls**: PDF layer visibility toggle, Fade/Contrast/Monochrome sliders, Underlay Snap (`PDFOSNAP`) to vector PDF geometry.

---

## Phase 4 · P1–P2: Paper Space, Plot Styles & AEC (`Architecture / Base`) Completeness

### 4.1 Paper Space & Multi-Sheet Publishing
- [ ] **Multi-Viewport Layout Model** (`layouts[]` → `viewports[]` with independent bounds, center, scale, lock, clip polygon, and per-viewport frozen layers). Active viewport runs live on `mlightcad`; inactive viewports render via cached high-DPI snapshots refreshed on model edit.
- [ ] **Plot Style Manager (CTB/STB)**: `monochrome.ctb`, `grayscale.ctb`, `acad.ctb`, custom ACI → plot color + lineweight table applied to Paper Space preview & PDF export.
- [ ] **Multi-Sheet Batch Publisher (`PUBLISH`)**: Export selected layouts to a single multi-page PDF with consistent page sizes and title block fields.

### 4.2 AutoCAD Architecture (`Architecture / Base`) Completeness (Priority #7)
Audit and verify every AEC authoring category in `architectureEditor.ts` & `architectureModel.ts`:
- [ ] **AEC Building Objects**: Wall tools & multi-layer wall styles; Doors & Windows (auto-cutting); Door/Window Assemblies; Curtain Walls; Roofs & Roof Slabs; Stairs & Railings; Spaces & Room Objects; Mass Elements.
- [ ] **Architectural Documentation**: Automatic Sections & Elevations from plan model; Section/Elevation Callouts; Room, Door, and Window Tags; Wall & Component Details; Detail Component Manager; Automatic Door/Window/Room Schedules.
- [ ] **Architectural Analysis**: Space boundary generation, Room area & volume calculations, Space categorization, Room adjacency/relationships, Area reports, Object interference checking.

---

## Phase 5 · P2–P3: Backlog & Ecosystem Roadmap
*Tracked explicitly so earlier phases leave clean extension points without architectural dead ends:*
- [x] **Drawing Compare (`DWGCOMPARE`)** & Markdown diff report (entity added/removed/modified + layer diff against reference DXF).
- [x] **CAD Standards Checker (`CHECKSTANDARDS`)** (validate layers, `INSUNITS`, and `LTSCALE` against built-in ISO/AIA or `.sa-template.json` standard with Auto-Fix).
- [x] **Layer Translator (`LAYTRANS`)** (auto-map common layer names or map individual layers to office standards and rewrite entity layer assignments).
- [x] **Geographic Coordinate System Manager** (`site.json` `saengine.site/1` WGS84 origin, CRS/EPSG, True/Project North, datum elevation, with `01 Soil Report/soil.json` fallback).
- [x] **Solo Build Hygiene**: Strip uncompiled unused VS Code extensions (`configuration-editing`, `emmet`, `github-authentication`, etc.) from `builds\saengine-floorplan\workbench\extensions` to eliminate startup toasts.
- [ ] **Sheet Set Manager** & **Data Extraction Templates (`.dxe`)**.
- [ ] **Authoritative BIM Object Bridge** (shared object IDs across `Plan`, `Architecture / Base`, and `BIM`, plus IFC4 import/export).
- [ ] **Point Cloud Registration**, **PDF Vectorization**, **Custom Command API** (JS/Python), **DGN/DWF Underlays**.
- [ ] **Future 3D CAD Kernel**: 3D Navigation/UCS, Native 3D Solid Editing, Materials & Rendering.

---

## Consolidated 46-Item Gap Checklist Cross-Reference

| Category | Count | Mapped Phase |
| :--- | :---: | :--- |
| **Core CAD** (Erase, PEDIT, Grips, Selection, Quick Props, HATCHEDIT, SPLINEDIT, BOUNDARY, CENTERLINE/MARK) | 8 | Phase 1 (P0) |
| **Precision** (OSNAP config/overrides, DYN/coord entry, UCS Manager/DUCS, Grid/Snap spacing, Elev/Thickness) | 5 | Phase 2.2 (P1) |
| **Properties & Styles** (Full Properties Palette, Linetype/Text/Dim/MLeader/Table/Hatch/Layer States & Filters/Template Managers) | 9 | Phase 1.1 (P0) & Phase 2.1 (P1) |
| **Blocks & References** (Dynamic Block visibility/actions/parameters/lookup/test, Xref reload/bind/path/compare/overrides, PDF layers/snap) | 6 | Phase 3.3–3.4 (P1) |
| **Documentation & Inquiry** (Text edit/align/mask/spell, Advanced dims & reassociation, Annotative, GD&T, DIST/AREA/LIST/ID/MASSPROP/QUICKCALC, Engineering measurements) | 6 | Phase 3.1–3.2 (P1) |
| **Architecture / Base** (Walls/doors/windows/assemblies, Curtain walls/roofs/stairs/railings, Spaces/rooms, Auto sections/elevations, Callouts/details, Tags/schedules) | 6 | Phase 4.2 (P1–P2) |
| **Drawing Lifecycle** (DWT templates, Autosave/backups/recovery, Drawing compare/repair, Standards Checker, Layer Translator, Metadata/dependencies) | 6 | Phase 2.3 (P1) & Phase 5 (P2) |
| **Total** | **46** | **All 46 tracked** |
