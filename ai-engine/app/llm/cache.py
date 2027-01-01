from collections import OrderedDict
import hashlib
import json
import threading
from typing import Any


class ContentHashCache:
    """Thread-safe bounded in-memory LRU cache keyed by SHA-256 content hashes."""

    def __init__(self, max_entries: int = 256):
        self._max_entries = max_entries
        self._store: OrderedDict[str, Any] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> Any | None:
        with self._lock:
            if key not in self._store:
                return None
            self._store.move_to_end(key)
            return self._store[key]

    def set(self, key: str, value: Any) -> None:
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = value
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


_global_cache = ContentHashCache()


def make_cache_key(namespace: str, provider_name: str, model: str, payload: Any) -> str:
    serialized = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    digest = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
    return f"{namespace}:{provider_name}:{model}:{digest}"


def get_cache() -> ContentHashCache:
    return _global_cache
