"""Three min-priority queues. A smaller key represents higher priority."""

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Generic, Protocol, TypeVar

T = TypeVar("T")
Key = tuple[int, ...]


@dataclass(frozen=True, order=True, slots=True)
class Item(Generic[T]):
    key: Key
    value: T = field(compare=False)


class Queue(Protocol[T]):
    def __len__(self) -> int: ...
    def insert(self, item: Item[T]) -> None: ...
    def peek(self) -> Item[T]: ...
    def extract(self) -> Item[T]: ...


class UnsortedArray(Generic[T]):
    def __init__(self, items: Iterable[Item[T]] = ()) -> None:
        self.items = list(items)

    def __len__(self) -> int:
        return len(self.items)

    def insert(self, item: Item[T]) -> None:
        self.items.append(item)

    def _best_index(self) -> int:
        if not self.items:
            raise IndexError("Priority queue is empty")
        best = 0
        for index in range(1, len(self.items)):
            if self.items[index].key < self.items[best].key:
                best = index
        return best

    def peek(self) -> Item[T]:
        return self.items[self._best_index()]

    def extract(self) -> Item[T]:
        index = self._best_index()
        best = self.items[index]
        last = self.items.pop()
        if index < len(self.items):
            self.items[index] = last
        return best


class SortedArray(Generic[T]):
    def __init__(self, items: Iterable[Item[T]] = ()) -> None:
        self.items = sorted(items, key=lambda item: item.key, reverse=True)

    def __len__(self) -> int:
        return len(self.items)

    def insert(self, item: Item[T]) -> None:
        # Locate the insertion point in descending order.
        lo, hi = 0, len(self.items)
        while lo < hi:
            mid = (lo + hi) // 2
            if self.items[mid].key > item.key:
                lo = mid + 1
            else:
                hi = mid
        self.items.insert(lo, item)

    def peek(self) -> Item[T]:
        return self.items[-1]

    def extract(self) -> Item[T]:
        return self.items.pop()


class BinaryHeap(Generic[T]):
    def __init__(self, items: Iterable[Item[T]] = ()) -> None:
        self.items = list(items)
        for index in range(len(self.items) // 2 - 1, -1, -1):
            self._sift_down(index)

    def __len__(self) -> int:
        return len(self.items)

    def insert(self, item: Item[T]) -> None:
        index = len(self.items)
        self.items.append(item)
        while index:
            parent = (index - 1) // 2
            if self.items[parent].key <= item.key:
                break
            self.items[index] = self.items[parent]
            index = parent
        self.items[index] = item

    def peek(self) -> Item[T]:
        return self.items[0]

    def extract(self) -> Item[T]:
        best = self.peek()
        last = self.items.pop()
        if self.items:
            self.items[0] = last
            self._sift_down(0)
        return best

    def _sift_down(self, index: int) -> None:
        item = self.items[index]
        length = len(self.items)
        child = 2 * index + 1
        while child < length:
            right = child + 1
            if right < length and self.items[right].key < self.items[child].key:
                child = right
            if item.key <= self.items[child].key:
                break
            self.items[index] = self.items[child]
            index = child
            child = 2 * index + 1
        self.items[index] = item


QUEUES = {
    "unsorted": UnsortedArray,
    "sorted": SortedArray,
    "heap": BinaryHeap,
}
