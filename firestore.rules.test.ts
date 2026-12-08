import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, collection, getDocs, query, where } from 'firebase/firestore';
import fs from 'node:fs';

let testEnv: RulesTestEnvironment;

async function setup() {
  testEnv = await initializeTestEnvironment({
    projectId: 'relife-rules-test',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
}

export async function runDirtyDozenTests() {
  await setup();

  const aliceCtx = testEnv.authenticatedContext('alice', {
    email: 'alice@example.com',
    email_verified: true,
  });
  const bobCtx = testEnv.authenticatedContext('bob', {
    email: 'bob@example.com',
    email_verified: true,
  });
  const unverifiedCtx = testEnv.authenticatedContext('eve', {
    email: 'eve@example.com',
    email_verified: false,
  });
  const anonCtx = testEnv.unauthenticatedContext();

  const validItem = {
    id: 'item-1',
    title: 'Wooden Desk',
    category: 'Furniture',
    condition: 'Good',
    intent: 'Donate',
    location: 'Toa Payoh',
    description: 'Sturdy study desk',
    publisherName: 'Alice',
    publisherUid: 'alice',
    status: 'available',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // Seed user profiles & item via security-rules-disabled admin context
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', 'alice'), {
      uid: 'alice',
      name: 'Alice',
      accountType: 'user',
      autoSaveEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'users', 'bob'), {
      uid: 'bob',
      name: 'Bob',
      accountType: 'organisation',
      autoSaveEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'users', 'bob', 'private', 'info'), {
      uid: 'bob',
      email: 'bob@example.com',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'items', 'item-1'), validItem);
    await setDoc(doc(db, 'items', 'item-claimed'), {
      ...validItem,
      id: 'item-claimed',
      publisherUid: 'bob',
      status: 'claimed',
    });
    await setDoc(doc(db, 'requests', 'req-approved'), {
      id: 'req-approved',
      itemId: 'item-1',
      itemTitle: 'Wooden Desk',
      itemOwnerUid: 'alice',
      requesterUid: 'bob',
      requesterName: 'Bob Org',
      requesterType: 'organisation',
      message: 'Pickup Sat',
      status: 'approved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // 1. Unauthenticated write
  await assertFails(setDoc(doc(anonCtx.firestore(), 'items', 'item-unauth'), validItem));
  // 2. Unverified email write
  await assertFails(
    setDoc(doc(unverifiedCtx.firestore(), 'items', 'item-unverified'), {
      ...validItem,
      id: 'item-unverified',
      publisherUid: 'eve',
    })
  );
  // 3. UID spoofing
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'items', 'item-spoof'), {
      ...validItem,
      id: 'item-spoof',
      publisherUid: 'bob',
    })
  );
  // 4. Shadow field injection
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'items', 'item-ghost'), {
      ...validItem,
      id: 'item-ghost',
      isFeatured: true,
    })
  );
  // 5. ID poisoning
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'items', 'bad$id!'), {
      ...validItem,
      id: 'bad$id!',
    })
  );
  // 6. Client timestamp forgery
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'items', 'item-ts'), {
      ...validItem,
      id: 'item-ts',
      createdAt: new Date(0),
    })
  );
  // 7. Cross-user PII read
  await assertFails(getDoc(doc(aliceCtx.firestore(), 'users', 'bob', 'private', 'info')));
  // 8. Cross-user savedEntries write
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'users', 'bob', 'savedEntries', 'draft-1'), {
      id: 'draft-1',
      ownerUid: 'alice',
      title: 'Hack',
      category: 'Other',
      condition: 'Good',
      intent: 'Reuse',
      location: '',
      description: '',
      step: 'form',
      savedMode: 'manual',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  // 9. Orphaned request
  await assertFails(
    setDoc(doc(bobCtx.firestore(), 'requests', 'req-orphan'), {
      id: 'req-orphan',
      itemId: 'missing-item',
      itemTitle: 'Ghost',
      itemOwnerUid: 'alice',
      requesterUid: 'bob',
      requesterName: 'Bob Org',
      requesterType: 'organisation',
      message: 'Hi',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  // 10. Self-request on own item
  await assertFails(
    setDoc(doc(aliceCtx.firestore(), 'requests', 'req-self'), {
      id: 'req-self',
      itemId: 'item-1',
      itemTitle: 'Wooden Desk',
      itemOwnerUid: 'alice',
      requesterUid: 'alice',
      requesterName: 'Alice',
      requesterType: 'user',
      message: 'Mine',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  // 11. Terminal state bypass
  await assertFails(
    updateDoc(doc(aliceCtx.firestore(), 'requests', 'req-approved'), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    })
  );
  // 12. Blanket list scraping on requests & claimed items
  await assertFails(getDocs(collection(unverifiedCtx.firestore(), 'requests')));
  await assertFails(
    getDocs(query(collection(aliceCtx.firestore(), 'items'), where('status', '==', 'claimed')))
  );

  // Positive sanity checks
  await assertSucceeds(
    getDocs(query(collection(bobCtx.firestore(), 'items'), where('status', '==', 'available')))
  );

  await testEnv.cleanup();
}
