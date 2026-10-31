# Workspace chat Step 1b-i

Implemented the chat core only: organization/channel/DM/Space rail, public/private channel creation, grouped safe-markdown messages, day/unread boundaries, earlier paging, reactions, own-message edits/deletion, mention candidates, optimistic sends and retry, typing, read markers and unread counts. The existing Space screens remain intact. Mobile starts on the rail and opens a full-screen conversation within the existing app shell.

Security unchanged: UI calls existing authenticated chat functions; no migrations, grants, policies or privileged writes were added. One mounted private per-user body-free notice subscription refreshes authorized queries and cleans up on unmount; periodic refresh backs up notices. Presence is read through authorized functions, not client-published presence.

Verification on 2026-10-31:
- Full suite: 377 passed, 5 pre-existing skipped, including live chat access/security test and 16 new URL/rendering/grouping/unread/mention tests.
- Automatic strict typecheck and preview build: clean.
- Signed-in browser at 1280 and 390 pixels: send, react, edit, delete passed; mobile back to rail passed; no horizontal overflow or page errors. Browser test messages and live-suite fixtures cleaned.
- NOT RUN: published environment, multi-browser live notice delivery, new-channel creation browser flow, paging with >50 messages, failed-send retry interaction, and five existing skipped tests.
- Deferred by request: threads, file upload UI, pins/saved, DM picker, search and members sheet; no task features added.