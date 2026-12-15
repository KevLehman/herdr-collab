# Collab for Herdr

Ask Claude to review a Codex diff or Codex to review a Claude diff. Read the findings before asking the original agent to make changes. See when multiple agents edit the same file.

![Selecting files for a peer review and approving the resulting findings](demo.gif)

*Herdr previews use fictional data. [View a still image](preview.png).*

## Install

Open Herdr once to create its default layout. Use Node.js 22 and the macOS system Ruby. Use a Git checkout with a commit. Both Codex and Claude Code must be installed, signed in and visible on the Core worker’s PATH. The receiving agent must be idle or done.

From this repository, run

```sh
node install.mjs
herdr-app check "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-collab"
```

Select **collab** in Herdr if this is your first mod. When you install another of these three mods, select the combined layout printed by the installer. Agent Desk, Sessions and Collab work independently. The installer adds one mod and a separate layout based on the stock main layout. It leaves your current layout, keys and existing files alone.

## Use Collab

- **Conflicts** groups overlapping edits from the last 15 minutes. Click a participant to focus it. Missing edit data is reported separately.
- Open **Peer review** on a local Codex or Claude agent. **This session** preselects its recorded edits that still have Git changes, including new files. **All changes** shows the rest of the checkout. If no session edits match, choose files manually. **Last commit** reviews the most recent commit.
- Filter by name or path. **Select matches** and **Clear matches** only affect the filtered rows. Refresh keeps your choices by path. The count includes checked files outside the filter.
- Start the review to send the selected diff to the other provider. You can close the dialog while it runs. Reopen it on the same agent to inspect the result.
- If the reviewer needs context, **Ask** sends one question to the original agent. Read its answer or paste a reply if needed. **Share & continue** sends the clarification and selected patch back for one more review. Each step can consume quota.
- **Approve & request fixes** sends a request to the original agent. Dismiss discards the result. The mod never forwards findings automatically. Agent Desk adds right-click and details-panel access.

[See the peer review diagram, exact prompts and example reply.](PEER-REVIEW.md)

## Ask another agent

Collab bundles the [herdr-collab skill](mods/herdr-collab/skills/herdr-collab/SKILL.md). When its sidebar first loads, Herdr offers setup for providers missing the skill. Click the notification or open **Set up agent skill** in the command palette. Choose **Install** for Codex, Claude Code or both. Start a new agent session. You can also ask directly, for example “Ask the settings agent whether an empty file should use defaults.”

Setup copies the skill into the selected provider’s user skills directory. It respects `CODEX_HOME` and `CLAUDE_CONFIG_DIR` when set to absolute paths. Existing copies and links stay untouched. Provider copies remain installed when you remove or upgrade the mod. To update a copy, move the old skill folder aside and run setup again.

While coding, an agent can propose asking a peer when the checkout leaves a decision unresolved or an assumption could break another agent’s work. It looks for available agents in the same Git checkout and can match recent edits to the files in question. Only matching filenames from the last 15 minutes are returned. Missing edit records are inconclusive. Routine changes with clear local evidence should proceed without a lookup.

Open **Question approvals** in the command palette or **Review question** under the requesting agent in Agent Desk. Inspect the recipient and question, then choose **Approve & send** or **Decline**. The waiting caller checks both agents and their turns before sending. If the caller exits, approval cannot send anything. A preview expires after ten minutes. The queue stores pending text in a local, owner-only file under the mod’s data folder. Requests are removed when the caller finishes waiting. Interrupted entries expire and are pruned on the next write.

The skill still accepts prior chat approval for the exact recipient and question. The queue coordinates local clients. A process with shell access can use Core or write a decision directly.

A direct question sends no diff. The receiving agent uses its existing context and is asked to omit sensitive data. Both agents may use provider quota. Collab returns only a matching tagged reply from the receiving agent’s transcript. If the answer is missing or delivery is uncertain, check that tab before asking again.

## Data and permissions

The conflict scan reads local Core state and recent transcript edits. Peer review checks the matched session’s full local transcript for Codex patches and Claude file edits. Shell commands and unrecorded edits can be missed. If multiple agents touched a file, review includes the entire current diff for that file. **Starting a review sends the selected patch to the other provider through its CLI** and can consume quota. The reviewer receives the diff in a temporary directory. Check selected files for private data. Filename checks cannot identify every secret. Local job state includes file paths, the report and any question and answer. Dismiss the review to clear that record.

Approval is a separate action. It rechecks the agent, turn and selected diff, then sends a request through Core. The original agent keeps its normal permissions. An uncertain delivery is never retried automatically. Inspect the agent before starting another request.

## Remove or update

Switch to another layout. Move `mods/herdr-collab` and the layout files generated for it outside the Herdr home. Keep `data/herdr-collab` if you want the local cache. Reinstall to update. The installer stops if the mod or target layout already exists.

## Check a checkout

```sh
node --test install.test.mjs mods/herdr-collab/*/*.test.mjs
for file in mods/herdr-collab/*/*.test.rb; do /usr/bin/ruby "$file" || exit 1; done
herdr-app check "$PWD/mods/herdr-collab"
```

Tested on macOS with Herdr 0.1.21 and Core 0.1.23. See the [build recipe](RECIPE.md) and [source notes](NOTICE.md).
