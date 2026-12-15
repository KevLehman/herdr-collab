# Changelog

## Unreleased

- Review agent questions in **Question approvals** or directly under the requesting agent in Agent Desk. A decision applies once, to one preview.

- Collab bundles its agent skill. Use the first-run notification or **Set up agent skill** in Herdr to install it for Codex or Claude Code.
- Reviewers can ask one question about a selected file. You decide whether to ask the original agent, share its reply and request fixes.
- Peer review shows each finding with its location, impact and suggested fix. Invalid replies and findings outside the selection cannot be approved. Older reports remain readable.
- A finished review waits for concurrent actions to finish before saving its result.
- Peer review opens on the current session’s changed files. Search by path, select matching files or expand to the whole checkout.
- Refresh keeps file choices. Common private filenames are disabled. Interrupted reviews offer a way back after ten minutes.
- Conflicts reuses recent results, shows agent status and supports manual refresh.

## 0.1.0 · Local preview

- **Conflicts** groups overlapping edits from the last 15 minutes. Click a participant to focus it. Missing edit data is reported separately.
- Select a local agent and open **Peer review**. Choose uncommitted changes or the latest commit. Check the file list carefully in a shared checkout. New files start unchecked.
- Start the review to send the selected diff to the other provider. You can close the dialog while it runs. Reopen it on the same agent to inspect the result.
- **Approve & request fixes** sends a request to the original agent. Dismiss discards the result. The mod never forwards findings automatically. Agent Desk adds right-click and details-panel access.
