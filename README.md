# CueSlack

[Open the subtitle editor](https://loaff123.github.io/cueslack/) · [在线校时](https://loaff123.github.io/cueslack/)

The second cue needs 2,134 ms on screen. Moving its start earlier would collide with
the first cue. CueSlack moves both boundaries and checks the rest of the track before
exporting. On the six-cue example, a 332 ms shift allowance works. At 331 ms the
first two cues are short by 2 ms.

A local subtitle timing editor and CLI for **plain SRT and WebVTT**. Set a reading
rate, minimum duration, gap and maximum shift. Lock the cues that must stay in place.
For feasible jobs, it minimizes the largest timestamp change first, then the sum of
all absolute changes at that limit. When no schedule fits, it identifies a conflicting
span, reports the deficit and withholds export.

## Try it

Node.js 24.22.3. No npm install, API, media file or network access required.

```sh
node cli.mjs repair examples/night.vtt
```

Expect six changed cues, a peak shift of 332 ms and 1,492 ms total movement.
To save a file and independently replay the timing rules, choose a fresh output path.

```sh
node cli.mjs repair examples/night.vtt --out suggested.vtt
node cli.mjs check examples/night.vtt suggested.vtt
node cli.mjs repair examples/night.vtt --rules examples/locked.json
```

The last command intentionally exits 3. Locking cue 1 leaves a 164 ms deficit.
Increasing the limit from 15 to 17 characters per second makes this example feasible,
but requires editorial approval. The solver never relaxes it for you.

For the browser version, serve the project directory on loopback with
`python3 -m http.server 3000 --bind 127.0.0.1` and open
[the local editor](http://127.0.0.1:3000/). Lock cue 1, try the offered rate, then
reset. **Open track** loads a local UTF-8 file and resets rules and locks.
The timeline shows 24 cues per page. The blue row is the proposed schedule.
Use the lock buttons with Tab and Space. **Export** downloads the audited file.
The editor uses no analytics or external assets. Refreshing discards the session.

## Rules and file contract

Use a JSON object like [locked.json](examples/locked.json). All fields are optional
integers except the lock list. Keys must be unique. Times and movements are in ms.

| Key | Default | Accepted values |
|---|---:|---|
| cps | 15 | 1–100 graphemes per second |
| minMs | 800 | 1–60,000 |
| gapMs | 80 | 0–10,000 between consecutive cues |
| shiftMs | 500 | 0–60,000 per start and end |
| limitMs | last original end | 1–359,999,999 absolute clip end |
| locks | [] | one-based cue positions, independent of file IDs |

These are example settings. Count spaces, punctuation and extended graphemes,
replacing each internal line break with one space for counting only. Unicode
segmentation can vary between runtime versions. Every proposed interval must
overlap its original by at least 1 ms. The model cannot hear speech or detect
shot changes. A legal timeline can still be badly synchronized. Check every
suggestion in your video editor. Use a smaller shift limit when sync is critical.

- UTF-8, optional BOM, 1–20,000 cues in nondecreasing start order. **Both**
  input and normalized output must fit 2,000,000 bytes. Up to 4,096 UTF-16
  units per cue text and 256 per ID. Original overlaps are allowed.
- SRT requires numeric IDs and HH:MM:SS,mmm. WebVTT requires a bare WEBVTT
  header, optional IDs and HH:MM:SS.mmm or MM:SS.mmm. Hours range from 00 to 99.
  Output normalizes timestamp formatting, line endings and blank separators.
  Cue text, internal lines, IDs and order are retained. Use a single plain track.
- Unsupported features include rich tags, voice spans, entities, layout settings,
  styling, notes and metadata. Ambiguous whitespace-only lines are rejected.
  No translation, text splitting or simultaneous dialogue tracks.
- CLI exit 0 means success, 2 means invalid input, failed replay or I/O error,
  3 means infeasible. Existing outputs are refused. Use the same rules for
  `check` as for `repair`. Check verifies constraints and identity only.
  Change rows give one-based cue number, signed start and end deltas.
  Conflict indices count endpoints from zero, alternating start and end.

## Evidence

Eight public English tracks gave 24 timing trials. An immediate nearest-time repair
found 11 plans. Earliest placement and CueSlack each found 15. CueSlack improved
the movement score on all 15 compared with earliest placement. Nine trials remained
infeasible. These are timing results, with no human readability or sync study.
See [report and limitations](REPORT.md), [measurements](evidence/comparison.json)
and [acceptance gates](ACCEPTANCE.md).

```sh
node --test verify.mjs
python3 -B -I oracle.py
node benchmark.mjs
node benchmark.mjs --stress
python3 -B -I release.py CueSlack.zip
```

The Python oracle and packager use the standard library. The optional product test
needs Chromium on PATH and the packages in browser.lock. Run
`python3 -B browser.py build/screens` with a new output directory. To build the
standalone site run `python3 -B -I release.py --site build/cueslack`.

---

# CueSlack 字幕校时

示例的第二条字幕需要显示 2,134 毫秒。单独提前会碰到上一条。CueSlack 会检查整条时间轴，
先把所有起止点中最大的偏移量降到最低，再尽可能减少总移动量。这个例子允许移动 332 毫秒
就能排下，改为 331 毫秒时，前两条字幕合计还差 2 毫秒。

使用 Node.js 24.22.3，无需安装 npm 包。可离线运行。

```sh
node cli.mjs repair examples/night.vtt
node cli.mjs repair examples/river.srt --out river-new.srt
node cli.mjs check examples/river.srt river-new.srt
```

第一条命令会显示 6 条字幕发生调整，最大偏移 332 毫秒，起止点总移动 1,492 毫秒。
写入时请指定新文件。浏览器版可在解压目录运行
`python3 -m http.server 3000 --bind 127.0.0.1`，打开
[本地页面](http://127.0.0.1:3000/)，选择“简体中文”。试着锁定第一条字幕，
会看到 164 毫秒的缺口。可自行决定是否将读速上限调到每秒 17 字。无法满足时不会导出。

支持按起点排序的纯文本 UTF-8 SRT 和 WebVTT。原文件和规范化输出分别限 2 MB、
最多 20,000 条。保留编号、文本、内部换行和顺序。时间格式及空行会规范化。
不支持样式、说话人标签、定位设置或多轨对话。打开新文件会重置参数与锁定，刷新不保存。

默认每秒 15 个字素，含空格和标点。最短显示 800 毫秒，间隔 80 毫秒，每个时间点最多
移动 500 毫秒，片尾取原字幕的最晚结束时间。可用 `--rules examples/locked.json`
指定规则，锁定序号从 1 开始。复核时使用同一规则。退出码 2 表示输入、文件或复核错误，
3 表示无解。每条至少与原区间重叠 1 毫秒，仅靠这个条件无法保证音画同步。请在原片中复核。

8 条公开英文字幕轨共 24 组测试，逐条就近调整可排出 11 组，最早排入和全局优化均可排出
15 组，另有 9 组无解。全局法在这 15 组的时间移动指标上均优于最早排入法。没有进行
真人阅读实验。用 `node --test verify.mjs` 和 `python3 -B -I oracle.py` 可复跑核心验证。
