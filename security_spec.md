# Security Specification — ACCTS Firestore Rules

## 1. Data Invariants
1. Every document path ID matches `^[a-zA-Z0-9_\-]+$` and has length `1..128`.
2. Users cannot self-assign `role: 'admin'` or create `/admins/{uid}` documents.
3. Bootstrapped admin (`belachewdemeke505@gmail.com`) MUST have `request.auth.token.email_verified == true`.
4. PII (`email`, `organizationName`, `country`) is isolated inside `/users/{userId}/private/info` and readable only by the owner or an admin.
5. An order (`orders/{orderId}`) cannot be created without referencing an existing package (`packages/{packageId}`), and its `ownerUid` MUST equal `request.auth.uid`.
6. Non-admins cannot skip order steps or update an order whose status is terminal (`released`).
7. Non-admins cannot modify `invoices` (paid/total/VAT integrity) or `payments` once created; `invoices/{id}` in `paid` status is locked for non-admins.
8. Every `allow list` query enforces `isAdmin()` or `resource.data.ownerUid == request.auth.uid` (or `visibility == 'public'` for help articles).
9. Every `create` validates `createdAt == request.time`, and every `update` validates `updatedAt == request.time`.
10. Every `create` enforces exact required & allowed keys (`hasAll` + `hasOnly`), blocking shadow fields.
11. Every `update` starts with `isValid[Entity](incoming())` and uses `affectedKeys().hasOnly(...)` action branches.
12. `orderEvents` and `payments` are append-only (no client update/delete by non-admins).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Privilege Escalation (User Profile)**: Customer creates `/users/{uid}` with `{ role: "admin" }`.
2. **Email Spoofing**: Unverified token (`email_verified: false`) claiming `email: "belachewdemeke505@gmail.com"` reads `/servers`.
3. **Shadow Field Injection**: Creating `/orders/ord_x` with extra field `isApprovedBypass: true`.
4. **Cross-Tenant Order Read**: Customer A lists `/orders` without `where('ownerUid', '==', uidA)` or gets Customer B's order.
5. **Orphan Order Creation**: Creating `/orders/ord_bad` referencing non-existent `packageId: "pkg_fake"`.
6. **Order Step Skip**: Customer updates `/orders/ord_1` setting `step: "active"` directly.
7. **Terminal State Mutation**: Customer updates an already `released` order or `paid` invoice.
8. **ID Poisoning**: Creating `/supportTickets/` with a 300-character ID or spaces/slashes.
9. **Value Poisoning**: Updating `subject` on `/supportTickets/tkt_1` to a number `12345` or a 5,000-char string.
10. **PII Leak**: Customer A reads `/users/{uidB}/private/info`.
11. **Forged Timestamp**: Creating `/supportTickets/tkt_ts` with client-chosen `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
12. **Internal Help Leak**: Customer reads `/helpArticles/internal_runbook` where `visibility == 'internal'`.
