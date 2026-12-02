"""Settings, all from environment variables."""

import os
from dataclasses import dataclass
from pathlib import Path

CURRENCY = "CZK"
# Money is stored and sent as whole haléře (1 Kč = 100), never as a float.
SHIPPING_HALERE = 99 * 100
SIZES_G = (50, 100, 250)
TEA_KINDS = ("green", "black", "oolong", "herbal")
WARE_KINDS = ("teapot", "cup")
KINDS = TEA_KINDS + WARE_KINDS


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    outbox_dir: Path
    static_dir: Path | None
    public_url: str
    payment_provider: str
    reservation_minutes: int
    shop_email: str

    @property
    def db_path(self) -> Path:
        return self.data_dir / "kettlebird.db"

    @property
    def photo_dir(self) -> Path:
        return self.data_dir / "photos"

    @property
    def secure_cookies(self) -> bool:
        return self.public_url.startswith("https://")

    @classmethod
    def from_env(cls) -> "Settings":
        data_dir = Path(os.environ.get("KETTLEBIRD_DATA_DIR", "data")).resolve()
        static = os.environ.get("KETTLEBIRD_STATIC_DIR")
        return cls(
            data_dir=data_dir,
            outbox_dir=Path(os.environ.get("KETTLEBIRD_OUTBOX_DIR", data_dir / "outbox")).resolve(),
            static_dir=Path(static).resolve() if static else None,
            public_url=os.environ.get("KETTLEBIRD_PUBLIC_URL", "http://localhost:8000").rstrip("/"),
            payment_provider=os.environ.get("KETTLEBIRD_PAYMENT_PROVIDER", "fake"),
            reservation_minutes=int(os.environ.get("KETTLEBIRD_RESERVATION_MINUTES", "30")),
            shop_email=os.environ.get("KETTLEBIRD_SHOP_EMAIL", "obchod@kettlebird.example"),
        )
