# Changelog

## Unreleased

- Peer review opens on the current session’s changed files. Search by path, select matching files or expand to the whole checkout.
- Refresh keeps file choices. Common private filenames are disabled. Interrupted reviews offer a way back after ten minutes.
- Conflicts reuses recent results, shows agent status and supports manual refresh.

## 0.1.0 · Local preview

- **Conflicts** groups overlapping edits from the last 15 minutes. Click a participant to focus it. Missing edit data is reported separately.
- Select a local agent and open **Peer review**. Choose uncommitted changes or the latest commit. Check the file list carefully in a shared checkout. New files start unchecked.
- Start the review to send the selected diff to the other provider. You can close the dialog while it runs. Reopen it on the same agent to inspect the result.
- **Approve & request fixes** sends a request to the original agent. Dismiss discards the result. The mod never forwards findings automatically. Agent Desk adds right-click and details-panel access.
