import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('ACCTS Firestore Security Rules — Dirty Dozen Invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

  it('uses rules_version 2 and default-deny safety net', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toMatch(/match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);
  });

  it('blocks privilege escalation and email spoofing', () => {
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain("request.auth.token.email == 'belachewdemeke505@gmail.com'");
    expect(rules).toContain("incoming().role == 'customer'");
    expect(rules).toContain('incoming().role == existing().role');
  });

  it('enforces strict keys, timestamps, and ID hardening (blocks shadow fields & poisoning)', () => {
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rules).toContain('data.keys().hasAll(');
    expect(rules).toContain('data.keys().hasOnly(');
    expect(rules).toContain('incoming().createdAt == request.time');
    expect(rules).toContain('incoming().updatedAt == request.time');
  });

  it('prevents price tampering, orphan orders, and forged payments', () => {
    expect(rules).toContain('exists(/databases/$(database)/documents/packages/$(incoming().packageId))');
    expect(rules).toContain('incoming().priceEtb == get(/databases/$(database)/documents/packages/$(incoming().packageId)).data.priceEtb');
    expect(rules).toMatch(/match \/payments\/\{paymentId\}[\s\S]*?allow create: if isAdmin\(\)/);
    expect(rules).toMatch(/match \/payments\/\{paymentId\}[\s\S]*?allow update, delete: if false;/);
  });

  it('enforces PII isolation, terminal state locks, and scoped list queries', () => {
    expect(rules).toMatch(/match \/private\/\{docId\}[\s\S]*?isOwner\(userId\) \|\| isAdmin\(\)/);
    expect(rules).toContain("existing().status != 'resolved'");
    expect(rules).not.toMatch(/allow list:\s*if\s*isSignedIn\(\)\s*;/);
    expect(rules).not.toMatch(/allow read:\s*if\s*isSignedIn\(\)\s*;/);
    expect(rules).not.toMatch(/allow read, write:\s*if\s*true/);
  });

  it('covers every top-level collection defined in firebase-blueprint.json', () => {
    const topLevelCollections = Object.keys(blueprint.firestore).map((p) => p.split('/')[1]);
    for (const col of new Set(topLevelCollections)) {
      expect(rules).toContain(`match /${col}/`);
    }
  });

  it('strips local id before seeding packages to satisfy strict hasOnly keys', () => {
    const store = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firestoreStore.ts'), 'utf8');
    expect(store).toContain('const { id, ...pkgFields } = p;');
    expect(store).not.toMatch(/b1\.set\(doc\(db, 'packages', p\.id\), \{\s*\.\.\.p,/);
  });
});
