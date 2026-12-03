"""Stat-keyed read-through caches of the Vault (V2: a cache, never storage).

A file whose `(mtime_ns, size)` has not moved reads, titles and parses the same, so a value is kept until its file changes: STAT-KEYED, NOT TIMED (the
old module's `_TEXT_CACHE`, promoted when a cold search measured seconds on a real corpus). A changed file misses on either component. Each cache is bounded
by entries and, when given a `cost`, by total cost (a text cache by characters: a count alone could hold gigabytes of 2 MB notes); an over-cap insert evicts
the oldest entries, so it is a warm set and not an archive. Everything is thread-safe: the routes call the Vault from worker threads.
"""
import os
import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

__all__ = ["StatCache", "stat_key"]


def stat_key(path: str) -> tuple[int, int] | None:
    """(mtime_ns, size) of a file, or None when it cannot be statted."""
    try:
        st = os.stat(path)
    except (OSError, ValueError):
        return None
    return st.st_mtime_ns, st.st_size


class StatCache:
    """`cache.get(path, load)` gives `load(path)` once per version of the file. A value of None is cached too (a file that does not parse is not parsed
    again until it changes). A file that cannot be statted is never cached and gives `default`."""

    def __init__(self, max_entries: int = 8192, *, max_cost: int | None = None, cost: Callable[[Any], int] | None = None) -> None:
        self._max = max(1, max_entries)
        self._max_cost = max_cost
        self._cost = cost
        self._total = 0
        self._data: OrderedDict[str, tuple[tuple[int, int], Any, int]] = OrderedDict()
        self._lock = threading.Lock()

    def _evict(self) -> None:
        while self._data and (len(self._data) > self._max or (self._max_cost is not None and self._total > self._max_cost and len(self._data) > 1)):
            _path, (_key, _value, spent) = self._data.popitem(last=False)
            self._total -= spent

    def get(self, path: str, load: Callable[[str], Any], default: Any = None) -> Any:
        key = stat_key(path)
        if key is None:
            return default
        with self._lock:
            hit = self._data.get(path)
            if hit is not None and hit[0] == key:
                self._data.move_to_end(path)
                return hit[1]
        value = load(path)
        spent = int(self._cost(value)) if self._cost is not None else 0
        with self._lock:
            old = self._data.pop(path, None)
            if old is not None:
                self._total -= old[2]
            self._data[path] = (key, value, spent)
            self._total += spent
            self._evict()
        return value

    def clear(self) -> None:
        with self._lock:
            self._data.clear()
            self._total = 0

    def __len__(self) -> int:
        with self._lock:
            return len(self._data)

    @property
    def total_cost(self) -> int:
        with self._lock:
            return self._total
