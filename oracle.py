"""Exhaustive independent timing oracle. Only the bridge uses production code."""
from collections import Counter
import json
from pathlib import Path
from random import Random
import subprocess
import sys

SEED = 648093
CASES = 6000


def samples():
    rng = Random(SEED)
    for _ in range(CASES):
        n = rng.randint(1, 4)
        cps = rng.randint(1, 100)
        gap = rng.randint(0, 4)
        minimum = rng.choice([1, 40, 90, 150])
        bound = rng.randint(0, 3)
        locks = [i for i in range(1, n + 1) if rng.randrange(6) == 0]
        cues = []
        end = 0
        for i in range(n):
            letters = rng.randint(1, 6)
            start = rng.randint(0, 6) if not i else end + rng.randint(-3, gap + 5)
            # Generate near binding constraints. The oracle tests the rate
            # directly by multiplication, independently of this ceiling.
            duration = max(minimum, (letters * 1000 + cps - 1) // cps)
            end = start + duration + rng.randint(-4, 5)
            cues.append(dict(start=start, end=end, text="X" * letters))
        yield dict(cues=cues, options=dict(cps=cps, minMs=minimum, gapMs=gap,
                                           shiftMs=bound, limitMs=end + rng.randint(0, 6),
                                           locks=locks))


def exhaustive(case):
    """Enumerate all legal timestamp assignments, without pruning by score."""
    options = case["options"]
    slots = []
    for number, cue in enumerate(case["cues"], 1):
        left, right = cue["start"], cue["end"]
        radius = 0 if number in options["locks"] else options["shiftMs"]
        pairs = {}
        for start in range(left - radius, left + radius + 1):
            for end in range(right - radius, right + radius + 1):
                if not 0 <= start < end <= options["limitMs"]:
                    continue
                if min(end, right) <= max(start, left):
                    continue
                if end - start < options["minMs"]:
                    continue
                if (end - start) * options["cps"] < len(cue["text"]) * 1000:
                    continue
                a, b = abs(start - left), abs(end - right)
                pairs[start, end] = max(a, b), a + b
        slots.append(pairs)

    optimum = None
    feasible = 0
    gap = options["gapMs"]

    def visit(i, earliest, peak, total):
        nonlocal optimum, feasible
        if i == len(slots):
            feasible += 1
            score = peak, total
            if optimum is None or score < optimum:
                optimum = score
            return
        for (s, e), (delta, cost) in slots[i].items():
            if s >= earliest:
                visit(i + 1, e + gap, max(peak, delta), total + cost)

    visit(0, 0, 0, 0)
    return slots, optimum, feasible


def check(case, result, answer):
    slots, optimum, _ = result
    if answer is None:
        if optimum is not None:
            raise ValueError(f"false infeasibility, expected {optimum}")
        return
    if type(answer) is not list or len(answer) != len(slots):
        raise ValueError("wrong number of output cues")
    peak = total = earliest = 0
    for pairs, pair in zip(slots, answer):
        if type(pair) is not list or len(pair) != 2 or any(type(x) is not int for x in pair):
            raise ValueError("expected two integer endpoints")
        if tuple(pair) not in pairs or pair[0] < earliest:
            raise ValueError("illegal endpoints or gap")
        delta, cost = pairs[tuple(pair)]
        peak = max(peak, delta)
        total += cost
        earliest = pair[1] + case["options"]["gapMs"]
    if (peak, total) != optimum:
        raise ValueError(f"expected {optimum}, got {(peak, total)}")


def controls():
    job = dict(cues=[dict(start=0, end=99, text="A"), dict(start=110, end=210, text="B")],
               options=dict(cps=10, minMs=1, shiftMs=3, gapMs=10, limitMs=215, locks=[]))
    result = exhaustive(job)
    check(job, result, [[0, 100], [110, 210]])
    damaged = [None, [[0, 99], [110, 210]], [[0, 101], [110, 210]],
               [[0, 101], [111, 211]], [[0, 100], [110, 211]],
               [[False, 100], [110, 210]]]
    for bad in damaged:
        try:
            check(job, result, bad)
        except ValueError:
            continue
        raise AssertionError(f"negative control passed: {bad}")
    return len(damaged)


def main():
    if sys.argv[1:] not in ([], ["--self-test"]):
        raise SystemExit("usage: python -B -I oracle.py [--self-test]")
    stats = Counter(seed=SEED, cases=CASES, rejected_controls=controls())
    jobs = list(samples())
    if len(sys.argv) == 1:
        run = subprocess.run(["node", "oracle_bridge.mjs"], cwd=Path(__file__).resolve().parent,
                             input=json.dumps(jobs), text=True, stdout=subprocess.PIPE,
                             timeout=60, check=True)
        answers = json.loads(run.stdout)
        if type(answers) is not list or len(answers) != len(jobs):
            raise ValueError("bridge response count mismatch")
    else:
        answers = None
    for index, job in enumerate(jobs):
        result = exhaustive(job)
        _, score, count = result
        stats["legal_schedules"] += count
        stats["feasible" if count else "infeasible"] += 1
        if score and score[0]:
            stats["requires_movement"] += 1
        if answers is not None:
            try:
                check(job, result, answers[index])
            except ValueError as error:
                raise AssertionError((index, job, answers[index], str(error))) from error
            stats["matched"] += 1
    if min(stats["feasible"], stats["infeasible"]) < 2000:
        raise AssertionError("insufficient class coverage")
    print(json.dumps(dict(stats), sort_keys=True))


if __name__ == "__main__":
    main()
