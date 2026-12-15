# Collab

Ask Claude to review a Codex diff or Codex to review a Claude diff. Read the findings before asking the original agent to make changes. See when multiple agents edit the same file.

![Collab](preview.png)

## What you see

Show Conflicts plus a count in the sidebar toolbar. Add a Peer review button in standalone mode. Use the current theme. The conflict popup is 540×360. The 610×490 review dialog shows project, target, reviewer, scope, a scrollable file list and an action footer. The result view keeps the report above the approval controls.

## How it behaves

List recent overlapping edits for local agents regardless of status. Warn on new overlaps and let a click focus the participant. Working and blocked agents must finish or get an answer before review. Idle and done agents may start review. Show progress, clear, ready, error and uncertain states. Require explicit approval before forwarding. Escape or Close leaves an active review running.

## Built from

Register herdr-collab once. The conflicts part with button=true owns scanning and completion notifications. The default popup lists files. The reviewButton and review parts open and render the dialog. Use nextCommand(), focused(), agents(), notify(), shared(), openOverlay() and agent.focus. Ruby reads transcript edit events, Git builds a snapshot, and hc runs an isolated reviewer CLI in the background and delivers approved requests.

## Watch out

For conflicts, use a 15-minute window and scan at most the last 4 MiB of each transcript. Missing data is not proof that the checkout is clear. Reject excessive lists, links, common secret files, binary data and patches above 120,000 bytes. For peer review, match the live process to its session and preselect recorded edits across the full transcript that still have Git changes. Leave other files unchecked. Exclude private filenames from bulk selection. Verify the original agent, turn, checkout and diff fingerprint before delivery. Never retry an uncertain send automatically.

## Done when

Run without Agent Desk. Verify the conflict list and peer command open. Mock both review directions. A changed diff, busy agent or repeated approval must block delivery. Closing a dialog must leave findings available until dismissal or approval.
