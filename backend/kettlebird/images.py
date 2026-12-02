"""Uploaded photos are decoded and saved again, so only real images are served."""

import io
import secrets
from pathlib import Path

from PIL import Image, ImageOps

from .errors import ShopError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 50_000_000
MAX_SIDE = 1200


def save_photo(data: bytes, photo_dir: Path) -> str:
    if len(data) > MAX_UPLOAD_BYTES:
        raise ShopError("photo_too_big", 413)
    try:
        with Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as img:
            if img.width * img.height > MAX_PIXELS:
                raise ShopError("photo_too_big", 413)
            img = ImageOps.exif_transpose(img)  # phone photos are often rotated
            img.thumbnail((MAX_SIDE, MAX_SIDE))
            if img.mode != "RGB":
                rgba = img.convert("RGBA")
                img = Image.new("RGB", rgba.size, "white")
                img.paste(rgba, mask=rgba)
            photo_dir.mkdir(parents=True, exist_ok=True)
            name = secrets.token_hex(16) + ".jpg"
            # Saving without exif also drops the place where the photo was taken.
            img.save(photo_dir / name, "JPEG", quality=85)
    except ShopError:
        raise
    except Exception:
        raise ShopError("photo_invalid") from None
    return name
