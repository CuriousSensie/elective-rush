# The Elective Rush

CS-251 · Design and Analysis of Algorithms · Group 6 · Fall 2026

## Question and model

How much does the choice of priority queue change the cost of elective allocation, and how do registration and drop policies change who gets a seat? The simulator uses the proposal's six separate offerings: VAR, reinforcement learning, quantum computing, and three large language model groups. Each semester offering has a cap of 50. Every synthetic student submits exactly three ranked choices and can hold one seat. Simulated prerequisites and extra timetable commitments make some requests ineligible.

The bundled meeting times are illustrative. They have not been verified against the SEECS Fall 2026 timetable. The official schedule, when available, can be frozen as an imported JSON input with source and version metadata. The experiment uses no student records. Results describe the seeded model and should not be interpreted as forecasts for SEECS registration.

### Allocation procedure

Each offering has its own priority queue. FCFS orders requests by timestamp, highest CGPA orders by descending CGPA then timestamp, and the band policy orders by bands with floors at 3.50, 3.00 and 2.50, then by timestamp. Student ID supplies a total order when the policy fields tie. Requests from the same student use preference rank as the last component.

During registration the engine considers the front eligible request from every offering with a vacancy, selects the smallest total key, and commits that seat. Requests that reach a front and fail prerequisites, overlap a busy slot, or no longer qualify under the seat policy are removed. Timetable intervals are half-open, so classes that touch at an endpoint do not clash. A final waitlist displays eligible retained candidates in extraction order.

A drop removes the current seat and permanently withdraws its holder. Before the cutoff, the next eligible applicant for that offering fills the vacancy. The baseline admits only an unseated applicant. Domino mode also admits a seated applicant moving to a strictly better rank, then propagates the vacancy to the newly vacated offering. Every intermediate move reduces an already-seated student's assigned rank. The number of such decreases is finite, and filling a vacancy with an unseated student ends the chain. A chain can revisit an offering because individual students can improve more than once.

For controlled policy comparisons, generated withdrawals are selected once per seeded scenario from the FCFS registration roster. The requested drop schedule stays fixed while policy changes may alter who is seated when a request fires. The export records scheduled drops and effective withdrawals separately. First-choice share divides first-choice allocations by the original student count. Unseated totals exclude withdrawals. Chain length counts moves caused by one withdrawal, including the final admission if there is one.

## Priority queue correctness and bounds

| Structure | Build | Insert | Peek | Extract | Space |
| --- | --- | --- | --- | --- | --- |
| Unsorted array | Θ(n) | Amortized Θ(1) | Θ(n) | Θ(n) | Θ(n) |
| Sorted array | O(n log n) worst case | O(n) worst case | Θ(1) | Amortized Θ(1) | Θ(n) |
| Binary heap | Θ(n) | O(log n) comparisons and moves | Θ(1) | O(log n) comparisons and moves | Θ(n) |

- **Unsorted array.** Build copies the items and insertion appends. The search loop keeps the index of the smallest key seen to that point. It scans all live entries, so the final index identifies the next item. Extraction replaces its slot with the former tail, preserving the remaining set with constant bookkeeping after the scan.
- **Sorted array.** Build sorts keys in descending order. Binary search locates the gap that preserves that invariant, then list insertion shifts the affected suffix. The smallest key remains at the tail. Tail extraction removes exactly that key and leaves the surviving order intact. The O(n) insert bound comes from shifting, even though locating the gap costs O(log n).
- **Binary heap.** Each parent is no larger than either child. Bottom-up build follows leaves toward the root, sifting down once children's subtrees are heaps. Insertion repairs along the new leaf's ancestor path. Extraction preserves the former root as the result, moves the last item to the root, and restores order by swapping downward through the better child. The root is minimal by transitivity. Insert and extract follow a single height-bounded path. Summing subtree heights during build gives O(n) total repair work because the number of nodes of height at least h decays geometrically. Python's list storage growth is amortized.

All three structures choose the same ordering key. The allocation engine consumes the same first live request from each offering and applies the same eligibility and state transitions. By induction over those transitions, changing the queue implementation leaves allocations and event order unchanged. Capacity and single-seat constraints follow from considering only vacancies and removing a former assignment before an upgrade writes the new one.

## Validation

The test suite compares interleaved queue operations against `heapq` and checks empty, singleton and tied cases. A hand-traced setup begins with S001 in VAR, S002 in RL, S003 in QC, and S004 unseated. S001 drops VAR. Baseline reallocation gives VAR to S004. Domino reallocation moves S002 into VAR, S003 into RL, and S004 into QC, for a chain of length three. Tests also check eligibility, overlapping and adjacent slots, seat caps, duplicate drops, the cutoff, ordered waitlists, and equality of allocation logs across implementations.

## Experiment design

Each queue receives an identical deterministic trace for each case. Build, insert, extract, and 80/20, 50/50 and 20/80 mixed traces cover sizes 100, 500, 1,000, 5,000, 10,000 and 50,000, with random, ascending, descending and tie-heavy priority streams. The stress trace uses 100,000 mixed operations with a 50/50 split and a starting size of 500 in the full preset. Mixed traces preserve the requested operation counts while preventing empty extractions. Seven repetitions run sequentially in one fresh process per case. Trace generation, isolated-operation setup, and plotting are outside the timed regions. The case deadline covers process startup, setup, and the seven repetitions. Cases that timed out have partial samples where available and no reported median.

Measurements use `time.perf_counter_ns`, seed 251, CPython 3.15.2, and one x86-64 Linux machine with an Intel Core i7-10875H CPU. Thread scheduling, process startup for the deadline, and machine load can affect measurements. Small timing differences should be retested before drawing a conclusion. The largest queue sizes are scalability experiments, while allocations use 372 synthetic students, three demand profiles, three drop rates, three policies, and both allocation modes.

## Observed queue performance

On 10,000 random priorities, building took 0.017 ms for the unsorted array, 3.590 ms for the sorted array, and 2.640 ms for the heap. Draining separately prebuilt queues at the same size took 3.754 s, 0.467 ms, and 26.568 ms, respectively. The unsorted array paid for a scan on every extraction. Sorting moves work onto the build and insertion operations. The heap keeps both incremental operations sublinear in queue length.

Inserting 50,000 ascending priorities took about 425 ms in the sorted array versus 90 ms for descending priorities. Ascending numeric values enter at the front of the descending storage array and shift its suffix. In the heap the same order took about 11 ms, versus 93 ms for descending values, which repeatedly produce a new minimum that must rise through the heap. The adversarial direction therefore depends on the implementation and workload.

The full sweep recorded 444 cases. Of these, 425 completed all seven repetitions and 19 unsorted-array cases hit the deadline, including 16 at 50,000 requests. At 100,000 mixed operations with random priorities, the unsorted array took 1.89 s, the sorted array 53.0 ms, and the heap 138.6 ms. The stress trace maintains a relatively small live queue, so cheap tail extraction helps the sorted array. These timings describe this operation mix and queue depth.

See the [full runtime figure](figures/queue-runtime.pdf) and [input order and stress figure](figures/input-order-and-stress.pdf).

## Observed allocation outcomes

The table shows the skewed-demand runs at a 25% scheduled drop rate.

| Policy | Mode | First-choice share | Unseated | Effective withdrawals | Longest chain |
| --- | --- | ---: | ---: | ---: | ---: |
| FCFS | Baseline | 48.92% | 6 | 75 | 1 |
| CGPA first | Baseline | 51.34% | 13 | 65 | 1 |
| CGPA band | Baseline | 51.34% | 10 | 68 | 1 |
| FCFS | Domino | 56.45% | 13 | 75 | 4 |
| CGPA first | Domino | 54.84% | 24 | 65 | 3 |
| CGPA band | Domino | 54.57% | 21 | 67 | 3 |

Domino upgrades increased first-choice share for all three policies shown. In the FCFS pair, 28 additional students finished with their first choice, and seven more active students finished unseated. Some upgrades transferred vacancies to offerings with fewer remaining eligible requests. CGPA policies also encountered scheduled students who held no seat when their drop arrived, so effective withdrawals can differ across policies. The maximum chain across the 54 allocation scenarios was four moves.

Browse the [first-choice figure](figures/allocation-outcomes.pdf), [unseated and chain figure](figures/waitlists-and-chains.pdf), and [allocation export](allocation-outcomes.csv).
