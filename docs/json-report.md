# JSON report field reference

`caelo <path> --json` prints one JSON object for the free scan and nothing
else. This page explains the fields a CI script needs most: `status`,
`coverage`, `truncated`, `counts`, `score` and `grade`.

Field definitions below were derived from `lib/report.js`, `lib/scan.js` and
`bin/caelo.js` at revision `4557ba0929bc9d0dd861569f85ac5dc643c94831`.

## Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `schemaVersion` | number | Report schema version. Currently `1`. |
| `caelo` | string | Caelo version that produced the report. |
| `status` | string | `completed` when coverage had no gaps, `partial` when it did. |
| `coverage` | object | Coverage detail. See below. |
| `target` | string | Absolute path of the folder that was scanned. |
| `examined` | number | Files read and checked. |
| `skipped` | number | Files not read, for example binary files, excluded folders, oversized files and unreadable files. |
| `truncated` | boolean | `true` when `coverage.gaps` is not empty, so results are partial. |
| `score` | number or `null` | Score from 0 to 100, or `null` when no score can be backed. See below. |
| `grade` | string or `null` | Grade label for `score`, or `null` when `score` is `null`. |
| `counts` | object | Finding counts by severity: `critical`, `high`, `medium`, `low`. |
| `findings` | array | One object per finding. |
| `notes` | array | Plain text notes about the scanned project. May be empty. |

Each finding has `file`, `line`, `ruleId`, `title`, `severity`, a redacted
`value`, `why`, `fix` and `confidence` (`confirmed` or `needs_review`).
A finding can also carry `occurrences` when one browser-exposed variable
name is used in several files. Findings with severity `info` appear in
`findings` but are not included in `counts` and do not affect `score`.

## status, coverage and truncated

`status` is `completed` only when the scan covered everything it set out to
check. Any coverage gap makes `status` `partial` and `truncated` `true`.

`coverage` has two fields:

- `coverage.gaps`: an object mapping a gap reason to how many times it
  happened. It is empty (`{}`) on a completed scan. Reasons at the revision
  above include `directory_limit`, `directory_read`, `entry_limit`,
  `file_limit`, `file_read`, `file_size`, `project_bytes_limit`,
  `time_limit`, `candidate_rule_error` and `accounting_rule_error`.
  Treat any reason you do not recognise as a gap all the same.
- `coverage.projectBytes`: total size in bytes of the project files the
  scan accounted for.

A partial report still lists the findings from the files that were read,
but files behind a gap were not checked, so more findings may exist.

## counts, score and grade

`counts` always has all four severity keys, with `0` when there are no
findings of that severity.

`score` starts at 100 and subtracts a penalty per counted finding:
25 for `critical`, 12 for `high`, 5 for `medium` and 2 for `low`.
The score never goes below 0.

`score` and `grade` are `null` when Caelo cannot back a grade:

- the scan is partial (`status` is `partial`, or `truncated` is `true`), or
- no readable text files were examined (`examined` is `0`).

In CI, check `status` before trusting `score`. A `null` score means
"not graded", not "perfect" and not "zero".

When a grade is present it follows the score:

| Score | Grade |
| --- | --- |
| 90 to 100 | `Solid` |
| 70 to 89 | `Needs work` |
| 40 to 69 | `At risk` |
| 0 to 39 | `Critical` |

## Exit codes

The exit code follows the report, with critical findings taking precedence:

- `1`: at least one `critical` finding, even if the scan was also partial.
- `2`: partial coverage with no critical finding, or an internal error.
  An internal error prints a message to stderr instead of a JSON report,
  so exit `2` with no JSON on stdout means the scan did not produce a
  report at all.
- `0`: completed scan with no critical finding.
- `64`: bad usage, for example a missing path or an unknown option.
  No report is printed.

## Examples

Both examples are synthetic and shortened. Paths, versions and finding
text are made up; the field names, types and value rules match the schema.

Example of a completed report with one high finding. The score is
100 minus 12, so 88, and the grade is `Needs work`:

```json
{
  "schemaVersion": 1,
  "caelo": "0.0.0-example",
  "status": "completed",
  "coverage": { "gaps": {}, "projectBytes": 12345 },
  "target": "/example/my-app",
  "examined": 42,
  "skipped": 3,
  "truncated": false,
  "score": 88,
  "grade": "Needs work",
  "counts": { "critical": 0, "high": 1, "medium": 0, "low": 0 },
  "findings": [
    {
      "file": "src/example.js",
      "line": 10,
      "ruleId": "example.rule",
      "title": "Example finding title",
      "severity": "high",
      "value": "redacted",
      "why": "Example explanation.",
      "fix": "Example fix.",
      "confidence": "confirmed"
    }
  ],
  "notes": []
}
```

Example of an incomplete report. One oversized file was not read, so the
status is `partial`, `truncated` is `true`, and `score` and `grade` are
`null` even though no findings were recorded:

```json
{
  "schemaVersion": 1,
  "caelo": "0.0.0-example",
  "status": "partial",
  "coverage": { "gaps": { "file_size": 1 }, "projectBytes": 12345 },
  "target": "/example/my-app",
  "examined": 41,
  "skipped": 4,
  "truncated": true,
  "score": null,
  "grade": null,
  "counts": { "critical": 0, "high": 0, "medium": 0, "low": 0 },
  "findings": [],
  "notes": []
}
```

## Reading a report safely

A completed report with no findings is not proof that an app is secure.
Caelo matches known leak patterns in files; it does not run your app, and
whole classes of problems are outside what a file scan can see.

Before sharing a report, review it first. `target` and finding `file`
paths reveal your folder layout, and finding titles, notes and redacted
values can still describe your project in detail. Share the counts and
status when that is all the reader needs.
