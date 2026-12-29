# SPDX-License-Identifier: AGPL-3.0-only
"""Draws the icons of a program that is built on its own, in the suite's brand.

    python scripts/split/program_icons.py soil            # write programs/soil/icons
    python scripts/split/program_icons.py soil --preview sheet.png

The colours, the wordmark and the small rasteriser are those of scripts/brand/build_brand.py. Below
programs/<id>/icons the files lie as they do in workbench/, and assemble.py puts them over the
single app's. SAEngine's tile is white; a program's tile is filled, so that the two are told apart
on the taskbar.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "brand"))

import build_brand as brand
from build_brand import Node

ICO_SIZES = (16, 20, 24, 32, 40, 48, 64, 96, 128, 256)
RADIUS = 112.64  # of the app icon's tile, of 512


def _layer(y: float, width: float, dip: float, swell: float) -> str:
    """The top of a layer that dips to the right, from (0, y), with one swell and one hollow."""
    middle = (width / 2, y + dip / 2)
    end = (width, y + dip)
    rise, fall = (width / 4, y + dip / 4 - swell), (width * 3 / 4, y + dip * 3 / 4 + swell)
    return f"M0,{brand.f(y)} Q{brand.pts(rise, middle)} Q{brand.pts(fall, end)}"


def soil_tile(size: int, square: bool = False) -> Node:
    """Layers of soil under the ground line with a borehole through them, as on the Hub's tile."""
    s, r = 512, 0 if square else RADIUS
    small, swell = size <= 32, 0 if size <= 20 else 30
    line = 58 if small else 34
    side = s - r  # where the rounded corners begin
    corners = f"A{r},{r} 0 0 1 {brand.f(side)},{s} H{r} A{r},{r} 0 0 1 0,{brand.f(side)}"
    bottom = "V512 H0 Z" if square else f"V{brand.f(side)} {corners} Z"
    fills = [
        (f"M0,176 H{s} V330 H0 Z", brand.FACADE_TOP_DARK),
        (f"{_layer(250, s, 44, swell)} V390 H0 Z", brand.FACADE_TOP),
        (f"{_layer(384, s, -44, -swell)} {bottom}", brand.FACADE_BOTTOM),
    ]
    head, end = 78, 440
    stroke = {"fill": "none", "stroke": brand.WHITE, "stroke-width": str(line),
              "stroke-linecap": "round"}  # fmt: skip
    return Node(
        "svg",
        {"xmlns": "http://www.w3.org/2000/svg", "viewBox": f"0 0 {s} {s}", "width": str(s),
         "height": str(s)},
        [
            Node("rect", {"x": "0", "y": "0", "width": str(s), "height": str(s), "rx": f"{r}",
                          "fill": brand.NAVY}),
            *(Node("path", {"d": d, "fill": fill}) for d, fill in fills),
            Node("path", {"d": f"M256,{head} L256,{end}", **stroke}),
            Node("path", {"d": f"M196,{head} L316,{head}", **stroke}),
        ],
    )  # fmt: skip


def marked_tile(mark: str, ground: str) -> Callable[..., Node]:
    """A tile with one white mark in strokes over a band of ``ground`` at its foot."""

    def draw(size: int, square: bool = False) -> Node:
        s, r = 512, 0 if square else RADIUS
        side = s - r  # where the rounded corners begin
        corners = f"A{r},{r} 0 0 1 {brand.f(side)},{s} H{r} A{r},{r} 0 0 1 0,{brand.f(side)}"
        bottom = f"V{s} H0 Z" if square else f"V{brand.f(side)} {corners} Z"
        return Node(
            "svg",
            {"xmlns": "http://www.w3.org/2000/svg", "viewBox": f"0 0 {s} {s}", "width": str(s),
             "height": str(s)},
            [
                Node("rect", {"x": "0", "y": "0", "width": str(s), "height": str(s),
                              "rx": f"{r}", "fill": brand.NAVY}),
                Node("path", {"d": f"M0,300 H{s} {bottom}", "fill": ground}),
                Node("path", {"d": mark, "fill": "none", "stroke": brand.WHITE,
                              "stroke-width": "50" if size <= 32 else "34",
                              "stroke-linecap": "round", "stroke-linejoin": "round"}),
            ],
        )  # fmt: skip

    return draw


#: Program -> its tile and the name under the wordmark in the setup.
PROGRAMS = {
    "soil": (soil_tile, "Soil"),
    # A page of a code with a ticked clause.
    "codes": (
        marked_tile("M112,96 L400,96 L400,416 L112,416 L112,96 M184,258 L236,310 L332,196",
                    brand.FACADE_BOTTOM),
        "Codes",
    ),
    # A rolled steel section.
    "libraries": (
        marked_tile("M120,104 L392,104 M256,104 L256,408 M120,408 L392,408", brand.FACADE_TOP),
        "Libraries",
    ),
    # Outer walls with a door opening, and a partition.
    "floorplan": (
        marked_tile("M300,408 L96,408 L96,104 L416,104 L416,408 L390,408 M96,256 L256,256 "
                    "M256,256 L256,190", brand.FACADE_TOP_DARK),
        "Floor Plan",
    ),
    # A building block in three dimensions.
    "bim": (
        marked_tile("M256,84 L408,170 L408,342 L256,428 L104,342 L104,170 L256,84 "
                    "M104,170 L256,256 L408,170 M256,256 L256,428", brand.FACADE_BOTTOM),
        "3D BIM",
    ),
    # A triangle mesh.
    "fem": (
        marked_tile("M256,100 L420,400 L92,400 L256,100 M174,250 L338,250 L256,400 L174,250",
                    brand.FACADE_TOP),
        "FEM",
    ),
    # A column on its footing.
    "substructure": (
        marked_tile("M256,90 L256,300 M112,300 L400,300 L400,404 L112,404 L112,300",
                    brand.FACADE_BOTTOM),
        "Substructure",
    ),
    # The rows of a bill, with the total at the right.
    "boq": (
        marked_tile("M104,140 L408,140 M104,256 L408,256 M264,372 L408,372", brand.FACADE_TOP_DARK),
        "BOQ",
    ),
    # A sheet with its title block.
    "drawings": (
        marked_tile("M88,120 L424,120 L424,392 L88,392 L88,120 M264,392 L264,304 L424,304",
                    brand.FACADE_BOTTOM),
        "Drawings",
    ),
    # A drop of water.
    "plumbing": (
        marked_tile("M256,84 Q400,244 400,300 A144,144 0 0 1 112,300 Q112,244 256,84 Z",
                    brand.FACADE_TOP),
        "Plumbing",
    ),
    # Two streams of air.
    "hvac": (
        marked_tile("M88,208 L312,208 Q372,208 372,148 Q372,88 312,88 Q262,88 262,132 "
                    "M88,304 L364,304 Q424,304 424,364 Q424,424 364,424 Q314,424 314,380",
                    brand.FACADE_TOP_DARK),
        "HVAC",
    ),
    # A flash.
    "electrical": (
        marked_tile("M292,84 L140,292 L248,292 L220,428 L372,220 L264,220 Z",
                    brand.FACADE_BOTTOM),
        "Electrical",
    ),
    # A sprinkler head on its pipe.
    "fire": (
        marked_tile("M112,108 L400,108 M256,108 L256,228 M176,228 L336,228 "
                    "M164,320 L120,408 M256,320 L256,408 M348,320 L392,408", brand.FACADE_TOP),
        "Fire",
    ),
    # Two models over each other.
    "coordination": (
        marked_tile("M96,200 L312,200 L312,416 L96,416 L96,200 "
                    "M200,96 L416,96 L416,312 L200,312 L200,96",
                    brand.FACADE_TOP_DARK),
        "Coordination",
    ),
}  # fmt: skip


def tile(program: str, size: int, square: bool = False) -> Image.Image:
    draw = PROGRAMS[program][0]
    return brand.rasterise(draw(size, square), size, size, ss=8 if size <= 64 else 4)


def setup_side(program: str, w: int, h: int) -> Image.Image:
    """The setup's side picture: the tile, the wordmark and the program's name, on white."""
    image = Image.new("RGB", (w, h), brand.WHITE)
    side = round(w * 0.5)
    icon = tile(program, side)
    top = round(h * 0.2)
    image.paste(icon, ((w - side) // 2, top), icon)
    x0, y0, x1, y1 = brand.WORD_BOX
    wide = w * 0.72
    scale = wide / (x1 - x0)
    word_h = round(scale * (y1 - y0))
    root = Node(
        "svg",
        {"viewBox": f"0 0 {round(wide)} {word_h}"},
        [Node("g", {"transform": f"translate({-x0 * scale:.3f} {-y0 * scale:.3f}) "
                                 f"scale({scale:.5f})"}, brand.word_nodes(brand.COLOUR))],
    )  # fmt: skip
    word = brand.rasterise(root, round(wide), word_h, ss=4)
    top += side + round(h * 0.05)
    image.paste(word, (round((w - wide) / 2), top), word)
    want = {b"Weight": 600, b"Width": 100}
    for part in range(150, 90, -5):  # smaller for a long name
        font = ImageFont.truetype(str(brand.UI_FONT), round(w * part / 1000))
        axes = [a["name"] for a in font.get_variation_axes()]
        font.set_variation_by_axes([want.get(name, 400) for name in axes])
        if font.getlength(PROGRAMS[program][1]) <= wide * 1.1:
            break
    ImageDraw.Draw(image).text(
        (w / 2, top + word_h + h * 0.02), PROGRAMS[program][1], brand.FACADE_TOP, font, anchor="ma"
    )
    return image


def write(program: str, folder: Path) -> None:
    win = folder / "resources" / "win32"
    linux = folder / "resources" / "linux"
    media = folder / "src" / "vs" / "workbench" / "browser" / "media"
    for place in (win, linux, media):
        place.mkdir(parents=True, exist_ok=True)
    images = {size: tile(program, size) for size in ICO_SIZES}
    images[256].save(
        win / "code.ico",
        sizes=[(s, s) for s in ICO_SIZES],
        append_images=[images[s] for s in ICO_SIZES[:-1]],
    )
    # Windows rounds nothing on a Start tile, so these fill the square.
    for size in (70, 150):
        tile(program, size, square=True).save(win / f"code_{size}x{size}.png")
    tile(program, 512).save(linux / "code.png")
    brand.write_svg(media / "code-icon.svg", PROGRAMS[program][0](512))
    for name in sorted((ROOT / "workbench" / "resources" / "win32").glob("inno-*.bmp")):
        w, h = Image.open(name).size
        if "big" in name.name:
            image = setup_side(program, w, h)
        else:
            image = Image.new("RGB", (w, h), brand.WHITE)
            icon = tile(program, round(min(w, h) * 0.86))
            image.paste(icon, ((w - icon.width) // 2, (h - icon.height) // 2), icon)
        image.save(win / name.name)


def preview(program: str, file: Path) -> None:
    sheet = Image.new("RGB", (900, 660), "#E8EAED")
    ImageDraw.Draw(sheet).rectangle((0, 330, 900, 660), fill="#202124")
    for top, ours in ((20, True), (350, True)):
        x = 20
        for size in (16, 24, 32, 48, 64, 128, 256):
            icon = tile(program, size) if ours else brand.icon_image(size)
            sheet.paste(icon, (x, top), icon)
            single = brand.icon_image(min(size, 48))
            sheet.paste(single, (x, top + 262), single)
            x += size + 24
    sheet.paste(setup_side(program, 164, 314), (720, 10))
    sheet.save(file)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("program", choices=sorted(PROGRAMS))
    parser.add_argument("--preview", type=Path, help="only write a picture of the icons here")
    args = parser.parse_args()
    if args.preview:
        preview(args.program, args.preview)
    else:
        write(args.program, ROOT / "programs" / args.program / "icons")


if __name__ == "__main__":
    main()
