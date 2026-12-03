"""Product photo handling (research §10): verify it is an image, strip metadata, resize."""

import io
import uuid

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_SIDE = 1200
MAX_PIXELS = 50_000_000
MAX_BYTES = 15 * 1024 * 1024


def process_photo(upload):
    """Return JPEG bytes: validated, rotated upright, metadata stripped, longest side ≤ 1200 px."""
    if getattr(upload, "size", 0) and upload.size > MAX_BYTES:
        raise ValidationError("That photo file is too large (15 MB at most).")
    try:
        upload.seek(0)
        probe = Image.open(upload)
        probe.verify()  # raises on truncated or fake images
        upload.seek(0)
        image = Image.open(upload)
        if image.width * image.height > MAX_PIXELS:
            raise ValidationError("That photo has too many pixels.")
        image = ImageOps.exif_transpose(image)
        image.load()
    except ValidationError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise ValidationError("Upload a valid image file (JPEG, PNG, WebP or GIF).") from None

    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        flat = Image.new("RGB", rgba.size, (255, 255, 255))
        flat.paste(rgba, mask=rgba.getchannel("A"))
        image = flat
    else:
        image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)

    # Rebuild from pixels so no EXIF/ICC/XMP block can be carried over.
    clean = Image.frombytes("RGB", image.size, image.tobytes())
    out = io.BytesIO()
    clean.save(out, "JPEG", quality=85, optimize=True)
    return out.getvalue()


def store_photo(upload):
    """Process and save an upload under media/products/. Returns the stored relative path."""
    data = process_photo(upload)
    return default_storage.save(f"products/{uuid.uuid4().hex}.jpg", ContentFile(data))
