#!/usr/bin/env python3
"""Export both approved Jiusi logo variants to app icon formats.

Run from any directory with:
    uv run --with pillow --with cairosvg scripts/generate-brand-icons.py

The transparent SVG used in the renderer is also the desktop master.
Pass --dock-only for Dock palettes. Use --fold with the optional fold artwork.
"""

from __future__ import annotations

import argparse
from io import BytesIO
from pathlib import Path
import re
from xml.etree import ElementTree

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parents[1]
ICON_SOURCE = ROOT / "src/renderer/assets/jade-mark.svg"
FOLD_SOURCE = ROOT / "design/brand/jiusi-fold-source.svg"
MINT = "#c6f8e8"
PINE = (23, 110, 77)
APP_ICON_SIZE = 1024
MAC_ICON_SCALE = 0.94
RESAMPLE = Image.Resampling.LANCZOS


def render_svg(svg: bytes) -> Image.Image:
    import cairosvg

    png = cairosvg.svg2png(bytestring=svg, output_width=APP_ICON_SIZE * 2)
    return Image.open(BytesIO(png)).convert("RGBA")


def centered_mark(width: int) -> Image.Image:
    source = render_svg(ICON_SOURCE.read_bytes())
    height = round(source.height * width / source.width)
    mark = Image.new("RGBA", (APP_ICON_SIZE, APP_ICON_SIZE))
    mark.paste(source.resize((width, height), RESAMPLE),
               ((APP_ICON_SIZE - width) // 2, (APP_ICON_SIZE - height) // 2))
    return mark


def app_tile(tint: str = MINT) -> Image.Image:
    # Keep the two ribbons in brand colors; only the backing responds to accents.
    mask = Image.new("L", (2048, 2048))
    ImageDraw.Draw(mask).rounded_rectangle((100, 100, 1947, 1947), radius=428, fill=255)
    glow = Image.radial_gradient("L").resize((1024, 1024), Image.Resampling.BICUBIC)
    tile = ImageOps.colorize(glow, "white", tint)
    tile.putalpha(mask.resize(tile.size, RESAMPLE))
    tile.alpha_composite(centered_mark(772))
    return tile


def inset_mac_icon(icon: Image.Image) -> Image.Image:
    """Match the visible Dock size of neighboring macOS app icons."""
    scaled_size = round(APP_ICON_SIZE * MAC_ICON_SCALE)
    inset = (APP_ICON_SIZE - scaled_size) // 2
    canvas = Image.new("RGBA", (APP_ICON_SIZE, APP_ICON_SIZE), (0, 0, 0, 0))
    canvas.paste(icon.resize((scaled_size, scaled_size), RESAMPLE), (inset, inset))
    return canvas


def save_png(image: Image.Image, relative_path: str, size: int) -> None:
    destination = ROOT / relative_path
    destination.parent.mkdir(parents=True, exist_ok=True)
    image.resize((size, size), RESAMPLE).save(destination, format="PNG", optimize=True)


def find_font(bold: bool) -> str:
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/Library/Fonts/Arial Bold.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/Library/Fonts/Arial.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for candidate in candidates:
        if Path(candidate).is_file():
            return candidate
    raise FileNotFoundError("Arial or DejaVu Sans is required to export the social preview")


def save_social_preview(icon: Image.Image) -> None:
    # This is a deterministic composition of the approved logo and exact
    # existing website text, not a separate hand-drawn variation of the mark.
    preview = Image.new("RGB", (1280, 640), (248, 253, 250))
    tile = icon.resize((360, 360), RESAMPLE)
    preview.paste(tile, (140, 140), tile)
    draw = ImageDraw.Draw(preview)
    title_font = ImageFont.truetype(find_font(bold=True), 74)
    subtitle_font = ImageFont.truetype(find_font(bold=False), 33)
    draw.text((575, 248), "Metis Cowork", fill=(36, 54, 46), font=title_font)
    draw.text(
        (579, 348), "Local data agent workspace", fill=(82, 103, 93), font=subtitle_font
    )
    preview.save(ROOT / "website/public/og-image.png", format="PNG", optimize=True)


def render_fold_source(mark_only: bool = False) -> Image.Image:
    """Rasterize the reviewed vector master, optionally omitting its white tile."""
    root = ElementTree.parse(FOLD_SOURCE).getroot()
    if mark_only:
        for element in list(root):
            if element.tag.endswith("}rect"):
                root.remove(element)
    svg = ElementTree.tostring(root, encoding="utf-8")
    return render_svg(svg).resize((APP_ICON_SIZE, APP_ICON_SIZE), RESAMPLE)


def save_mac_tray(mark: Image.Image, name: str, width: int) -> None:
    # Electron takes the base filename's pixel size as points, and discovers
    # the @2x sibling for Retina. Both variants occupy the same menu bar slot.
    alpha = mark.getchannel("A")
    alpha = alpha.crop(alpha.getbbox())
    for scale, suffix in ((1, ""), (2, "@2x")):
        size = 18 * scale
        w = width * scale
        h = round(w * alpha.height / alpha.width)
        mask = Image.new("L", (size, size))
        mask.paste(alpha.resize((w, h), RESAMPLE), ((size - w) // 2, (size - h) // 2))
        template = Image.new("RGBA", mask.size)
        template.putalpha(mask)
        template.save(ROOT / f"resources/{name}Template{suffix}.png", optimize=True)


def save_fold_icons() -> None:
    icon = render_fold_source()
    mark = render_fold_source(mark_only=True)
    mac_icon = inset_mac_icon(icon)

    save_png(icon, "resources/icon-fold.png", APP_ICON_SIZE)
    save_png(mac_icon, "resources/icon-fold-mac.png", APP_ICON_SIZE)
    save_png(mark, "src/renderer/assets/logo-fold.png", APP_ICON_SIZE)
    mac_icon.save(ROOT / "resources/icon-fold.icns", format="ICNS")
    icon.save(
        ROOT / "resources/icon-fold.ico",
        format="ICO",
        sizes=[(size, size) for size in (16, 24, 32, 48, 64, 128, 256)],
    )

    save_mac_tray(mark, "tray-icon-fold", 16)
    save_png(icon, "resources/tray-icon-fold.png", 32)
    icon.save(
        ROOT / "resources/tray-icon-fold.ico",
        format="ICO",
        sizes=[(size, size) for size in (16, 24, 32, 48, 64)],
    )


def save_dock_icons(update_fold: bool) -> None:
    css = (ROOT / "src/renderer/styles/globals.css").read_text(encoding="utf-8")
    light_palettes = re.findall(
        r":root\.light\[data-accent-theme='([\w-]+)'\]\s*\{([^}]+)\}", css
    )
    if not light_palettes:
        raise ValueError("No light accent palettes found for the Dock icons")
    destination = ROOT / "resources/dock-icons"
    destination.mkdir(exist_ok=True)
    with Image.open(ROOT / "resources/icon-fold-mac.png") as original:
        tones = original.getchannel("G")
        alpha = original.getchannel("A")
        for accent, rule in light_palettes:
            colors = dict(re.findall(r"--color-([\w-]+):\s*([^;]+);", rule))
            mac_icon = inset_mac_icon(app_tile(colors["accent-muted"]))
            mac_icon.save(destination / f"mark-{accent}.png", optimize=True)
            if not update_fold:
                continue
            mark = colors["brand-mark"]
            if mark == "var(--color-accent-text)":
                mark = colors["accent-text"]
            image = ImageOps.colorize(
                tones, mark, "white", mid=colors["accent"],
                blackpoint=PINE[1], midpoint=174,
            )
            image.putalpha(alpha)
            image.save(destination / f"fold-{accent}.png", optimize=True)


def main() -> None:
    icon = app_tile()
    ui_mark = centered_mark(APP_ICON_SIZE)
    mac_icon = inset_mac_icon(icon)
    for path in (
        "resources/icon.png",
        "resources/logo.png",
        "public/logo.png",
        "website/public/logo.png",
    ):
        save_png(icon, path, APP_ICON_SIZE)
    save_png(ui_mark, "src/renderer/assets/logo.png", APP_ICON_SIZE)
    save_png(mac_icon, "resources/icon-mac.png", APP_ICON_SIZE)
    save_png(icon, "public/favicon.png", 32)

    iconset_sizes = {
        "icon_16x16.png": 16,
        "icon_16x16@2x.png": 32,
        "icon_32x32.png": 32,
        "icon_32x32@2x.png": 64,
        "icon_128x128.png": 128,
        "icon_128x128@2x.png": 256,
        "icon_256x256.png": 256,
        "icon_256x256@2x.png": 512,
        "icon_512x512.png": 512,
        "icon_512x512@2x.png": 1024,
    }
    for name, size in iconset_sizes.items():
        save_png(mac_icon, f"resources/icon.iconset/{name}", size)
    mac_icon.save(ROOT / "resources/icon.icns", format="ICNS")
    icon.save(
        ROOT / "resources/icon.ico",
        format="ICO",
        sizes=[(size, size) for size in (16, 24, 32, 48, 64, 128, 256)],
    )

    # macOS will tint a Template image to match light/dark menu bars. Windows
    # and Linux use the colored app tile at their notification-area sizes.
    save_mac_tray(ui_mark, "tray-icon", 18)
    save_png(icon, "resources/tray-icon.png", 32)
    icon.save(
        ROOT / "resources/tray-icon.ico",
        format="ICO",
        sizes=[(size, size) for size in (16, 24, 32, 48, 64)],
    )

    save_social_preview(icon)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dock-only", action="store_true")
    parser.add_argument("--fold", action="store_true")
    args = parser.parse_args()
    if args.fold:
        save_fold_icons()
    if not args.dock_only:
        main()
    save_dock_icons(update_fold=args.fold)
