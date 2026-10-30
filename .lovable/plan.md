# Workspace chat — Step 1b

Build the Workspace conversation UI, preserving existing Tasks, Docs, Members and Activity inside a Space tab. No new tasks, agents or security changes.

- Add the organization/channel/DM/space rail, channel conversations, threads, members, pinned/saved panels and existing invite dialog.
- Add safe markdown, mentions, reactions, edit/delete, optimistic send/retry, cursor history, signed file previews/uploads, channel and DM dialogs and message search.
- Connect existing body-free realtime notices, read counts and authorized typing/presence; provide mobile full-screen navigation and keyboard controls.
- Add renderer and conversation helper tests, run the full suite, inspect automatic type/build results, and verify signed-in desktop/mobile flows. Remove test fixtures and document remaining limitations.

## Technical boundaries
Use existing authenticated chat functions and authorized RPCs only. The current notice contains no channel ID, so invalidate the visible chat queries and rail on each notice. Existing contracts may not expose persistent availability status, notification settings, last-read timestamps or a jump-to-message fetch; unsupported controls will not pretend to save changes. Document any such gaps without changing database security.