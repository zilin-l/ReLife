import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { ItemAnalysisResult } from '@/services/gemini-analyser';
import {
  auth,
  BLUEPRINT_LIMITS,
  db,
  googleProvider,
  handleFirestoreError,
  makeSafeDocId,
  normalizeDocId,
  OperationType,
  sanitizeString,
} from '@/services/firebase';

export type AccountType = 'user' | 'organisation';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  accountType: AccountType;
}

export type ItemCategory =
  | 'Furniture'
  | 'Electronics'
  | 'Clothing'
  | 'Books'
  | 'Sports & Outdoors'
  | 'Other';

export type ItemCondition = 'Like New' | 'Good' | 'Fair';

export type ItemIntent = 'Reuse' | 'Repair' | 'Donate' | 'Recycle';

export type RequestCategoryName =
  | 'Furniture'
  | 'Clean Clothes'
  | 'Working Home Appliances'
  | 'Books'
  | 'Toys'
  | 'Bedding & Linens'
  | 'Kitchenware'
  | 'Care & Mobility Aids';

export type RequestUrgency = 'Low' | 'Medium' | 'High';

export interface RequestCategoryOption {
  id: string;
  name: RequestCategoryName;
  icon: string;
  suggestions: string[];
}

export const REQUEST_CATEGORY_CATALOG: RequestCategoryOption[] = [
  {
    id: 'furniture',
    name: 'Furniture',
    icon: 'bed-outline',
    suggestions: ['Sofa', 'Chairs', 'Dining Table', 'Study Desk', 'Bookshelf', 'Cabinet'],
  },
  {
    id: 'clothes',
    name: 'Clean Clothes',
    icon: 'shirt-outline',
    suggestions: ['Adult Clothing', "Children's Clothing", 'Winter Coats', 'Shoes', 'Uniforms'],
  },
  {
    id: 'appliances',
    name: 'Working Home Appliances',
    icon: 'flash-outline',
    suggestions: ['Standing Fan', 'Rice Cooker', 'Microwave', 'Electric Kettle', 'Washing Machine'],
  },
  {
    id: 'books',
    name: 'Books',
    icon: 'book-outline',
    suggestions: ["Children's Storybooks", 'School Textbooks', 'Novels', 'Activity Books'],
  },
  {
    id: 'toys',
    name: 'Toys',
    icon: 'game-controller-outline',
    suggestions: ['Educational Toys', 'Board Games', 'Building Blocks', 'Plush Toys', 'Bicycles'],
  },
  {
    id: 'bedding',
    name: 'Bedding & Linens',
    icon: 'layers-outline',
    suggestions: ['Blankets', 'Bed Sheets', 'Pillows', 'Towels'],
  },
  {
    id: 'kitchenware',
    name: 'Kitchenware',
    icon: 'restaurant-outline',
    suggestions: ['Plates & Bowls', 'Pots & Pans', 'Cutlery Sets', 'Food Containers'],
  },
  {
    id: 'care',
    name: 'Care & Mobility Aids',
    icon: 'medkit-outline',
    suggestions: ['Wheelchair', 'Walking Cane', 'Walker', 'First Aid Supplies'],
  },
];

export interface CategoryItemRequest {
  id: string;
  requesterUid?: string;
  requesterName: string;
  requesterType: AccountType;
  title: string;
  categories: RequestCategoryName[];
  specificItems: string[];
  urgency: RequestUrgency;
  preferredCondition: string;
  location: string;
  notes: string;
  status: 'open' | 'fulfilled';
  createdAt: string;
}

export interface CreateCategoryRequestInput {
  title: string;
  categories: RequestCategoryName[];
  specificItems: string[];
  urgency: RequestUrgency;
  preferredCondition: string;
  location: string;
  notes: string;
  requesterOverride?: AuthUser;
}

export interface ReLifeItem {
  id: string;
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  intent: ItemIntent;
  location: string;
  clearByDeadline?: string;
  description: string;
  photoUri?: string;
  publisherName: string;
  publisherUid?: string;
  publisherEmail?: string;
  status: 'available' | 'claimed';
  createdAt: string;
}

export interface ReLifeRequest {
  id: string;
  itemId: string;
  itemTitle: string;
  itemOwnerUid?: string;
  requesterUid?: string;
  requesterName: string;
  requesterEmail?: string;
  requesterType: AccountType;
  message: string;
  isAutoMatch?: boolean;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  createdAt: string;
}

export interface OrganisationNeed {
  id: string;
  orgUid?: string;
  orgName: string;
  orgEmail?: string;
  category: ItemCategory;
  needTitle: string;
  notes?: string;
  createdAt: string;
}

export interface SavedHistoryEntry {
  id: string;
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  intent: ItemIntent;
  location: string;
  clearByDeadline?: string;
  description: string;
  photoUri?: string;
  photoBase64?: string;
  photoMimeType?: string;
  report?: ItemAnalysisResult | null;
  step: 'report' | 'form';
  savedMode: 'auto' | 'manual';
  updatedAt: string;
}

interface SaveHistoryInput {
  id?: string;
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  intent: ItemIntent;
  location: string;
  clearByDeadline?: string;
  description: string;
  photoUri?: string;
  photoBase64?: string;
  photoMimeType?: string;
  report?: ItemAnalysisResult | null;
  step: 'report' | 'form';
  savedMode: 'auto' | 'manual';
}

interface AddItemInput {
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  intent: ItemIntent;
  location: string;
  clearByDeadline?: string;
  description: string;
  photoUri?: string;
}

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; error: string };

export interface AuthPromptOptions {
  defaultAccountType?: AccountType;
  reason?: string;
  onSuccess?: (user: AuthUser) => void;
}

export type GiveStep = 'snap' | 'report' | 'form';

export interface GiveDraftState {
  activeDraftId: string | null;
  editingItemId: string | null;
  photoUri: string | null;
  photoBase64: string | null;
  photoMimeType: string;
  analysisReport: ItemAnalysisResult | null;
  activeReportTab: ItemIntent;
  title: string;
  category: ItemCategory;
  condition: ItemCondition;
  location: string;
  clearByDeadline: string;
  description: string;
}

interface ReLifeContextValue {
  dbLoaded: boolean;
  authReady: boolean;
  currentUser: AuthUser | null;
  accountType: AccountType;
  userName: string;
  authModalVisible: boolean;
  authModalDefaultType: AccountType;
  authModalReason: string | null;
  openAuthModal: (options?: AuthPromptOptions) => void;
  closeAuthModal: () => void;
  signInWithGoogle: (options?: {
    accountType?: AccountType;
    customName?: string;
  }) => Promise<AuthResult>;
  signOut: () => void;
  setAccountType: (type: AccountType) => void;
  items: ReLifeItem[];
  requests: ReLifeRequest[];
  orgNeeds: OrganisationNeed[];
  addOrgNeed: (input: { category: ItemCategory; needTitle: string; notes?: string }) => void;
  savedHistory: SavedHistoryEntry[];
  autoSaveEnabled: boolean;
  setAutoSaveEnabled: (enabled: boolean) => void;
  upsertSavedHistory: (input: SaveHistoryInput) => Promise<SavedHistoryEntry>;
  deleteSavedHistory: (id: string) => void;
  categoryRequests: CategoryItemRequest[];
  selectedIntent: ItemIntent;
  setSelectedIntent: (intent: ItemIntent) => void;
  giveStep: GiveStep;
  setGiveStep: (step: GiveStep) => void;
  giveDraft: GiveDraftState;
  patchGiveDraft: (patch: Partial<GiveDraftState>) => void;
  resetGiveDraft: () => void;
  addItem: (input: AddItemInput) => { item: ReLifeItem; matchedOrgName: string | null };
  updateItem: (id: string, input: AddItemInput) => void;
  deleteItem: (id: string) => void;
  createRequest: (itemId: string, message: string, requesterOverride?: AuthUser) => boolean;
  deleteRequest: (requestId: string) => void;
  updateRequestStatus: (requestId: string, status: 'approved' | 'declined') => void;
  updateRequestMessage: (requestId: string, message: string) => void;
  cancelRequest: (requestId: string) => void;
  createCategoryRequest: (input: CreateCategoryRequestInput) => CategoryItemRequest;
  toggleCategoryRequestStatus: (id: string) => void;
  deleteCategoryRequest: (id: string) => void;
}

const PREVIEW_ITEMS: ReLifeItem[] = [
  {
    id: 'preview-item-1',
    title: 'Wooden Study Desk',
    category: 'Furniture',
    condition: 'Good',
    intent: 'Donate',
    location: 'Toa Payoh Central, Singapore 310177',
    clearByDeadline: '12 Dec 2026',
    description:
      'Sturdy oak desk, minor scratches on the surface. Great for students or study corners.',
    publisherName: 'Alex Tan',
    status: 'available',
    createdAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'preview-item-2',
    title: "Children's Bicycle (20-inch)",
    category: 'Sports & Outdoors',
    condition: 'Like New',
    intent: 'Donate',
    location: 'Tampines Walk, Singapore 528523',
    clearByDeadline: '15 Dec 2026',
    description: 'Outgrown by my kid. Brakes and tires recently checked.',
    publisherName: 'Alex Tan',
    status: 'available',
    createdAt: '2026-12-03T14:30:00.000Z',
  },
];

const PREVIEW_ORG_NEEDS: OrganisationNeed[] = [
  {
    id: 'preview-need-1',
    orgName: "Hope Children's Home",
    category: 'Books',
    needTitle: 'Storybooks, textbooks & school reading materials',
    notes: 'For ages 6–14 reading corner',
    createdAt: '2026-12-01T08:00:00.000Z',
  },
  {
    id: 'preview-need-2',
    orgName: 'SilverCare Seniors Centre',
    category: 'Furniture',
    needTitle: 'Study desks, chairs & small shelves',
    notes: 'Sturdy condition preferred',
    createdAt: '2026-12-02T10:00:00.000Z',
  },
];

const PREVIEW_CATEGORY_REQUESTS: CategoryItemRequest[] = [
  {
    id: 'preview-catreq-1',
    requesterName: 'Elderly Home 123',
    requesterType: 'organisation',
    title: 'Living Room Seating Needed',
    categories: ['Furniture'],
    specificItems: ['Sofa', 'Chairs'],
    urgency: 'High',
    preferredCondition: 'Good / Working',
    location: '123 Silver Oak Ave, North District',
    notes: 'Looking for comfortable sofas and sturdy chairs with armrests for residents.',
    status: 'open',
    createdAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'preview-catreq-2',
    requesterName: 'Orphanage ABC',
    requesterType: 'organisation',
    title: 'Reading Corner & Playroom Items',
    categories: ['Books', 'Toys'],
    specificItems: ["Children's Storybooks", 'Educational Toys', 'Board Games'],
    urgency: 'Medium',
    preferredCondition: 'Clean & Complete',
    location: '45 Sunshine Rd, Central Park Area',
    notes: 'Collecting age-appropriate books and toys for children aged 4–12.',
    status: 'open',
    createdAt: '2026-12-03T14:30:00.000Z',
  },
];

const LOCAL_PHOTO_CACHE_KEY = '@relife_local_photo_cache_v1';

interface LocalPhotoCacheEntry {
  photoUri?: string;
  photoBase64?: string;
  photoMimeType?: string;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

function sanitizePathReport(
  intent: ItemIntent,
  raw: ItemAnalysisResult['reports'][ItemIntent] | undefined,
  isRecommended: boolean
) {
  const validSuitability = new Set(['Best Match', 'Good Option', 'Possible', 'Not Ideal']);
  const suitability =
    raw?.suitability && validSuitability.has(raw.suitability)
      ? raw.suitability
      : isRecommended
        ? 'Best Match'
        : 'Possible';
  return {
    intent,
    suitability,
    summary: sanitizeString(raw?.summary, 600) || `${intent} option evaluated by ReLife AI.`,
    steps: Array.isArray(raw?.steps)
      ? raw.steps.map((s) => sanitizeString(String(s), 300)).filter(Boolean).slice(0, 5)
      : [],
    impact: sanitizeString(raw?.impact, 400) || '',
    safetyNote: sanitizeString(raw?.safetyNote, 400) || '',
  };
}

function sanitizeReportForFirestore(report: ItemAnalysisResult | null | undefined) {
  if (!report) return undefined;
  const rec = report.recommendedIntent;
  return {
    title: sanitizeString(report.title, BLUEPRINT_LIMITS.titleMax) || 'Pre-loved Item',
    category: report.category,
    condition: report.condition,
    recommendedIntent: rec,
    isGeneralWaste: Boolean(report.isGeneralWaste),
    disposalAdvice: sanitizeString(report.disposalAdvice, BLUEPRINT_LIMITS.disposalAdviceMax),
    description: sanitizeString(report.description, BLUEPRINT_LIMITS.descriptionMax),
    reports: {
      Reuse: sanitizePathReport('Reuse', report.reports?.Reuse, rec === 'Reuse'),
      Repair: sanitizePathReport('Repair', report.reports?.Repair, rec === 'Repair'),
      Donate: sanitizePathReport('Donate', report.reports?.Donate, rec === 'Donate'),
      Recycle: sanitizePathReport('Recycle', report.reports?.Recycle, rec === 'Recycle'),
    },
  };
}

const ReLifeContext = createContext<ReLifeContextValue | null>(null);

export function ReLifeProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [dbLoaded, setDbLoaded] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [items, setItems] = useState<ReLifeItem[]>(PREVIEW_ITEMS);
  const [requests, setRequests] = useState<ReLifeRequest[]>([]);
  const [orgNeeds, setOrgNeeds] = useState<OrganisationNeed[]>(PREVIEW_ORG_NEEDS);
  const [categoryRequests, setCategoryRequests] = useState<CategoryItemRequest[]>(
    PREVIEW_CATEGORY_REQUESTS
  );
  const [savedHistory, setSavedHistory] = useState<SavedHistoryEntry[]>([]);
  const [autoSaveEnabled, setAutoSaveEnabledState] = useState(true);
  const [selectedIntent, setSelectedIntent] = useState<ItemIntent>('Reuse');
  const [giveStep, setGiveStep] = useState<GiveStep>('snap');
  const [giveDraft, setGiveDraft] = useState<GiveDraftState>({
    activeDraftId: null,
    editingItemId: null,
    photoUri: null,
    photoBase64: null,
    photoMimeType: 'image/jpeg',
    analysisReport: null,
    activeReportTab: 'Reuse',
    title: '',
    category: 'Furniture',
    condition: 'Good',
    location: '',
    clearByDeadline: '',
    description: '',
  });

  const patchGiveDraft = useCallback((patch: Partial<GiveDraftState>) => {
    setGiveDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetGiveDraft = useCallback(() => {
    setGiveDraft({
      activeDraftId: null,
      editingItemId: null,
      photoUri: null,
      photoBase64: null,
      photoMimeType: 'image/jpeg',
      analysisReport: null,
      activeReportTab: 'Reuse',
      title: '',
      category: 'Furniture',
      condition: 'Good',
      location: '',
      clearByDeadline: '',
      description: '',
    });
    setGiveStep('snap');
  }, []);

  const [photoCache, setPhotoCache] = useState<Record<string, LocalPhotoCacheEntry>>({});
  const photoCacheRef = useRef<Record<string, LocalPhotoCacheEntry>>({});

  const [authModalVisible, setAuthModalVisible] = useState(false);
  const [authModalDefaultType, setAuthModalDefaultType] = useState<AccountType>('user');
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const onAuthSuccessRef = useRef<((user: AuthUser) => void) | undefined>(undefined);
  const pendingSignInMetaRef = useRef<{
    accountType?: AccountType;
    customName?: string;
  } | null>(null);
  const signInInProgressRef = useRef(false);

  // Track savedEntry IDs already written to Firestore so upserts know create vs update
  const savedEntryIdsRef = useRef<Set<string>>(new Set());

  // Load local image preview cache (images stay out of Firestore per 1MB doc constraint)
  useEffect(() => {
    AsyncStorage.getItem(LOCAL_PHOTO_CACHE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Record<string, LocalPhotoCacheEntry>;
        if (parsed && typeof parsed === 'object') {
          photoCacheRef.current = parsed;
          setPhotoCache(parsed);
        }
      })
      .catch(() => {});
  }, []);

  const cacheLocalPhoto = useCallback(
    (entryId: string, entry: LocalPhotoCacheEntry | null) => {
      const next = { ...photoCacheRef.current };
      if (!entry || (!entry.photoUri && !entry.photoBase64)) {
        delete next[entryId];
      } else {
        next[entryId] = entry;
      }
      photoCacheRef.current = next;
      setPhotoCache(next);
      AsyncStorage.setItem(LOCAL_PHOTO_CACHE_KEY, JSON.stringify(next)).catch(() => {});
    },
    []
  );

  // Subscribe to Firebase Auth state (Auth Readiness Gate)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setCurrentUser(null);
        setItems(PREVIEW_ITEMS);
        setRequests([]);
        setOrgNeeds(PREVIEW_ORG_NEEDS);
        setCategoryRequests(PREVIEW_CATEGORY_REQUESTS);
        setSavedHistory([]);
        savedEntryIdsRef.current = new Set();
        setAuthReady(true);
        setDbLoaded(true);
        return;
      }

      const uid = fbUser.uid;
      if (signInInProgressRef.current) {
        setAuthReady(true);
        setDbLoaded(true);
        return;
      }

      const userDocRef = doc(db, 'users', uid);
      const privateDocRef = doc(db, 'users', uid, 'private', 'info');
      const pendingMeta = pendingSignInMetaRef.current;
      pendingSignInMetaRef.current = null;

      try {
        const snap = await getDoc(userDocRef);
        if (snap.exists()) {
          const data = snap.data();
          const resolvedUser: AuthUser = {
            id: uid,
            name: typeof data.name === 'string' && data.name.trim() ? data.name : fbUser.displayName || 'ReLife Member',
            email: fbUser.email || '',
            accountType: data.accountType === 'organisation' ? 'organisation' : 'user',
          };
          if (typeof data.autoSaveEnabled === 'boolean') {
            setAutoSaveEnabledState(data.autoSaveEnabled);
          }
          setCurrentUser(resolvedUser);

          // Sync email in private doc if missing
          const privSnap = await getDoc(privateDocRef);
          if (!privSnap.exists() && fbUser.email) {
            await setDoc(privateDocRef, {
              uid,
              email: sanitizeString(fbUser.email, BLUEPRINT_LIMITS.emailMax),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          const initialName =
            sanitizeString(pendingMeta?.customName, BLUEPRINT_LIMITS.userNameMax) ||
            sanitizeString(fbUser.displayName, BLUEPRINT_LIMITS.userNameMax) ||
            'ReLife Member';
          const initialType: AccountType =
            pendingMeta?.accountType === 'organisation' ? 'organisation' : 'user';
          const email = sanitizeString(fbUser.email || `${uid}@relife.app`, BLUEPRINT_LIMITS.emailMax);

          const batch = writeBatch(db);
          batch.set(userDocRef, {
            uid,
            name: initialName,
            accountType: initialType,
            autoSaveEnabled: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(privateDocRef, {
            uid,
            email,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();

          setAutoSaveEnabledState(true);
          setCurrentUser({
            id: uid,
            name: initialName,
            email: fbUser.email || '',
            accountType: initialType,
          });
        }
      } catch (err) {
        console.error('Failed to load user profile:', err);
        setCurrentUser({
          id: uid,
          name: fbUser.displayName || 'ReLife Member',
          email: fbUser.email || '',
          accountType: pendingMeta?.accountType ?? 'user',
        });
      } finally {
        setAuthReady(true);
        setDbLoaded(true);
      }
    });

    return unsubscribe;
  }, []);

  // Firestore real-time listeners (strictly gated on authReady && firebaseUser)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid) return;

    // 1. User profile live sync
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setCurrentUser((prev) => ({
          id: uid,
          name:
            typeof data.name === 'string' && data.name.trim()
              ? data.name
              : prev?.name || firebaseUser.displayName || 'ReLife Member',
          email: firebaseUser.email || prev?.email || '',
          accountType: data.accountType === 'organisation' ? 'organisation' : 'user',
        }));
        if (typeof data.autoSaveEnabled === 'boolean') {
          setAutoSaveEnabledState(data.autoSaveEnabled);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      }
    );

    // 2. Saved entries (drafts, reports, reuse/repair/recycle plans)
    const savedPath = `users/${uid}/savedEntries`;
    const savedQ = query(
      collection(db, 'users', uid, 'savedEntries'),
      where('ownerUid', '==', uid),
      limit(50)
    );
    const unsubSaved = onSnapshot(
      savedQ,
      (snap) => {
        const list: SavedHistoryEntry[] = [];
        const ids = new Set<string>();
        snap.forEach((d) => {
          const data = d.data();
          ids.add(d.id);
          const cachedPhoto = photoCacheRef.current[d.id];
          list.push({
            id: d.id,
            title: String(data.title || 'Untitled Item'),
            category: data.category,
            condition: data.condition,
            intent: data.intent,
            location: String(data.location || ''),
            clearByDeadline:
              typeof data.clearByDeadline === 'string' ? data.clearByDeadline : undefined,
            description: String(data.description || ''),
            photoUri: cachedPhoto?.photoUri,
            photoBase64: cachedPhoto?.photoBase64,
            photoMimeType: cachedPhoto?.photoMimeType,
            report: (data.report as ItemAnalysisResult | undefined) ?? null,
            step: data.step === 'report' ? 'report' : 'form',
            savedMode: data.savedMode === 'auto' ? 'auto' : 'manual',
            updatedAt: timestampToIso(data.updatedAt),
          });
        });
        savedEntryIdsRef.current = ids;
        setSavedHistory(list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, savedPath);
      }
    );

    // 3. Items (merge available community items + user's own items)
    let availableList: ReLifeItem[] = [];
    let myList: ReLifeItem[] = [];
    const mergeItems = () => {
      const map = new Map<string, ReLifeItem>();
      for (const item of [...myList, ...availableList]) {
        const cached = photoCacheRef.current[item.id];
        map.set(item.id, cached?.photoUri ? { ...item, photoUri: cached.photoUri } : item);
      }
      const merged = Array.from(map.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      setItems(merged);
    };

    const mapItemDoc = (d: { id: string; data: () => Record<string, unknown> }): ReLifeItem => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || ''),
        category: data.category as ItemCategory,
        condition: data.condition as ItemCondition,
        intent: data.intent as ItemIntent,
        location: String(data.location || ''),
        clearByDeadline:
          typeof data.clearByDeadline === 'string' ? data.clearByDeadline : undefined,
        description: String(data.description || ''),
        publisherName: String(data.publisherName || 'ReLife Member'),
        publisherUid: String(data.publisherUid || ''),
        status: data.status === 'claimed' ? 'claimed' : 'available',
        createdAt: timestampToIso(data.createdAt),
      };
    };

    const unsubAvailItems = onSnapshot(
      query(collection(db, 'items'), where('status', '==', 'available'), limit(50)),
      (snap) => {
        availableList = snap.docs.map(mapItemDoc);
        mergeItems();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'items');
      }
    );

    const unsubMyItems = onSnapshot(
      query(collection(db, 'items'), where('publisherUid', '==', uid), limit(50)),
      (snap) => {
        myList = snap.docs.map(mapItemDoc);
        mergeItems();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'items');
      }
    );

    // 4. Requests (requesterUid == uid OR itemOwnerUid == uid)
    let sentReqs: ReLifeRequest[] = [];
    let incomingReqs: ReLifeRequest[] = [];
    const mergeRequests = () => {
      const map = new Map<string, ReLifeRequest>();
      for (const req of [...sentReqs, ...incomingReqs]) {
        map.set(req.id, req);
      }
      setRequests(
        Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    };

    const mapRequestDoc = (d: { id: string; data: () => Record<string, unknown> }): ReLifeRequest => {
      const data = d.data();
      return {
        id: d.id,
        itemId: String(data.itemId || ''),
        itemTitle: String(data.itemTitle || ''),
        itemOwnerUid: String(data.itemOwnerUid || ''),
        requesterUid: String(data.requesterUid || ''),
        requesterName: String(data.requesterName || ''),
        requesterType: data.requesterType === 'organisation' ? 'organisation' : 'user',
        message: String(data.message || ''),
        status: (data.status as ReLifeRequest['status']) || 'pending',
        createdAt: timestampToIso(data.createdAt),
      };
    };

    const unsubSentReqs = onSnapshot(
      query(collection(db, 'requests'), where('requesterUid', '==', uid), limit(50)),
      (snap) => {
        sentReqs = snap.docs.map(mapRequestDoc);
        mergeRequests();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'requests');
      }
    );

    const unsubIncomingReqs = onSnapshot(
      query(collection(db, 'requests'), where('itemOwnerUid', '==', uid), limit(50)),
      (snap) => {
        incomingReqs = snap.docs.map(mapRequestDoc);
        mergeRequests();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'requests');
      }
    );

    // 5. Category requests (open OR requesterUid == uid)
    let openCatReqs: CategoryItemRequest[] = [];
    let myCatReqs: CategoryItemRequest[] = [];
    const mergeCatReqs = () => {
      const map = new Map<string, CategoryItemRequest>();
      for (const req of [...myCatReqs, ...openCatReqs]) {
        map.set(req.id, req);
      }
      setCategoryRequests(
        Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    };

    const mapCatReqDoc = (d: {
      id: string;
      data: () => Record<string, unknown>;
    }): CategoryItemRequest => {
      const data = d.data();
      return {
        id: d.id,
        requesterUid: String(data.requesterUid || ''),
        requesterName: String(data.requesterName || ''),
        requesterType: data.requesterType === 'organisation' ? 'organisation' : 'user',
        title: String(data.title || ''),
        categories: Array.isArray(data.categories) ? (data.categories as RequestCategoryName[]) : [],
        specificItems: Array.isArray(data.specificItems) ? (data.specificItems as string[]) : [],
        urgency: (data.urgency as RequestUrgency) || 'Medium',
        preferredCondition: String(data.preferredCondition || 'Good / Working'),
        location: String(data.location || ''),
        notes: String(data.notes || ''),
        status: data.status === 'fulfilled' ? 'fulfilled' : 'open',
        createdAt: timestampToIso(data.createdAt),
      };
    };

    const unsubOpenCatReqs = onSnapshot(
      query(collection(db, 'categoryRequests'), where('status', '==', 'open'), limit(50)),
      (snap) => {
        openCatReqs = snap.docs.map(mapCatReqDoc);
        mergeCatReqs();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'categoryRequests');
      }
    );

    const unsubMyCatReqs = onSnapshot(
      query(collection(db, 'categoryRequests'), where('requesterUid', '==', uid), limit(50)),
      (snap) => {
        myCatReqs = snap.docs.map(mapCatReqDoc);
        mergeCatReqs();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'categoryRequests');
      }
    );

    // 6. Organisation needs (isPublic == true)
    const unsubOrgNeeds = onSnapshot(
      query(collection(db, 'orgNeeds'), where('isPublic', '==', true), limit(50)),
      (snap) => {
        const list: OrganisationNeed[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            orgUid: String(data.orgUid || ''),
            orgName: String(data.orgName || ''),
            category: data.category as ItemCategory,
            needTitle: String(data.needTitle || ''),
            notes: typeof data.notes === 'string' ? data.notes : undefined,
            createdAt: timestampToIso(data.createdAt),
          };
        });
        setOrgNeeds(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'orgNeeds');
      }
    );

    return () => {
      unsubProfile();
      unsubSaved();
      unsubAvailItems();
      unsubMyItems();
      unsubSentReqs();
      unsubIncomingReqs();
      unsubOpenCatReqs();
      unsubMyCatReqs();
      unsubOrgNeeds();
    };
  }, [authReady, firebaseUser]);

  // Attach cached local thumbnails if photoCache updates after items load
  const itemsWithPhotos = useMemo(
    () =>
      items.map((item) => {
        const cached = photoCache[item.id];
        return cached?.photoUri && !item.photoUri
          ? { ...item, photoUri: cached.photoUri }
          : item;
      }),
    [items, photoCache]
  );

  const savedHistoryWithPhotos = useMemo(
    () =>
      savedHistory.map((entry) => {
        const cached = photoCache[entry.id];
        if (!cached) return entry;
        return {
          ...entry,
          photoUri: entry.photoUri || cached.photoUri,
          photoBase64: entry.photoBase64 || cached.photoBase64,
          photoMimeType: entry.photoMimeType || cached.photoMimeType,
        };
      }),
    [savedHistory, photoCache]
  );

  const accountType: AccountType = currentUser?.accountType ?? 'user';
  const userName = currentUser?.name ?? 'Guest';

  const openAuthModal = useCallback((options?: AuthPromptOptions) => {
    setAuthModalDefaultType(options?.defaultAccountType ?? 'user');
    setAuthModalReason(options?.reason ?? null);
    onAuthSuccessRef.current = options?.onSuccess;
    setAuthModalVisible(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalVisible(false);
    onAuthSuccessRef.current = undefined;
  }, []);

  const signInWithGoogle = useCallback(
    async (options?: {
      accountType?: AccountType;
      customName?: string;
    }): Promise<AuthResult> => {
      pendingSignInMetaRef.current = {
        accountType: options?.accountType,
        customName: options?.customName,
      };
      signInInProgressRef.current = true;
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        const fbUser = cred.user;
        const uid = fbUser.uid;
        const userDocRef = doc(db, 'users', uid);
        const privateDocRef = doc(db, 'users', uid, 'private', 'info');

        let resolvedUser: AuthUser;
        const snap = await getDoc(userDocRef);
        if (snap.exists()) {
          const data = snap.data();
          const chosenType = options?.accountType;
          const chosenName = sanitizeString(options?.customName, BLUEPRINT_LIMITS.userNameMax);
          const nextAccountType: AccountType =
            chosenType ?? (data.accountType === 'organisation' ? 'organisation' : 'user');
          const nextName =
            chosenName ||
            (typeof data.name === 'string' && data.name.trim()
              ? data.name
              : fbUser.displayName || 'ReLife Member');

          if (chosenType || chosenName) {
            await updateDoc(userDocRef, {
              name: nextName,
              accountType: nextAccountType,
              updatedAt: serverTimestamp(),
            });
          }

          const privSnap = await getDoc(privateDocRef);
          if (!privSnap.exists() && fbUser.email) {
            await setDoc(privateDocRef, {
              uid,
              email: sanitizeString(fbUser.email, BLUEPRINT_LIMITS.emailMax),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          resolvedUser = {
            id: uid,
            name: nextName,
            email: fbUser.email || '',
            accountType: nextAccountType,
          };
        } else {
          const nextName =
            sanitizeString(options?.customName, BLUEPRINT_LIMITS.userNameMax) ||
            sanitizeString(fbUser.displayName, BLUEPRINT_LIMITS.userNameMax) ||
            'ReLife Member';
          const nextType: AccountType =
            options?.accountType === 'organisation' ? 'organisation' : 'user';
          const email = sanitizeString(
            fbUser.email || `${uid}@relife.app`,
            BLUEPRINT_LIMITS.emailMax
          );

          const batch = writeBatch(db);
          batch.set(userDocRef, {
            uid,
            name: nextName,
            accountType: nextType,
            autoSaveEnabled: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(privateDocRef, {
            uid,
            email,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();

          resolvedUser = {
            id: uid,
            name: nextName,
            email: fbUser.email || '',
            accountType: nextType,
          };
        }

        setCurrentUser(resolvedUser);
        setAuthModalVisible(false);

        const callback = onAuthSuccessRef.current;
        onAuthSuccessRef.current = undefined;
        if (callback) {
          callback(resolvedUser);
        }
        return { ok: true, user: resolvedUser };
      } catch (err) {
        console.error('[ReLife Auth] Google sign-in error:', err);
        const code =
          err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
            ? err.code
            : '';
        let msg =
          err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';

        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          msg = 'Sign-in popup was closed before completing. Please try again.';
        } else if (code === 'auth/popup-blocked') {
          msg =
            'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
        } else if (code === 'auth/unauthorized-domain') {
          const host =
            typeof window !== 'undefined' && window.location?.hostname
              ? window.location.hostname
              : 'this domain';
          msg = `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`;
        } else if (code === 'auth/operation-not-allowed') {
          msg =
            'Google sign-in is not enabled in Firebase Authentication yet. Enable Google under Sign-in method in Firebase Console.';
        } else if (code === 'auth/network-request-failed') {
          msg = 'Network error while signing in with Google. Please check your connection and try again.';
        }

        return { ok: false, error: msg };
      } finally {
        signInInProgressRef.current = false;
      }
    },
    []
  );

  const signOut = useCallback(() => {
    void fbSignOut(auth);
  }, []);

  const setAccountType = useCallback(
    (nextType: AccountType) => {
      if (!currentUser) return;
      const uid = currentUser.id;
      setCurrentUser((prev) => (prev ? { ...prev, accountType: nextType } : prev));
      updateDoc(doc(db, 'users', uid), {
        accountType: nextType,
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`));
    },
    [currentUser]
  );

  const setAutoSaveEnabled = useCallback(
    (enabled: boolean) => {
      setAutoSaveEnabledState(enabled);
      if (!currentUser) return;
      const uid = currentUser.id;
      updateDoc(doc(db, 'users', uid), {
        autoSaveEnabled: enabled,
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`));
    },
    [currentUser]
  );

  const addOrgNeed = useCallback(
    (input: { category: ItemCategory; needTitle: string; notes?: string }) => {
      if (!currentUser) return;
      const needId = makeSafeDocId('need');
      const cleanTitle = sanitizeString(input.needTitle, BLUEPRINT_LIMITS.needTitleMax);
      if (!cleanTitle) return;
      const cleanNotes = sanitizeString(input.notes, BLUEPRINT_LIMITS.needNotesMax);

      const payload: Record<string, unknown> = {
        id: needId,
        orgUid: currentUser.id,
        orgName: sanitizeString(currentUser.name, BLUEPRINT_LIMITS.userNameMax) || 'Organisation',
        category: input.category,
        needTitle: cleanTitle,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanNotes) {
        payload.notes = cleanNotes;
      }

      setDoc(doc(db, 'orgNeeds', needId), payload).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `orgNeeds/${needId}`)
      );
    },
    [currentUser]
  );

  const addItem = useCallback(
    (input: AddItemInput): { item: ReLifeItem; matchedOrgName: string | null } => {
      const itemId = makeSafeDocId('item');
      const uid = currentUser?.id;
      const cleanTitle = sanitizeString(input.title, BLUEPRINT_LIMITS.titleMax) || 'Pre-loved Item';
      const cleanLocation = sanitizeString(input.location, BLUEPRINT_LIMITS.locationMax);
      const cleanDeadline = sanitizeString(input.clearByDeadline, BLUEPRINT_LIMITS.deadlineMax);
      const cleanDesc = sanitizeString(input.description, BLUEPRINT_LIMITS.descriptionMax);
      const cleanPublisherName =
        sanitizeString(currentUser?.name, BLUEPRINT_LIMITS.userNameMax) || 'ReLife Member';

      const newItem: ReLifeItem = {
        id: itemId,
        title: cleanTitle,
        category: input.category,
        condition: input.condition,
        intent: 'Donate',
        location: cleanLocation,
        clearByDeadline: cleanDeadline || undefined,
        description: cleanDesc,
        photoUri: input.photoUri,
        publisherName: cleanPublisherName,
        publisherUid: uid,
        status: 'available',
        createdAt: new Date().toISOString(),
      };

      if (input.photoUri) {
        cacheLocalPhoto(itemId, { photoUri: input.photoUri });
      }

      if (uid) {
        const payload: Record<string, unknown> = {
          id: itemId,
          title: cleanTitle,
          category: input.category,
          condition: input.condition,
          intent: 'Donate',
          location: cleanLocation,
          description: cleanDesc,
          publisherName: cleanPublisherName,
          publisherUid: uid,
          status: 'available',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanDeadline) {
          payload.clearByDeadline = cleanDeadline;
        }
        setDoc(doc(db, 'items', itemId), payload).catch((err) =>
          handleFirestoreError(err, OperationType.CREATE, `items/${itemId}`)
        );
      }

      const matchedNeed = orgNeeds.find(
        (need) => need.category === newItem.category && need.orgUid !== uid
      );

      return { item: newItem, matchedOrgName: matchedNeed ? matchedNeed.orgName : null };
    },
    [currentUser, orgNeeds, cacheLocalPhoto]
  );

  const updateItem = useCallback(
    (id: string, input: AddItemInput) => {
      if (!currentUser) return;
      const cleanTitle = sanitizeString(input.title, BLUEPRINT_LIMITS.titleMax) || 'Pre-loved Item';
      const cleanLocation = sanitizeString(input.location, BLUEPRINT_LIMITS.locationMax);
      const cleanDeadline = sanitizeString(input.clearByDeadline, BLUEPRINT_LIMITS.deadlineMax);
      const cleanDesc = sanitizeString(input.description, BLUEPRINT_LIMITS.descriptionMax);

      if (input.photoUri) {
        cacheLocalPhoto(id, { photoUri: input.photoUri });
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'items', id), {
        title: cleanTitle,
        category: input.category,
        condition: input.condition,
        intent: input.intent,
        location: cleanLocation,
        clearByDeadline: cleanDeadline ? cleanDeadline : deleteField(),
        description: cleanDesc,
        updatedAt: serverTimestamp(),
      });

      for (const req of requests) {
        if (req.itemId === id && req.itemOwnerUid === currentUser.id && req.status === 'pending') {
          batch.update(doc(db, 'requests', req.id), {
            itemTitle: cleanTitle,
            updatedAt: serverTimestamp(),
          });
        }
      }

      batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `items/${id}`)
      );
    },
    [currentUser, requests, cacheLocalPhoto]
  );

  const deleteItem = useCallback(
    (id: string) => {
      if (!currentUser) return;
      cacheLocalPhoto(id, null);

      const batch = writeBatch(db);
      batch.delete(doc(db, 'items', id));
      for (const req of requests) {
        if (
          req.itemId === id &&
          (req.itemOwnerUid === currentUser.id || req.requesterUid === currentUser.id)
        ) {
          batch.delete(doc(db, 'requests', req.id));
        }
      }
      batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `items/${id}`)
      );
    },
    [currentUser, requests, cacheLocalPhoto]
  );

  const createRequest = useCallback(
    (itemId: string, message: string, requesterOverride?: AuthUser): boolean => {
      const actor = requesterOverride ?? currentUser;
      if (!actor) return false;

      const item = items.find((i) => i.id === itemId);
      if (!item || item.status !== 'available' || !item.publisherUid) {
        return false;
      }
      if (item.publisherUid === actor.id) {
        return false;
      }

      const reqId = makeSafeDocId('req');
      const cleanTitle = sanitizeString(item.title, BLUEPRINT_LIMITS.titleMax) || 'Item';
      const cleanMsg = sanitizeString(message, BLUEPRINT_LIMITS.messageMax);
      const cleanReqName =
        sanitizeString(actor.name, BLUEPRINT_LIMITS.userNameMax) || 'ReLife Member';

      setDoc(doc(db, 'requests', reqId), {
        id: reqId,
        itemId,
        itemTitle: cleanTitle,
        itemOwnerUid: item.publisherUid,
        requesterUid: actor.id,
        requesterName: cleanReqName,
        requesterType: actor.accountType,
        message: cleanMsg,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `requests/${reqId}`)
      );

      return true;
    },
    [items, currentUser]
  );

  const deleteRequest = useCallback((requestId: string) => {
    deleteDoc(doc(db, 'requests', requestId)).catch((err) =>
      handleFirestoreError(err, OperationType.DELETE, `requests/${requestId}`)
    );
  }, []);

  const updateRequestStatus = useCallback(
    (requestId: string, status: 'approved' | 'declined') => {
      const target = requests.find((r) => r.id === requestId);
      if (!target) return;

      if (status === 'approved') {
        const batch = writeBatch(db);
        batch.update(doc(db, 'items', target.itemId), {
          status: 'claimed',
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'requests', requestId), {
          status: 'approved',
          updatedAt: serverTimestamp(),
        });
        batch.commit().catch((err) =>
          handleFirestoreError(err, OperationType.UPDATE, `requests/${requestId}`)
        );
        return;
      }

      updateDoc(doc(db, 'requests', requestId), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `requests/${requestId}`)
      );
    },
    [requests]
  );

  const upsertSavedHistory = useCallback(
    async (input: SaveHistoryInput): Promise<SavedHistoryEntry> => {
      const entryId = input.id
        ? normalizeDocId(input.id, 'draft')
        : makeSafeDocId('draft');

      const cleanTitle = sanitizeString(input.title, BLUEPRINT_LIMITS.titleMax) || 'Untitled Item';
      const cleanLocation = sanitizeString(input.location, BLUEPRINT_LIMITS.locationMax);
      const cleanDeadline = sanitizeString(input.clearByDeadline, BLUEPRINT_LIMITS.deadlineMax);
      const cleanDesc = sanitizeString(input.description, BLUEPRINT_LIMITS.descriptionMax);
      const cleanReport = sanitizeReportForFirestore(input.report);

      if (input.photoUri || input.photoBase64) {
        cacheLocalPhoto(entryId, {
          photoUri: input.photoUri,
          photoBase64: input.photoBase64,
          photoMimeType: input.photoMimeType,
        });
      }

      const localEntry: SavedHistoryEntry = {
        id: entryId,
        title: cleanTitle,
        category: input.category,
        condition: input.condition,
        intent: input.intent,
        location: cleanLocation,
        clearByDeadline: cleanDeadline || undefined,
        description: cleanDesc,
        photoUri: input.photoUri,
        photoBase64: input.photoBase64,
        photoMimeType: input.photoMimeType,
        report: input.report ?? null,
        step: input.step,
        savedMode: input.savedMode,
        updatedAt: new Date().toISOString(),
      };

      setSavedHistory((prev) => {
        const filtered = prev.filter((e) => e.id !== entryId);
        return [localEntry, ...filtered];
      });

      const uid = currentUser?.id;
      if (uid) {
        const userDocRef = doc(db, 'users', uid);
        const ref = doc(db, 'users', uid, 'savedEntries', entryId);

        const buildCreatePayload = (): Record<string, unknown> => {
          const payload: Record<string, unknown> = {
            id: entryId,
            ownerUid: uid,
            title: cleanTitle,
            category: input.category,
            condition: input.condition,
            intent: input.intent,
            location: cleanLocation,
            description: cleanDesc,
            step: input.step,
            savedMode: input.savedMode,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanDeadline) payload.clearByDeadline = cleanDeadline;
          if (cleanReport) payload.report = cleanReport;
          return payload;
        };

        const buildUpdatePayload = (): Record<string, unknown> => ({
          title: cleanTitle,
          category: input.category,
          condition: input.condition,
          intent: input.intent,
          location: cleanLocation,
          clearByDeadline: cleanDeadline ? cleanDeadline : deleteField(),
          description: cleanDesc,
          report: cleanReport ? cleanReport : deleteField(),
          step: input.step,
          savedMode: input.savedMode,
          updatedAt: serverTimestamp(),
        });

        try {
          // Ensure parent user doc exists (required by savedEntries create/update rules)
          const userSnap = await getDoc(userDocRef);
          if (!userSnap.exists()) {
            const batch = writeBatch(db);
            batch.set(userDocRef, {
              uid,
              name:
                sanitizeString(currentUser.name, BLUEPRINT_LIMITS.userNameMax) || 'ReLife Member',
              accountType: currentUser.accountType,
              autoSaveEnabled: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', uid, 'private', 'info'), {
              uid,
              email: sanitizeString(
                currentUser.email || `${uid}@relife.app`,
                BLUEPRINT_LIMITS.emailMax
              ),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
          }

          const existingSnap = await getDoc(ref);
          if (existingSnap.exists()) {
            await updateDoc(ref, buildUpdatePayload());
          } else {
            await setDoc(ref, buildCreatePayload());
          }
          savedEntryIdsRef.current.add(entryId);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/savedEntries/${entryId}`);
        }
      }

      return localEntry;
    },
    [currentUser, cacheLocalPhoto]
  );

  const deleteSavedHistory = useCallback(
    (id: string) => {
      cacheLocalPhoto(id, null);
      const uid = currentUser?.id;
      if (!uid) return;
      savedEntryIdsRef.current.delete(id);
      deleteDoc(doc(db, 'users', uid, 'savedEntries', id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/savedEntries/${id}`)
      );
    },
    [currentUser, cacheLocalPhoto]
  );

  const updateRequestMessage = useCallback((requestId: string, message: string) => {
    updateDoc(doc(db, 'requests', requestId), {
      message: sanitizeString(message, BLUEPRINT_LIMITS.messageMax),
      updatedAt: serverTimestamp(),
    }).catch((err) =>
      handleFirestoreError(err, OperationType.UPDATE, `requests/${requestId}`)
    );
  }, []);

  const cancelRequest = useCallback((requestId: string) => {
    updateDoc(doc(db, 'requests', requestId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    }).catch((err) =>
      handleFirestoreError(err, OperationType.UPDATE, `requests/${requestId}`)
    );
  }, []);

  const createCategoryRequest = useCallback(
    (input: CreateCategoryRequestInput): CategoryItemRequest => {
      const actor = input.requesterOverride ?? currentUser;
      const catReqId = makeSafeDocId('catreq');
      const cleanCategories = input.categories
        .slice(0, BLUEPRINT_LIMITS.categoriesMax)
        .map((c) => sanitizeString(c, BLUEPRINT_LIMITS.categoryLabelMax) as RequestCategoryName)
        .filter(Boolean);
      const cleanSpecific = input.specificItems
        .slice(0, BLUEPRINT_LIMITS.specificItemsMax)
        .map((s) => sanitizeString(s, BLUEPRINT_LIMITS.specificItemLabelMax))
        .filter(Boolean);

      const cleanTitle =
        sanitizeString(input.title, BLUEPRINT_LIMITS.titleMax) ||
        sanitizeString(`${cleanCategories.join(' & ')} Needed`, BLUEPRINT_LIMITS.titleMax) ||
        'Items Needed';
      const cleanReqName =
        sanitizeString(actor?.name, BLUEPRINT_LIMITS.userNameMax) || 'Community Requester';
      const cleanCondition =
        sanitizeString(input.preferredCondition, BLUEPRINT_LIMITS.preferredConditionMax) ||
        'Good / Working';
      const cleanLocation = sanitizeString(input.location, BLUEPRINT_LIMITS.locationMax);
      const cleanNotes = sanitizeString(input.notes, BLUEPRINT_LIMITS.notesMax);

      const nextReq: CategoryItemRequest = {
        id: catReqId,
        requesterUid: actor?.id,
        requesterName: cleanReqName,
        requesterType: actor?.accountType ?? accountType,
        title: cleanTitle,
        categories: cleanCategories,
        specificItems: cleanSpecific,
        urgency: input.urgency,
        preferredCondition: cleanCondition,
        location: cleanLocation,
        notes: cleanNotes,
        status: 'open',
        createdAt: new Date().toISOString(),
      };

      if (actor?.id && cleanCategories.length > 0) {
        setDoc(doc(db, 'categoryRequests', catReqId), {
          id: catReqId,
          requesterUid: actor.id,
          requesterName: cleanReqName,
          requesterType: actor.accountType,
          title: cleanTitle,
          categories: cleanCategories,
          specificItems: cleanSpecific,
          urgency: input.urgency,
          preferredCondition: cleanCondition,
          location: cleanLocation,
          notes: cleanNotes,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) =>
          handleFirestoreError(err, OperationType.CREATE, `categoryRequests/${catReqId}`)
        );
      }

      return nextReq;
    },
    [currentUser, accountType]
  );

  const toggleCategoryRequestStatus = useCallback(
    (id: string) => {
      const target = categoryRequests.find((r) => r.id === id);
      if (!target) return;
      const nextStatus = target.status === 'open' ? 'fulfilled' : 'open';
      updateDoc(doc(db, 'categoryRequests', id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `categoryRequests/${id}`)
      );
    },
    [categoryRequests]
  );

  const deleteCategoryRequest = useCallback((id: string) => {
    deleteDoc(doc(db, 'categoryRequests', id)).catch((err) =>
      handleFirestoreError(err, OperationType.DELETE, `categoryRequests/${id}`)
    );
  }, []);

  const value = useMemo(
    () => ({
      dbLoaded,
      authReady,
      currentUser,
      accountType,
      userName,
      authModalVisible,
      authModalDefaultType,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signOut,
      setAccountType,
      items: itemsWithPhotos,
      requests,
      orgNeeds,
      addOrgNeed,
      savedHistory: savedHistoryWithPhotos,
      autoSaveEnabled,
      setAutoSaveEnabled,
      upsertSavedHistory,
      deleteSavedHistory,
      categoryRequests,
      selectedIntent,
      setSelectedIntent,
      giveStep,
      setGiveStep,
      giveDraft,
      patchGiveDraft,
      resetGiveDraft,
      addItem,
      updateItem,
      deleteItem,
      createRequest,
      deleteRequest,
      updateRequestStatus,
      updateRequestMessage,
      cancelRequest,
      createCategoryRequest,
      toggleCategoryRequestStatus,
      deleteCategoryRequest,
    }),
    [
      dbLoaded,
      authReady,
      currentUser,
      accountType,
      userName,
      authModalVisible,
      authModalDefaultType,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signOut,
      setAccountType,
      itemsWithPhotos,
      requests,
      orgNeeds,
      addOrgNeed,
      savedHistoryWithPhotos,
      autoSaveEnabled,
      setAutoSaveEnabled,
      upsertSavedHistory,
      deleteSavedHistory,
      categoryRequests,
      selectedIntent,
      giveStep,
      giveDraft,
      patchGiveDraft,
      resetGiveDraft,
      addItem,
      updateItem,
      deleteItem,
      createRequest,
      deleteRequest,
      updateRequestStatus,
      updateRequestMessage,
      cancelRequest,
      createCategoryRequest,
      toggleCategoryRequestStatus,
      deleteCategoryRequest,
    ]
  );

  return <ReLifeContext.Provider value={value}>{children}</ReLifeContext.Provider>;
}

export function useReLifeStore() {
  const ctx = useContext(ReLifeContext);
  if (!ctx) {
    throw new Error('useReLifeStore must be used inside ReLifeProvider');
  }
  return ctx;
}
