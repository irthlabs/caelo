# Caelo Passport

A Passport is a signed file of what Caelo observed in a project. Use one when you hand over an app, compare releases or review a repair. The scan runs on your computer and nothing is uploaded. No account is needed. Creating a record also writes a private signing key and a history outside the project.

Run these from the parent of the project. Every export needs a new filename outside the project.

```sh
npx caelo passport ./app --project "Example Shop" --release v1 --out ./first.json
npx caelo passport ./app --release v2 --full-history --out ./second.json
npx caelo passport verify ./second.json
npx caelo passport verify ./second.json --fingerprint <trusted-sha256-hex>
npx caelo passport month ./second.json --month 2026-12
npx caelo passport export ./app --out ./recovered.json
```

- The first project label is remembered. Labels and counts are shared, so keep client names and other sensitive details out.
- An export holds the latest observation only. `--full-history` shares up to 120 saved observations and the measurements attached to them.
- Without `--out`, a new scan prints the signed JSON.
- Exit 1 means critical findings, 2 means incomplete coverage, an empty folder or a failed check, and 64 means the command was not understood. An incomplete or empty scan has no score.

## Check a file that someone sent you

Ask the sender for the fingerprint in another way, for example by phone, and pass it with `--fingerprint`. Without it, the check shows only that the file was not changed after it was signed. Anyone can make a key and choose which records to share. A signature cannot prove who ran the scan, that the record is complete or that the app is secure.

You can also open files in the [Passport viewer](https://caelo.sh/passport). It checks them in your browser.

## Attach evidence

```sh
npx caelo --fix ./app --apply --receipt ./repair.json
npx caelo passport ./app --release repaired --repair ./repair.json --out ./after.json
npx caelo guard ci ./app --base ./base --evidence ./guard.json
npx caelo passport ./app --guard ./guard.json --out ./reviewed.json
```

The first command changes files and needs Quick Fix. Preview it with `npx caelo --fix ./app`. Guard needs its own plan: see [Guard in CI](guard-ci.md). Attach evidence only for the same project and release, because Caelo cannot check that for you. `--economics` takes a cost report for two periods that do not overlap. No savings are guessed from a scan.

## Private notes and recovery

```sh
npx caelo passport history ./app
npx caelo passport review ./app --rule <current-rule-id> --decision review --until YYYY-MM-DD
```

A decision (`review`, `fix` or `accept`, with a UTC date) is a note for you. It never hides a finding. Keys and history are in `%LOCALAPPDATA%\caelo\passports` on Windows and `~/.local/state/caelo/passports` elsewhere. Keep that folder private and out of source control. Copying a project or moving it to another disk can start a new identity, and a lost signing key cannot be recovered from a shared file.

`npx caelo passport benchmark <file> ...` compares at least five distinct projects on your computer. It uploads nothing, and it is not an industry ranking.
