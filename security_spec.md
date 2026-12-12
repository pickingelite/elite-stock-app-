# Firestore Security Specification

## 1. Data Invariants
1. **Private Access & Identity Isolation**: Public self-registration for Owner/cloud profiles is prohibited; only the bootstrapped Owner (`pickingelite@gmail.com`) or verified co-owners listed in `/ownerInvites/{inviteId}` (`isActive == true`) may acquire `"owner"` privileges in `/users/{uid}`. Anonymous Auth or PIN devices (`request.auth != null`) cannot read `/users/{uid}`, `/users/{uid}/private`, or `/ownerInvites`, and can never self-assign `"owner"` in `/users/{uid}`.
2. **PII Isolation**: User email addresses reside exclusively in `/users/{userId}/private/{docId}`, and invite emails reside in `/ownerInvites/{inviteId}` readable only by verified Owners (plus single-doc lookup strictly for the verified invitee's own email).
3. **Counter Anti-Tampering & Team Accountability**: Any Firebase-authenticated device (`request.auth != null`, including Anonymous Auth for Secret Code and Username+PIN logins) can read sessions (`status in ['active', 'archived']`) and create/update counted items in active sessions (`status == 'active'`) with `deviceUid == request.auth.uid` (without requiring `email_verified`). Non-creator counter devices can update only active session items where either they counted the item (`existing().deviceUid == request.auth.uid`) or they are strictly incrementing quantity on a scanned SKU (`incoming().quantity >= existing().quantity`), and can NEVER delete items in sessions they did not create or alter archived sessions (`status == 'archived'`) created by others.
4. **Catalog & Team Roster Integrity**: Authenticated devices (`request.auth != null`) can read `/teamAccounts`, `/categories`, and `/catalogItems`, create/update `/catalogItems` (`updatedByUid == request.auth.uid`) and `/categories`, and create sessions (`ownerId == request.auth.uid`) without requiring `email_verified`.
5. **Temporal & Structural Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all strings enforce explicit size limits, and `createdAt` / `updatedAt` enforce `request.time`.

## 2. The Dirty Dozen Adversarial Payloads
1. Unauthenticated (`request.auth == null`) read or write on `/sessions/{sessionId}` -> `PERMISSION_DENIED`.
2. Anonymous device or unverified user attempting to write `/users/{uid}` or read `/users/{otherUid}/private/info` -> `PERMISSION_DENIED`.
3. Counter attempting to create `/users/{uid}` with `role: "owner"` -> `PERMISSION_DENIED`.
4. Counter attempting to update `/users/{uid}` changing `role` or `isActive` -> `PERMISSION_DENIED`.
5. Non-owner reading `/ownerInvites` list or another user's `/users/{otherUid}/private/info` -> `PERMISSION_DENIED`.
6. Counter or non-creator device attempting to delete `/sessions/{sessionId}/items/{itemId}` in another owner's session -> `PERMISSION_DENIED`.
7. Non-creator device attempting to update or delete another owner's `/sessions/{sessionId}` -> `PERMISSION_DENIED`.
8. Counter attempting to inject a shadow field (`isApproved: true`) in `/sessions/{sessionId}/items/{itemId}` -> `PERMISSION_DENIED`.
9. Counter attempting to write `/sessions/{sessionId}/items/{itemId}` with `deviceUid` spoofed to another user's UID -> `PERMISSION_DENIED`.
10. Counter attempting to reduce quantity or overwrite an item owned by another device (`existing().deviceUid != request.auth.uid && incoming().quantity < existing().quantity`) -> `PERMISSION_DENIED`.
11. Counter device attempting to create or write into an archived session (`status == 'archived'`) they do not own -> `PERMISSION_DENIED`.
12. Path ID poisoning (`sessionId` or `itemId` > 128 chars or containing invalid characters) -> `PERMISSION_DENIED`.
