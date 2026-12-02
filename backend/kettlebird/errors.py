class ShopError(Exception):
    """An expected failure. The web UI turns `code` into a message."""

    def __init__(self, code: str, status: int = 400, **extra):
        super().__init__(code)
        self.code = code
        self.status = status
        self.extra = extra
