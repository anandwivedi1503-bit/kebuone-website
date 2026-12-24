"""Create the red Christmas edition from the existing EVUDDY campaign artwork."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
source = root / "public/brand/christmas-poster-v2.webp"
target = root / "public/brand/christmas-poster-red.webp"
image = Image.open(source).convert("RGB")
pixels = image.load()
width, height = image.size
for y in range(height):
    # Keep the city, rider and scooter in their original colours.
    fade = max(0.0, min(1.0, (0.52 - y / height) / 0.22))
    for x in range(width):
        r, g, b = pixels[x, y]
        strength = fade * max(0.0, min(1.0, (g - r) / max(1, g) * 5))
        if strength and g > b * 0.93:
            light = (r * 0.25 + g * 0.60 + b * 0.15) / 255
            red = (min(255, int(92 + light * 230)), int(13 + light * 42), int(25 + light * 42))
            pixels[x, y] = tuple(round(old * (1 - strength) + new * strength)
                                 for old, new in zip((r, g, b), red))
image.save(target, "WEBP", quality=92, method=6)
