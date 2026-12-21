from heapq import heapify, heappop, heappush
from random import Random
from unittest import TestCase

from elective_rush.benchmark import Case, make_trace, measure
from elective_rush.queue_lab import QueueAction, QueueLabInput, trace
from elective_rush.queues import Item, QUEUES


class QueueTests(TestCase):
    def test_empty_singleton_and_tied_keys(self) -> None:
        items = [Item((1, identifier), identifier) for identifier in range(4, 0, -1)]
        for name, factory in QUEUES.items():
            with self.subTest(queue=name):
                queue = factory()
                self.assertEqual(len(queue), 0)
                with self.assertRaises(IndexError):
                    queue.peek()
                with self.assertRaises(IndexError):
                    queue.extract()
                queue.insert(items[0])
                self.assertEqual(queue.peek(), items[0])
                self.assertEqual(queue.extract(), items[0])
                queue = factory(items)
                self.assertEqual([queue.extract().value for _ in items], [1, 2, 3, 4])

    def test_interleaved_against_heapq(self) -> None:
        rng = Random(251)
        initial = [Item((rng.randrange(4), identifier), identifier) for identifier in range(40)]
        operations = [rng.choice((True, False, True)) for _ in range(600)]
        incoming = [Item((rng.randrange(6), 40 + index), 40 + index) for index in range(sum(operations))]
        for factory in QUEUES.values():
            reference = list(initial)
            heapify(reference)
            queue = factory(initial)
            iterator = iter(incoming)
            for insert in operations:
                if insert:
                    item = next(iterator)
                    queue.insert(item)
                    heappush(reference, item)
                elif reference:
                    self.assertEqual(queue.peek().value, reference[0].value)
                    self.assertEqual(queue.extract().value, heappop(reference).value)
                self.assertEqual(len(reference), len(queue))
            self.assertEqual([queue.extract().value for _ in range(len(queue))],
                             [heappop(reference).value for _ in range(len(reference))])

    def test_mixed_trace_preserves_requested_operations(self) -> None:
        case = Case("heap", 100, "tie-heavy", "20/80")
        trace = make_trace(case)
        self.assertEqual(len(trace.insert), 100)
        self.assertEqual(sum(trace.insert), 20)
        self.assertGreater(measure(case, trace), 0)
        stress = make_trace(Case("heap", 100, "ascending", "stress"))
        self.assertEqual(sum(stress.insert), 50_000)
        depth = 100
        for insert in stress.insert:
            depth += 1 if insert else -1
            self.assertGreaterEqual(depth, 0)

    def test_live_queue_lab_uses_stable_ties_and_handles_empty_extract(self) -> None:
        actions = (QueueAction(kind="extract"),) * 3
        for name in ("heap", "sorted", "unsorted"):
            frames = trace(QueueLabInput.model_validate({"queue": name, "initial": (12, 12), "actions": actions}))
            self.assertEqual([frame["changed"]["ticket"] for frame in frames[1:3]], [1, 2])
            self.assertTrue(frames[3]["empty_extract"])
            self.assertEqual(frames[3]["storage"], [])
