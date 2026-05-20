"""Phase 16 — Generate PWA icon PNGs. Run with: python3 tools/generate-icons.py"""

from PIL import Image, ImageDraw, ImageFilter
import pathlib

OUTPUT_DIR = pathlib.Path(__file__).parent.parent / "frontend"
BG_COLOR = (17, 17, 17)       # #111111
FG_COLOR = (255, 255, 255)    # #ffffff
SHADOW_COLOR = (60, 60, 60)   # subtle inner shadow for depth


def draw_barbell(draw, canvas_size, padding=0):
    """Draw a detailed horizontal barbell silhouette on the draw context.

    The barbell is centered within the area defined by padding on each side.
    Geometry (all proportional to the drawable area after padding):
      - Bar: thin horizontal rectangle, spans 80% of drawable width, centered
      - Plates: taller rectangles at each end of the bar, thicker than the bar
      - Inner plate rings: concentric detail for visual depth
      - Collar: narrow rectangle between bar and plate on each side
    """
    area = canvas_size - 2 * padding
    cx = canvas_size / 2
    cy = canvas_size / 2

    # Bar: 80% of drawable area width, 7% height
    bar_w = area * 0.80
    bar_h = area * 0.07
    bar_x0 = cx - bar_w / 2
    bar_x1 = cx + bar_w / 2
    bar_y0 = cy - bar_h / 2
    bar_y1 = cy + bar_h / 2
    draw.rectangle([bar_x0, bar_y0, bar_x1, bar_y1], fill=FG_COLOR)

    # Weight plates: taller than bar, thicker than bar, at each end
    plate_w = area * 0.10   # thickness of each plate
    plate_h = area * 0.52   # height of each plate (taller than bar)
    plate_y0 = cy - plate_h / 2
    plate_y1 = cy + plate_h / 2

    # Left plate — outer face
    left_x0 = bar_x0
    left_x1 = bar_x0 + plate_w
    draw.rectangle([left_x0, plate_y0, left_x1, plate_y1], fill=FG_COLOR)

    # Left plate — inner detail ring (slightly smaller, dark inset)
    ring_inset = plate_w * 0.15
    draw.rectangle(
        [left_x0 + ring_inset, plate_y0 + ring_inset,
         left_x1 - ring_inset * 0.5, plate_y1 - ring_inset],
        fill=SHADOW_COLOR
    )

    # Right plate — outer face
    right_x0 = bar_x1 - plate_w
    right_x1 = bar_x1
    draw.rectangle([right_x0, plate_y0, right_x1, plate_y1], fill=FG_COLOR)

    # Right plate — inner detail ring
    draw.rectangle(
        [right_x0 + ring_inset * 0.5, plate_y0 + ring_inset,
         right_x1 - ring_inset, plate_y1 - ring_inset],
        fill=SHADOW_COLOR
    )

    # Collars: narrow rectangle between bar and plate (each side)
    collar_w = area * 0.025
    collar_h = plate_h * 0.65
    collar_y0 = cy - collar_h / 2
    collar_y1 = cy + collar_h / 2

    # Left collar
    draw.rectangle([left_x1, collar_y0, left_x1 + collar_w, collar_y1], fill=FG_COLOR)
    # Right collar
    draw.rectangle([right_x0 - collar_w, collar_y0, right_x0, collar_y1], fill=FG_COLOR)

    # Redraw bar over collars to ensure continuity
    draw.rectangle([bar_x0, bar_y0, bar_x1, bar_y1], fill=FG_COLOR)

    # Bar knurling marks (grip marks) — small dark rectangles on bar center section
    knurl_count = 6
    knurl_w = area * 0.008
    knurl_h = bar_h * 0.55
    knurl_y0 = cy - knurl_h / 2
    knurl_y1 = cy + knurl_h / 2
    # Center knurling zone: middle 30% of bar
    knurl_zone_w = bar_w * 0.30
    knurl_start = cx - knurl_zone_w / 2
    knurl_spacing = knurl_zone_w / (knurl_count + 1)
    for i in range(1, knurl_count + 1):
        kx = knurl_start + i * knurl_spacing
        draw.rectangle([kx - knurl_w / 2, knurl_y0, kx + knurl_w / 2, knurl_y1],
                       fill=SHADOW_COLOR)


def generate_icon(size, output_path, padding=0):
    """Generate a single barbell icon PNG at the given size."""
    # Use RGBA for better PNG compression behavior with detail
    img = Image.new("RGBA", (size, size), BG_COLOR + (255,))
    draw = ImageDraw.Draw(img)
    draw_barbell(draw, size, padding=padding)
    # Convert to RGB for standard PNG output
    final = Image.new("RGB", (size, size), BG_COLOR)
    final.paste(img.convert("RGB"))
    final.save(output_path, "PNG", compress_level=6)
    import os
    file_size = os.path.getsize(output_path)
    print(f"Written: {output_path} ({size}x{size}, {file_size} bytes)")


if __name__ == "__main__":
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Standard icons — barbell fills full canvas (within 80% bar width)
    generate_icon(192, OUTPUT_DIR / "icon-192.png", padding=0)
    generate_icon(512, OUTPUT_DIR / "icon-512.png", padding=0)

    # Maskable icon — barbell content within 80% safe zone (15% padding each side)
    # 15% of 512 = 76.8 pixels padding on each side
    maskable_padding = int(512 * 0.15)
    generate_icon(512, OUTPUT_DIR / "icon-512-maskable.png", padding=maskable_padding)

    print("Icons written to frontend/")
