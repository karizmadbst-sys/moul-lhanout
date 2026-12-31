# Security Spec — `/rooms/{roomCode}` Signaling

## Data Invariants
1. Every document ID (`roomCode`) matches `^[1-9][0-9]{5}$` (exact 6-digit numeric code, 100000–999999).
2. No client can `list` or scrape rooms (`allow list: if false`).
3. Only the required keys plus optional `answer`/`guestName` are allowed; zero shadow fields.
4. `status` transitions strictly `waiting -> joined -> closed` or `waiting -> closed`. Once `closed`, no further updates are permitted.
5. `createdAt`, `hostName`, `hostToken`, and `offer` are immutable after creation; timestamps must equal `request.time`.
6. No PII (email, phone number, address, password) is stored in Firestore.
7. Room documents cannot be deleted from clients (`allow delete: if false`).

## Dirty Dozen Test Payloads (Expected: PERMISSION_DENIED)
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
