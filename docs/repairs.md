# Preview and apply repairs

```sh
caelo fix                               # review all repairs, then approve once
caelo fix ./my-app                      # review another project
caelo undo                              # restore the last repair
caelo undo --keep-edits                 # keep files you edited after the repair

# Advanced selection and scripts
npx caelo --fix .                        # preview: numbered changes, diffs, what stays with you
npx caelo --fix . --apply                # apply the safe changes
npx caelo --fix . --apply --include 2,5  # also apply the review changes you name
npx caelo --fix . --undo                 # put the files of the last apply back
npx caelo --fix . --undo --keep-edits    # the same, but keep the files you edited since
```

After installing Caelo, run `caelo fix` from your project root. With no global install, use `npx caelo fix`. Read the masked changes, then type `apply` to approve every supported
edit shown, including changes that can affect app behavior. Press Enter to stop. A signed-in terminal checks for
your Quick Fix purchase after approval. Otherwise paste the activation code when prompted. No purchase happens in the CLI.
Caelo reports remaining findings, manual steps and any edits that need another preview.

The short commands also accept a project path. JSON output and redirected input or output keep previews read-only.
The older `caelo --fix <path>` remains a read-only preview. `caelo --fix` without a path retains its interactive approval.
Use `caelo ./fix` or `caelo ./undo` to scan folders named after these commands. In scripts, an existing folder named
`fix` or `undo` also wins for a bare name or that name with `--json`. For scripts, review
`caelo --fix . --json`, then pass its `id` to `caelo --fix . --apply --all <id>` with the activation code on standard
input. The ID selects the reviewed plan. A changed plan requires a fresh preview.

The preview and `caelo undo` are free. `--apply` needs one Quick Fix purchase for the plan: the preview prints a
`caelo.sh/fix#...` link for it, and one purchase covers every change in that plan for that project, over any number of
applies. You can also make the previewed changes yourself and rescan. Add `--json` for a machine-readable plan.

- **Safe** changes only add an ignore rule for an env file that git does not track. A deploy that uploads the folder may
  stop sending that file, so set its variables in the host's settings. **Review** changes can alter how the app behaves,
  so approve them by number or as part of the whole plan. **Manual** items are steps that no edit can do.
- A key in your code is always a manual item. Caelo says how to revoke it and where to read the new one, and does not move
  it, because it cannot prove what else in your app reads the environment.
- A preview shows the file, the line number and the changed lines, and no other line of your files. Values from your
  project are masked in the changed lines too. `--json` has every detail.
- An apply is all or nothing. Caelo checks that the files are unchanged, saves the originals, writes, and rescans. If a
  finding is still there, a new one appears or the scan is incomplete, it puts every file back.
- **No longer detected is not the same as fixed.** A rescan looks for known patterns. It cannot tell whether a limit is
  used by your routes or whether an SQL rule was run on your live database.
- `--undo` covers the last apply. When the attack checks included with Quick Fix ran after your repairs, a second `--undo`
  puts those repairs back too. If you edited one of its files since, for example to put a new key in `.env`, it changes
  nothing and names the file. With `--keep-edits` it keeps your version, puts the other files back, saves the originals
  of the edited files in Caelo's private folder and prints where. Those copies can hold secrets: delete them after use.
- If an apply or undo is interrupted, the next apply or `--undo` first puts the files back. A preview asks you to do so.
  Do this before you copy the folder or move it to another disk: in the new place Caelo does not know about it.
- An activation code covers every change of the plan it was bought for, in any order and over several applies, also after an undo,
  and never a change that came later. In a terminal, `caelo fix` applies what you bought, leaves later changes out and
  lists them. Bought changes keep their numbers. New lines in `.env`, an existing
  `.env.example` and other line endings are fine. If you edited the lines of a bought change, or the file both above and
  below it, Caelo refuses instead of guessing, and says what you can do.
- An activation code is for one project folder on one computer. You can rename the folder or move it on the same disk. A copy, a new
  clone or a folder moved to another disk is another folder, even at the same path. New plans also identify
  the local Git checkout. Replacing its `.git` directory or worktree marker requires a new plan. Normal commits
  and branch switches keep that identity. Caelo still checks the exact edits before applying them.
- In a terminal signed in with `caelo login`, Caelo fetches the activation code from caelo.sh and sends only plan identifiers.
- Caelo's private folder is `%LOCALAPPDATA%\caelo\quick-fixes` on Windows and `~/.local/state/caelo/quick-fixes` elsewhere. It
  keeps the original and new bytes of the last apply, which can contain secrets, until you undo it or apply again. It also
  keeps masked findings, salted hashes of the keys found, and the changes of a plan that can be bought, all without raw
  secrets. Plans are deleted after 90 days, except one whose activation code you used. Use an activation code within 90 days of the preview.
  Nothing from this folder is sent.
- Caelo never runs your code, so run your own tests after a change.
- A key that was exposed stays exposed until you revoke it at its provider.

## Fix an untracked .env

A complete scan may confirm that an untracked `.env` contains a secret-looking value. From the Git repository root, preview the exact line that would protect that file:

```sh
npx caelo --preview-fix .
# Choose a specific finding when the repository has several .env files.
npx caelo --preview-fix . --file packages/api/.env
```

The preview and apply commands require an installed Git executable. Use the host CLI for a writable project and persistent private plan storage.

You can add the previewed rule yourself and rerun `npx caelo .` for free. Quick Fix costs US$39 before tax for every change in one repair plan for one project. The legacy preview below covers one .gitignore rule. Use `caelo --fix .` to preview a full repair plan. An eligible preview creates a private plan on this computer. The checkout link contains a random-salted plan identifier in its URL fragment. Your repository path, filenames, scan results and file contents stay on your computer. Keep the plan and use the same project and computer when redeeming your activation code.

After payment, run `npx caelo --apply-fix .` and paste the activation code when prompted. In a terminal signed in with `caelo login`, Caelo fetches the activation code for you from caelo.sh, sending only the plan identifier. You can also pipe the activation code to standard input. Caelo verifies the signature and the previewed inputs, appends the exact rule, checks it with Git and rescans. It preserves the contents of the `.env`. Rotate any credentials that may have been exposed before you added the rule. The free report continues to show the remaining findings and their recommended fixes.
