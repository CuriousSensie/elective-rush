"""Small teaching traces using the same queue classes as the timed workloads."""

from typing import Annotated, Literal, TypedDict

from pydantic import Field, model_validator

from .model import QueueName, StrictModel
from .queues import Item, QUEUES


class QueueAction(StrictModel):
    kind: Literal["insert", "extract"]
    priority: int | None = Field(default=None, ge=1, le=99)

    @model_validator(mode="after")
    def check_action(self) -> "QueueAction":
        if (self.kind == "insert") != (self.priority is not None):
            raise ValueError("Insert requires a priority. Extract takes no priority.")
        return self


class QueueLabInput(StrictModel):
    queue: QueueName = "heap"
    initial: tuple[Annotated[int, Field(ge=1, le=99)], ...] = Field(default=(45, 12, 31, 66, 24, 12, 53), max_length=15)
    actions: tuple[QueueAction, ...] = Field(default=(), max_length=60)


class Node(TypedDict):
    ticket: int
    priority: int


class Frame(TypedDict):
    kind: Literal["build", "insert", "extract"]
    storage: list[Node]
    front: Node | None
    changed: Node | None
    empty_extract: bool


def trace(data: QueueLabInput) -> list[Frame]:
    number = len(data.initial)
    queue = QUEUES[data.queue](Item((value, index), index) for index, value in enumerate(data.initial, start=1))

    def node(item: Item[int]) -> Node:
        return {"ticket": item.value, "priority": item.key[0]}

    def frame(kind: Literal["build", "insert", "extract"], changed: Item[int] | None = None) -> Frame:
        return {
            "kind": kind, "storage": [node(item) for item in queue.items],
            "front": node(queue.peek()) if queue else None, "changed": node(changed) if changed else None,
            "empty_extract": kind == "extract" and changed is None,
        }

    frames = [frame("build")]
    for operation in data.actions:
        if operation.kind == "extract":
            frames.append(frame("extract", queue.extract() if queue else None))
        else:
            if len(queue) >= 15:
                raise ValueError("This teaching view holds up to 15 items")
            assert operation.priority is not None
            number += 1
            item = Item((operation.priority, number), number)
            queue.insert(item)
            frames.append(frame("insert", item))
    return frames
