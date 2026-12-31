# Feature Transfer to BIM & Floor Plan UI/UX Architecture Decisions

**Branch:** `side/new-cad-bim`  
**Status:** Approved — Ready for Implementation  
**Default Theme:** **Light** (AutoCAD Light mode by default, with Dark mode available via toggle)  
**Left Sidebar Labels:** `Overview` (`Site`), `Grids & Stories` (`Datums`), `Plan` (`2D CAD`), `Architecture` (`Base` — replaces `BIM` tag)  
**Scope:** Separates **SAEngine Floor Plan (2D/3D CAD & AutoCAD Architecture)**, **BIM (Revit-class Building Information Modeling)**, **Structural Analysis (ETABS/SAP2000-class FEM)**, **Soil Test / Site & Terrain**, and **Home Hub (Collaboration & Git)** so each workspace has clean domain boundaries and zero ribbon/feature overlap.

---

## 1. Three-Standard Workspace Separation

| Workspace / App | Target Standard | Primary Responsibility |
| :--- | :--- | :--- |
| **Floor Plan — `Plan` (Draft CAD)** | **AutoCAD** | Genuine general-purpose 2D/3D drafting, layers, blocks, Xrefs, parametrics, annotation, Paper Space layouts, and structural plan framing. |
| **Floor Plan — `Architecture`** | **AutoCAD Architecture (ACA)** | Architectural-only AEC objects (walls, auto-cutting doors, windows, door/window assemblies, curtain walls, roofs, roof slabs, stairs, railings, spaces, zones, ceiling grids, mass elements, sections/elevations, AEC dimensions, style/display managers, renovation mode). |
| **Dedicated BIM App (`BIM`)** | **Revit / BIM** | Building Setup datums, Members Table / Schedules, Floor Openings, Multi-story BIM coordination, Property Set schedules, and BIM-wide model management. |
| **Soil Test / Site & Terrain App** | **Site & Geodetic** | Geographic positioning (WGS84), Coordinates & CRS, True North, Terrain & Contours, Survey Points, Site Boundaries (`01 Soil Report/soil.json`), Geodetic Offset, and GIS Export. |
| **Home Hub** | **Workspace / Git** | Project collaboration, Live Share sessions, Git repository management, branch syncing, and cloud/GitHub publishing. |

---

## 2. Features Transferred to the Dedicated BIM App

The following features are explicitly moved out of the Floor Plan CAD / Site workspaces and transferred into **BIM**:

### A. From Floor Plan → `BIM` (Schedules & Data Management)
1. **Members Table**:
   - Removed from the Floor Plan left-panel tree and file tab bar.
   - Transferred to **BIM** as a dedicated schedule/data environment (`Table`, `Data Extraction`, `Data Links`, `Checks`, `Export`).
   - *Note:* General CAD `Data Extraction` (`.dxe`) and schedule table insertion into Paper Space sheets remain accessible via `Insert → Data` and `Annotate → Tables` in AutoCAD mode.

### B. From Site & Terrain / Old Grids Form → `BIM → Building Setup`
2. **Grids (Upgraded from basic X/Y form to Building Datum Editor)**:
   - Supports **Grid Types**: Linear, Skewed/Rotated Wings, Radial, Curved, and Custom grid systems.
   - **Grid Rotation**, **Grid Offset**, **Grid Extents** (overhang control), **Bubble Settings** (Start/End/Both), **Grid Visibility** by view/story, **Auto Grid Dimensions**, **Grid Groups**, **DWG/DXF Grid Import**, and **Grid Validation** (duplicate/invalid position checks).
3. **Stories & Levels**:
   - Automatic calculation of **Story Height** from adjacent elevations.
   - Designations: **Typical Floor**, **Basement**, **Roof**, and **Master Level**.
   - Top/bottom elevation tracking, **Story Visibility**, **Story Activation/Deactivation**, **Copy Story Configuration**, **Multi-Story Editing**, and **Structural + Architectural Level Association**.
   - Elevation changes trigger live warnings when connected columns/walls will be affected.
4. **Level Templates**:
   - Moved from Site/Terrain into `BIM → Building Setup` (e.g., Residential 3.2m, Commercial 4.0m, Podium + Tower).
5. **Reference Lines & Building Orientation**:
   - Geometric construction references and local building orientation relative to the site, kept strictly distinct from geographic coordinates.
6. **3-Pane Building Datum Editor UI**:
   - Left: Grid systems & stories hierarchy tree.
   - Center: Live split **Plan + Elevation** interactive datum preview.
   - Right: Live **Datum Properties** inspector syncing changes immediately to the model.

### C. From Site & Terrain / Building Setup → `BIM → Floor Modelling`
7. **Floor Openings**:
   - Shaft openings, stair openings, and slab cutouts moved out of Grids & Stories / Site & Terrain into **Floor Modelling** (`BIM → Floor Modelling` / `Plan → Structure` / `Architecture → Build`).

---

## 3. Features Kept Strictly in Soil Test / Site & Terrain

Because **Site Position** is already defined in the **Soil Test app** (`01 Soil Report/soil.json`), the following are NOT duplicated inside `Grids & Stories` or `BIM → Building Setup`:
- **Site Position** (WGS84 Lat/Long origin)
- **Coordinates & CRS** (geodetic projection & local `(0, 0)` transform metadata)
- **True North**
- **Terrain & Contours**, **Survey Points**, **Site Boundaries**, **Geodetic Offset**, **GIS Export**

Floor Plan consumes the Soil site boundary as a read-only local-coordinate reference polygon (`C-SITE` layer) with optional `SITE-LOCK` constraint.

---

## 4. Collaboration & Extensions Restructuring

1. **Remove `Collaborate` from Top Ribbon**:
   - Collaboration, sharing, and Git repository workflows belong in the **Home Hub** and a compact VS Code-style **Live Collab · Git** button in the left sidebar—not as a top-level CAD ribbon tab.
2. **Merge `Add-ins` + `Featured Apps` → Single `Add-ins` Tab**:
   - Consolidates Extensions, Featured Structural/BIM Apps, Plugin Manager, and Developer Tools (`Python API`, Script Runner) into one tab.

---

## 5. Final Approved Per-Window Ribbon Architecture

- **Ribbon Tab Layout**: All top-level ribbon tabs are **evenly spaced / justified** across the full width of the viewport (`flex: 1` per tab), with zero collapsed mystery dropdown groups.
- **Window 1 — `Plan` (Draft CAD + Structural Framing)**:
  - **10 Core Tabs**: `Home`, `Insert`, `Annotate`, `Parametric`, `View`, `Manage`, `Output`, `Raster`, `Express Tools`, `Add-ins`.
  - **Dynamic Object-Selection Contextual Tabs** (highlighted in blue when active): `Layout` (Paper Space), `Member` (Column/Beam/Wall), `Block Editor`, `Text Editor`, `Dimension`, `Hatch Editor`, `Image`.
  - **AutoCAD Interface Components**: Application Menu (`S`), QAT, InfoCenter Search, ViewCube, Navigation Bar, Model/Paper Space tabs, Floating Command Line with history & aliases, Dynamic Input (DYN) HUD, OSNAP/Polar/Scale popovers, Clean Screen (`Ctrl+0`), and dockable right palettes (`Assistant`, `Properties`, `Blocks`, `Xref`).
- **Window 2 — `Architecture` (AutoCAD Architecture / ACA Only)**:
  - **6 Dedicated Tabs**: `Home` (`Build`: Wall, Door, Window, Curtain Wall, Roof, Stair, Space, Ceiling Grid; `Section & Elevation`; `Details & Inquiry`; `Display & Renovation`), `Insert` (`Content Browser`, `Multi-View Blocks`, `IFC/LandXML`), `Annotate` (`AEC Dimension`, `Door/Window/Room Schedules`, `Keynotes`), `Render` (`Materials`, `Sun & Camera`), `Manage` (`Style Manager`, `Display Manager`, `Property Sets`, `Renovation Mode`), `Output` (`Plot Sheet Set`, `Export IFC`).
- **Window 3 — `Grids & Stories` (`BIM → Building Setup` Datum Editor)**:
  - **5 Dedicated Tabs**: `Building Setup`, `Grids`, `Stories & Levels`, `Level Templates`, `Reference Lines`.
  - 3-Pane Building Datum Editor (Hierarchy Tree · Split Plan/Elevation Preview · Datum Properties).

---

## 6. Audited Workbench Overlaps to Clean Up During Implementation

When implementing in `saengine-split` (`side/new-cad-bim`), resolve these 6 verified workbench overlaps:
1. Unify duplicate `Move`, `Rotate`, `Mirror`, `Delete/Erase`, `Select All` registrations (`saengine.floorPlan.*` vs. `saengine.cad.*`).
2. Keep structural `Shear Wall` in `Plan` and architectural cavity `Wall` (with Door/Window auto-cutting) strictly in `Architecture`.
3. Remove duplicate `Layers`, `Properties`, `Groups` mounts across `RibbonMenus.Home` and `RibbonMenus.Draft`.
4. Consolidate scattered Grid controls into `Grids & Stories` (Building Datum Editor) and `Plan → Auto Grid`.
5. Move `saengine.floorPlan.zoomExtents` out of `Plan → 3_Loads` into `View` / Navigation Bar.
6. Consolidate `Attach Underlay` and `Block / Reference` cleanly under `Insert → Reference` and the `Xref` palette.
