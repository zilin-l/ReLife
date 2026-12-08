# ReLife Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: Every user-owned document (`users/{userId}`, `users/{userId}/private/{docId}`, `users/{userId}/savedEntries/{entryId}`, `items/{itemId}`, `requests/{requestId}`, `categoryRequests/{catReqId}`, `orgNeeds/{needId}`) must bind its owner/creator UID field to `request.auth.uid` on creation and preserve it immutably on updates.
2. **Verified Users Only**: All authenticated read/write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: User emails live exclusively in `users/{userId}/private/info` and are strictly owner-only (`request.auth.uid == userId`). Community collections (`items`, `requests`, `categoryRequests`, `orgNeeds`) contain zero email fields.
4. **Master Gate & Relational Integrity**:
   - Subcollections under `/users/{userId}` (`private`, `savedEntries`) verify the parent `/users/{userId}` document exists (`exists(...)`) and belongs to `request.auth.uid`.
   - `requests/{requestId}` can only be created when the target `items/{itemId}` exists (`exists(...)`), has `status == 'available'`, its `publisherUid` matches `incoming().itemOwnerUid`, and `requesterUid != itemOwnerUid`.
5. **Terminal State Locking**:
   - Once an `ItemRequest` reaches `'approved'`, `'declined'`, or `'cancelled'`, its `status` and `message` cannot be mutated further.
   - Once a `DonationItem` is `'claimed'`, only the `publisherUid` may delete it or keep it read-only (no status flip back by non-owners; item title/category/condition updates require `status == 'available'` unless owner is updating notes).
6. **Strict Schema & Bounds**:
   - All document IDs (`userId`, `docId`, `entryId`, `itemId`, `requestId`, `catReqId`, `needId`) match `^[a-zA-Z0-9_\-]+$` and `size() <= 128`.
   - All strings have explicit `.size()` bounds matching `firebase-blueprint.json`.
   - All lists (`categories <= 8`, `specificItems <= 20`) are strictly bounded and first-element type-checked.
   - `createdAt` equals `request.time` on create and is immutable on update; `updatedAt` equals `request.time` on both create and update.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `/items/item-x` with `request.auth == null`.
2. **Unverified Email Write**: Creating `/items/item-x` with `request.auth.token.email_verified == false`.
3. **UID Spoofing on Item**: User `alice` creating `/items/item-x` with `publisherUid: "bob"`.
4. **Shadow / Ghost Field Injection**: Creating `/items/item-x` with all valid fields plus `isFeatured: true` or `adminApproved: true`.
5. **ID Poisoning**: Creating `/items/${'a'.repeat(200)}` or `/items/bad$id` violating `isValidId()`.
6. **Client Timestamp Forgery**: Creating `/items/item-x` with `createdAt: new Date(0)` instead of `serverTimestamp()`.
7. **Cross-User PII Read**: User `alice` reading `/users/bob/private/info`.
8. **Cross-User SavedEntry Write**: User `alice` creating/updating `/users/bob/savedEntries/draft-1`.
9. **Orphaned Request**: Creating `/requests/req-1` pointing to non-existent `itemId: "missing-item"`.
10. **Self-Request / Wrong Owner Spoof on Request**: Donor `alice` creating a request on her own item, or passing `itemOwnerUid: "charlie"` when item belongs to `bob`.
11. **Terminal State Bypass on Request**: Updating `/requests/req-1` from `status: "approved"` back to `"pending"` or `"declined"`.
12. **Blanket List Scraping**: Listing `/requests` without filtering to `requesterUid == auth.uid` or `itemOwnerUid == auth.uid`, or listing `/items` including another user's `"claimed"` items.
