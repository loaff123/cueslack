# Bounded subtitle retiming

## Decision and prior work

A caption editor correcting a dense passage must decide which adjacent cues can give up
time. The [W3C WAI captioning guide](https://www.w3.org/WAI/media/av/captions/)
discusses synchronization and the work of correcting automatic captions.
[Aegisub's timing post-processor](https://aegisub.org/docs/latest/timing_post-processor/)
offers lead-in, lead-out, adjacent timing and keyframe operations. These remain useful
for shot-aware editing. CueSlack instead asks a small, testable question about an entire
ordered track. Can it meet explicit limits, and how far must the worst timestamp move?
We did not benchmark a vendor or validate the example reading limits with viewers.

## Model and architecture

The browser and CLI both use core.mjs. Parse plain timed blocks, count grapheme clusters
and compute required durations as the maximum of the minimum duration and the ceiling of
1000 times the count divided by the rate. audit.mjs independently checks inequalities
by multiplication and compares text, IDs and order after serializing and parsing again.
Both paths share the parser. Separate malformed-input tests cover that limitation.

Write x for the vector of alternating starts and ends. Adjacent differences must meet
the required durations and gaps. Intersect each timestamp window with the clip, lock
and overlap constraints. For overlap, cap each new start at old end minus 1 and floor
each new end at old start plus 1. This preserves at least one millisecond of intersection,
without guaranteeing perceptual sync.

Subtract the cumulative mandatory separations from x, the targets and all bounds.
The new variables must be nondecreasing. At each index the greatest lower bound so far
must be no larger than the current upper bound. This is necessary by monotonicity and
sufficient because the running maximum itself is feasible. A failed check names the two
endpoints and the positive deficit. This witnesses an impossible span, which need not
be the only conflict or the shortest one. Feasibility is monotonic in allowed shift.
Binary search finds the minimum integer radius. A failure at one millisecond less
certifies the peak. The optional rate suggestion uses a separate monotone search.

At that radius, propagate lower bounds forward and upper bounds backward. Both envelopes
are nondecreasing. Clip each target to its interval, which changes absolute loss only by
a constant for feasible outputs. Solve ordinary L1 isotonic regression on the clipped
targets. For a prefix ending at or below z, its value function is the running minimum
of the previous function plus the current absolute deviation, taken over final values
at most z. Adding absolute loss inserts two identical unit slope breaks. Taking the
running minimum flattens the positive slope by removing the greatest break. A max heap
tracks the remaining breaks. Its largest value is a leftmost prefix minimizer.
Backtrack by taking the lesser of that minimizer and the next assigned value. Clipping
the result to the monotone envelopes preserves order and cannot increase loss against
the clipped targets. Integer breakpoints give exact integer timestamps. Ties can have
multiple optimal layouts. Time after counting is O(n log n + n log(1 + shiftMs)),
with O(n) auxiliary space. The UI pages the display only, never the solve.

## Public timing trials

Source measurements come from [Web Accessibility Perspectives](https://www.w3.org/WAI/perspective-videos/)
by the W3C Web Accessibility Initiative, © World Wide Web Consortium. See
[WAI use terms](https://www.w3.org/WAI/about/using-wai-material/) and
[WebVTT](https://w3c.github.io/webvtt/). Measured 2026-12-27 AEDT. No videos, caption
text or audio are bundled. The original Night crossing and river examples are separate.
Each numeric record is the start, end and grapheme count. The comparison uses generated
plain strings of those lengths, preserving the timing problem. For direct I/O verification
the unmodified public captions track was also repaired and replayed locally at 15,
yielding 7 changed cues, 134 ms peak and 766 ms total.

To remeasure, put the English standard VTT files in a separate folder using the keys
below as filenames with .vtt appended. The source URL is
`https://www.w3.org/WAI/wai-videos/perspectives/en/perspectives_KEY.en.vtt`.
Use the URL suffix text-to-speech for speech and speech-recognition for voice.
Run `node measure.mjs FOLDER` and compare the JSON with examples/measurements.json.
From the root run `node check-tracks.mjs FOLDER` to repeat the global solve
on the original text and reparse each feasible output in memory. This check
matched all 24 numerical trials. Source tracks may change. The eight included keys are captions, contrast, controls,
customizable, keyboard, layout, notifications and understandable. Speech and voice
were excluded because they use speaker markup. Coverage is limited to 89 cues from
one English series.

For each included track use 12, 15 and 18 graphemes/s, 800 ms minimum, 80 ms gap,
500 ms shift, no locks, and the latest original end. Both controls use the same
allowed windows, durations and replay. Local picks the nearest legal start given
the previous end, reserving enough time for this cue alone, then the nearest end.
Earliest takes the earliest legal pair. That forward pass is already complete for
feasibility. The benefit over it is lower movement.

| Strategy | Valid trials of 24 | Sum of peak shifts on 15 jointly feasible trials | Sum of absolute changes |
|---|---:|---:|---:|
| Local | 11 | unavailable on 4 | unavailable on 4 |
| Earliest | 15 | 7,500 ms | 140,759 ms |
| Global | 15 | 3,004 ms | 23,399 ms |

Global beat local on 11 common successes by the ordered score and beat earliest
on all 15. At 15, local failed on contrast, keyboard, notifications and understandable
despite feasible solutions. Layout still failed globally at 15. Every track failed at
12. No claim about all subtitles follows from these examples. See evidence/comparison.json.

## Runtime, checks and limits

The synthetic load alternates 12 and 22 ASCII characters, with cues starting every
1,500 ms and lasting 1,000 ms. Node 24.22.3 with ICU 78.3 on Linux x86-64, AMD EPYC
9V74, one logical CPU via `taskset -c 0 node benchmark.mjs --stress` on this host.
Five trials rotate solver order in one process. Times include model construction and
counting, excluding direct replay, file I/O and rendering. The process peak includes
all three strategies and replay. See evidence/stress.json for samples.

| 10,000 cues | Median ms | Peak movement ms | Total movement ms |
|---|---:|---:|---:|
| Local | 7.667 | 467 | 2,570,000 |
| Earliest | 9.870 | 500 | 7,430,000 |
| Global | 24.134 | 234 | 2,335,000 |

Peak process RSS was 109,812 KiB. The exact method cost more CPU on this workload.
JIT compilation and garbage collection affect the spread. Printable ASCII takes a
fast counting path. Complex Unicode, large files and slower devices can cost more.
The browser runs locally on its main thread and may pause while recalculating.

The independent Python oracle used seed 648093, 6,000 small cases and 15,724,844
legal schedules. It matched both objectives or infeasibility on all cases, including
2,536 feasible ones. It rejected six false results. The checked-in damaged example
shortens cue 2 by one millisecond. The CLI detects the violation. Review also found
ambiguous blank lines and duplicate rule keys, now rejected. Browser tests cover four
Chromium viewports, keyboard operation, labelled controls, invalid imports, conflict
navigation, bilingual display, same-origin requests, and byte-for-byte export.
Phone viewports are simulated. Screen readers, other engines and hardware phones
were not tested. This work measures timing constraints, not caption quality.

On 2026-12-27 AEDT, the [live deployment](https://loaff123.github.io/cueslack/)
passed all four browser checks against the local files, including SRT and VTT downloads.
Run `python3 -B browser.py build/live --live` to compare the current deployment with
this checkout. The recorded performance sample is one run. On a clean extraction
the same five-run global median was 62.021 ms and process peak RSS was 107,060 KiB.
Both observations met the gates.

## Rights and dependencies

Original application, test code and sample dialogue. No additional redistribution
license is granted for the project. Referenced tools and standards retain their own
terms. Node.js (MIT and third-party notices), CPython (PSF), optional Playwright
(Apache-2.0) and Chromium (BSD and component licenses) are external prerequisites.
No runtime libraries, fonts or media files are redistributed.
