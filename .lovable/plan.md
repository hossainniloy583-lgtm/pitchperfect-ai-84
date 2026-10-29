# Workspace chat — Step 1a

Add the chat data model, authenticated server operations, private file storage and database-enforced access rules without changing UI or tasks.

- Preserve existing organizations, spaces, invitations and workspace permissions.
- Enforce public/private/DM visibility, guest client-space boundaries, canonical DMs, membership, moderation, archived-channel locks, mentions and rate limits in database functions.
- Add paginated messages, threads, reactions, pins, private saves, scoped search and validated signed file access.
- Enable row-secured message/reaction/member change subscriptions. Implement private typing/presence authorization only within the platform's supported security boundaries; document any limitation rather than enable insecure rooms.
- Test pure rules and live database access/isolation, run the full suite, inspect automatic type/build checks, remove fixtures and document exact policies.

## Technical details
Use authenticated TanStack server functions, existing workspace helpers and rate limiter, additive migrations, explicit SELECT/service-role grants and private storage. No client write grants on chat tables. Agent/system posting is not exposed to users.