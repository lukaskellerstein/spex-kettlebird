import io

import pytest
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from shop.services import photos
from tests.conftest import make_image_bytes


def upload(data, name="x.png", content_type="image/png"):
    return SimpleUploadedFile(name, data, content_type=content_type)


def test_non_image_is_rejected():
    with pytest.raises(ValidationError):
        photos.process_photo(upload(b"this is not an image", "x.png"))


def test_truncated_image_is_rejected():
    with pytest.raises(ValidationError):
        photos.process_photo(upload(make_image_bytes((50, 50))[:40]))


def test_large_image_is_resized_to_1200px_and_stored_under_media(settings):
    path = photos.store_photo(upload(make_image_bytes((3000, 1500))))
    assert path.startswith("products/") and path.endswith(".jpg")
    stored = settings.MEDIA_ROOT / path
    assert stored.exists()
    with Image.open(stored) as img:
        assert max(img.size) == 1200 and img.size == (1200, 600)


def test_small_image_is_not_enlarged():
    data = photos.process_photo(upload(make_image_bytes((300, 200))))
    assert Image.open(io.BytesIO(data)).size == (300, 200)


def test_metadata_is_stripped():
    src = io.BytesIO()
    img = Image.new("RGB", (100, 80), (200, 10, 10))
    exif = Image.Exif()
    exif[0x010E] = "secret camera description"
    exif[0x8825] = {1: "N"}  # GPS block
    img.save(src, "JPEG", exif=exif)
    assert b"secret camera description" in src.getvalue()
    out = photos.process_photo(upload(src.getvalue(), "p.jpg", "image/jpeg"))
    assert b"secret camera description" not in out
    assert len(Image.open(io.BytesIO(out)).getexif()) == 0


def test_transparent_png_is_flattened():
    buf = io.BytesIO()
    Image.new("RGBA", (20, 20), (0, 0, 0, 0)).save(buf, "PNG")
    out = photos.process_photo(upload(buf.getvalue()))
    assert Image.open(io.BytesIO(out)).mode == "RGB"
