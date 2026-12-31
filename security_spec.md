# Security Spec — `/rooms/{roomCode}` Signaling & Cross-Network Relay

## Data Invariants
1. Every document ID (`roomCode`) matches `^[1-9][0-9]{5}$` (exact 6-digit numeric code, 100000–999999).
2. No client can `list` or scrape rooms (`allow list: if false`).
3. Only the required keys plus optional `answer`/`guestName` are allowed on `/rooms/{roomCode}`; zero shadow fields.
4. `status` transitions strictly `waiting -> joined -> closed` or `waiting -> closed`. Once `closed`, no further updates are permitted and relay access is revoked synchronously.
5. `createdAt`, `hostName`, `hostToken`, and `offer` are immutable after creation; timestamps must equal `request.time`.
6. No PII (email, phone number, address, password) is stored in Firestore.
7. Room documents and relay messages cannot be deleted from clients (`allow delete: if false`).
8. Every relay message under `/rooms/{roomCode}/relay/{msgId}` requires an existing non-closed parent room (`isOpenRoom`), a hardened `msgId` (`^[a-zA-Z0-9_\-]{1,48}$`), strict keys `['from', 'seq', 'payload', 'createdAt']`, `from in ['h', 'g']`, integer `seq` in `1..1000000`, JSON string `payload` in `2..16000` chars, and `createdAt == request.time`. Relay messages are immutable (`allow update: if false`).

## Negative Test Payloads (Expected: PERMISSION_DENIED)
1. `list /rooms` — collection enumeration denied.
2. `create /rooms/abc` — non-numeric/short room code.
3. `create /rooms/012345` — leading zero invalid code.
4. `create /rooms/123456` with extra shadow field `{ isAdmin: true }`.
5. `create /rooms/123456` with `status: "joined"` (state shortcut).
6. `create /rooms/123456` with pre-filled `answer`.
7. `create /rooms/123456` with client-forged `createdAt` (`!= request.time`).
8. `create /rooms/123456` with 20KB `offer` string (> 12000 chars).
9. `update /rooms/123456` changing `offer` or `hostName` (immutable field hijack).
10. `update /rooms/123456` joining a room whose status is already `joined`.
11. `update /rooms/123456` when `status == "closed"` (terminal state unlock).
12. `delete /rooms/123456` — hard delete forbidden.
13. `create /rooms/123456/relay/m1` when room does not exist or `status == "closed"`.
14. `create /rooms/123456/relay/m1` with `from: "admin"` or `payload` > 16000 chars or forged `createdAt`.
15. `update /rooms/123456/relay/m1` — immutable relay log.
