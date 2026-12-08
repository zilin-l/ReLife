import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ItemReportView } from '@/components/item-report-view';
import { LocationAutocomplete } from '@/components/location-autocomplete';
import { RecycleLocationsPicker } from '@/components/recycle-locations-picker';
import { RelifeHeader } from '@/components/relife-header';
import { RepairLocationsPicker } from '@/components/repair-locations-picker';
import { Fonts, MaxContentWidth, Palette } from '@/constants/theme';
import {
  ItemCategory,
  ItemCondition,
  ItemIntent,
  ReLifeItem,
  SavedHistoryEntry,
  useReLifeStore,
} from '@/context/relife-store';
import {
  ALL_INTENTS,
  analyseItemPhoto,
  ItemAnalysisResult,
  prepareImageForGemini,
} from '@/services/gemini-analyser';
import { openInGoogleMaps } from '@/utils/maps';

const CATEGORIES: ItemCategory[] = [
  'Furniture',
  'Electronics',
  'Clothing',
  'Books',
  'Sports & Outdoors',
  'Other',
];

const CONDITIONS: ItemCondition[] = ['Like New', 'Good', 'Fair'];

const DEFAULT_REUSE_IDEAS = [
  'Repurpose it for home organization, storage, or a DIY desk/kitchen setup.',
  'Pass it directly to a family member, neighbour, or colleague who can use it right away.',
  'Upcycle or refresh its finish (wash, paint, or relabel) to extend its everyday life.',
];

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-SG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getDeadlinePresets(): { label: string; value: string }[] {
  const now = new Date();
  const in3Days = new Date(now);
  in3Days.setDate(now.getDate() + 3);

  const in1Week = new Date(now);
  in1Week.setDate(now.getDate() + 7);

  const in2Weeks = new Date(now);
  in2Weeks.setDate(now.getDate() + 14);

  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  return [
    { label: 'In 3 days', value: formatShortDate(in3Days) },
    { label: 'In 1 week', value: formatShortDate(in1Week) },
    { label: 'In 2 weeks', value: formatShortDate(in2Weeks) },
    { label: 'End of month', value: formatShortDate(endOfMonth) },
  ];
}

export default function GiveScreen() {
  const {
    currentUser,
    items,
    requests,
    savedHistory,
    autoSaveEnabled,
    setAutoSaveEnabled,
    upsertSavedHistory,
    deleteSavedHistory,
    selectedIntent,
    setSelectedIntent,
    giveStep,
    setGiveStep,
    giveDraft,
    patchGiveDraft,
    resetGiveDraft,
    openAuthModal,
    addItem,
    updateItem,
    deleteItem,
    updateRequestStatus,
  } = useReLifeStore();

  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [localTab, setLocalTab] = useState<'publish' | 'history'>('publish');
  const tab: 'publish' | 'history' =
    params.tab === 'history'
      ? 'history'
      : params.tab === 'publish'
        ? 'publish'
        : localTab;

  const setTab = (nextTab: 'publish' | 'history') => {
    setLocalTab(nextTab);
    if (params.tab) {
      router.setParams({ tab: nextTab });
    }
  };

  const step = giveStep;
  const setStep = setGiveStep;
  const {
    activeDraftId,
    editingItemId,
    photoUri,
    photoBase64,
    photoMimeType,
    analysisReport,
    activeReportTab,
    title,
    category,
    condition,
    location,
    clearByDeadline,
    description,
  } = giveDraft;

  const setActiveDraftId = (v: string | null) => patchGiveDraft({ activeDraftId: v });
  const setEditingItemId = (v: string | null) => patchGiveDraft({ editingItemId: v });
  const setPhotoUri = (v: string | null) => patchGiveDraft({ photoUri: v });
  const setPhotoBase64 = (v: string | null) => patchGiveDraft({ photoBase64: v });
  const setPhotoMimeType = (v: string) => patchGiveDraft({ photoMimeType: v });
  const setAnalysisReport = (v: ItemAnalysisResult | null) =>
    patchGiveDraft({ analysisReport: v });
  const setActiveReportTab = (v: ItemIntent) => patchGiveDraft({ activeReportTab: v });
  const setTitle = (v: string) => patchGiveDraft({ title: v });
  const setCategory = (v: ItemCategory) => patchGiveDraft({ category: v });
  const setCondition = (v: ItemCondition) => patchGiveDraft({ condition: v });
  const setLocation = (v: string) => patchGiveDraft({ location: v });
  const setClearByDeadline = (v: string) => patchGiveDraft({ clearByDeadline: v });
  const setDescription = (v: string) => patchGiveDraft({ description: v });

  const [isAnalysing, setIsAnalysing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const draftContextKey = `${step}|${activeReportTab}|${selectedIntent}|${photoUri ?? ''}`;
  const [savedDraftState, setSavedDraftState] = useState<{
    msg: string;
    key: string;
  } | null>(null);
  const savedDraftConfirm =
    savedDraftState && savedDraftState.key === draftContextKey ? savedDraftState.msg : null;

  const deadlinePresets = getDeadlinePresets();

  const lastAutoSavedSigRef = useRef<string>('');

  // Auto-save progress when user is on Report or Publish step so they never lose work
  useEffect(() => {
    if (!autoSaveEnabled || !currentUser || step === 'snap' || editingItemId) return;
    if (analysisReport?.isGeneralWaste) return;
    if (!title.trim() && !analysisReport && !photoUri) return;

    const intentForStep = step === 'report' ? activeReportTab : selectedIntent;
    const deadlineVal = selectedIntent === 'Donate' ? clearByDeadline : '';
    const sig = JSON.stringify([
      title.trim(),
      category,
      condition,
      intentForStep,
      location,
      deadlineVal,
      description,
      step,
      Boolean(analysisReport),
    ]);
    if (sig === lastAutoSavedSigRef.current) return;

    const timer = setTimeout(() => {
      lastAutoSavedSigRef.current = sig;
      const id = activeDraftId || `draft-${Date.now()}`;
      if (!activeDraftId) {
        patchGiveDraft({ activeDraftId: id });
      }
      void upsertSavedHistory({
        id,
        title: title.trim() || analysisReport?.title || 'Untitled Item',
        category,
        condition,
        intent: intentForStep,
        location,
        clearByDeadline: selectedIntent === 'Donate' ? clearByDeadline : undefined,
        description,
        photoUri: photoUri ?? undefined,
        photoBase64: photoBase64 ?? undefined,
        photoMimeType,
        report: analysisReport,
        step,
        savedMode: 'auto',
      }).catch(() => {});
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    autoSaveEnabled,
    currentUser,
    step,
    editingItemId,
    activeDraftId,
    title,
    category,
    condition,
    activeReportTab,
    selectedIntent,
    location,
    clearByDeadline,
    description,
    photoUri,
    photoBase64,
    photoMimeType,
    analysisReport,
    patchGiveDraft,
    upsertSavedHistory,
  ]);

  const runGeminiAnalysis = async (base64: string, mimeType: string) => {
    setIsAnalysing(true);
    setError(null);

    try {
      const result = await analyseItemPhoto({ base64, mimeType });
      const draftId = activeDraftId || `draft-${Date.now()}`;
      setActiveDraftId(draftId);
      setAnalysisReport(result);
      setActiveReportTab(result.recommendedIntent);
      setTitle(result.title);
      setCategory(result.category);
      setCondition(result.condition);
      setSelectedIntent(result.recommendedIntent);
      setDescription(result.description);
      setStep('report');

      if (autoSaveEnabled && !result.isGeneralWaste) {
        void upsertSavedHistory({
          id: draftId,
          title: result.title,
          category: result.category,
          condition: result.condition,
          intent: result.recommendedIntent,
          location,
          clearByDeadline: result.recommendedIntent === 'Donate' ? clearByDeadline : undefined,
          description: result.description,
          photoUri: photoUri ?? undefined,
          photoBase64: base64,
          photoMimeType: mimeType,
          report: result,
          step: 'report',
          savedMode: 'auto',
        }).catch(() => {});
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not analyse the photo right now.';
      setError(`Analysis failed: ${message}`);
    } finally {
      setIsAnalysing(false);
    }
  };

  const processSelectedAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setPhotoUri(asset.uri);
    const prepared = await prepareImageForGemini({
      uri: asset.uri,
      base64: asset.base64,
      mimeType: asset.mimeType || 'image/jpeg',
    });

    if (!prepared) {
      setError('Photo loaded, but could not read valid image data for analysis.');
      return;
    }

    setPhotoMimeType(prepared.mimeType);
    setPhotoBase64(prepared.base64);
    await runGeminiAnalysis(prepared.base64, prepared.mimeType);
  };

  const handleSnapPhoto = async () => {
    setError(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError('Camera permission is needed to snap an item, or choose from your library.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.65,
        base64: true,
      });

      if (!result.canceled && result.assets[0]) {
        await processSelectedAsset(result.assets[0]);
      }
    } catch {
      setError('Camera is unavailable on this device. Try Choose Photo instead.');
    }
  };

  const handlePickPhoto = async () => {
    setError(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError('Photo library permission is needed to pick an image.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.65,
        base64: true,
      });

      if (!result.canceled && result.assets[0]) {
        await processSelectedAsset(result.assets[0]);
      }
    } catch {
      setError('Could not open photo library. Please try again.');
    }
  };

  const handleReanalyse = async () => {
    if (!photoBase64) {
      setError('Snap or choose a photo first so Gemini can analyse it.');
      return;
    }
    await runGeminiAnalysis(photoBase64, photoMimeType);
  };

  const handleChoosePathAndContinue = () => {
    if (
      analysisReport &&
      (analysisReport.isGeneralWaste ||
        (activeReportTab === 'Donate' &&
          analysisReport.reports[activeReportTab].suitability === 'Not Ideal'))
    ) {
      setError(
        analysisReport.isGeneralWaste
          ? 'This item is general waste and cannot be listed or processed here.'
          : 'This item is not suitable for Donate. Try Repair, Reuse, or Recycle instead.'
      );
      return;
    }
    setError(null);
    setSelectedIntent(activeReportTab);
    setStep('form');
  };

  const handleResetFlow = () => {
    resetGiveDraft();
    setError(null);
  };

  const handleStartEditItem = (item: ReLifeItem) => {
    setEditingItemId(item.id);
    setActiveDraftId(null);
    setAnalysisReport(null);
    setPhotoUri(item.photoUri ?? null);
    setPhotoBase64(null);
    setTitle(item.title);
    setCategory(item.category);
    setCondition(item.condition);
    setSelectedIntent(item.intent);
    setLocation(item.location);
    setClearByDeadline(item.clearByDeadline ?? '');
    setDescription(item.description);
    setError(null);
    setStep('form');
    setTab('publish');
  };

  const handleCancelEdit = () => {
    handleResetFlow();
    setTab('history');
  };

  const handleSaveForLater = async () => {
    if (savingDraft) return;
    setSavingDraft(true);
    setError(null);
    setSavedDraftState(null);
    const id = activeDraftId || `draft-${Date.now()}`;
    setActiveDraftId(id);

    try {
      const saved = await upsertSavedHistory({
        id,
        title: title.trim() || analysisReport?.title || 'Untitled Item',
        category,
        condition,
        intent: step === 'report' ? activeReportTab : selectedIntent,
        location,
        clearByDeadline: selectedIntent === 'Donate' ? clearByDeadline : undefined,
        description,
        photoUri: photoUri ?? undefined,
        photoBase64: photoBase64 ?? undefined,
        photoMimeType,
        report: analysisReport,
        step: step === 'report' ? 'report' : 'form',
        savedMode: 'manual',
      });
      const msg = `Saved "${saved.title}" to Saved & History.`;
      setBanner(msg);
      setSavedDraftState({ msg, key: draftContextKey });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? `Could not save to History: ${err.message}`
          : 'Could not save this plan to History right now. Please try again.';
      setError(msg);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResumeSaved = (entry: SavedHistoryEntry) => {
    setActiveDraftId(entry.id);
    setPhotoUri(entry.photoUri ?? null);
    setPhotoBase64(entry.photoBase64 ?? null);
    setPhotoMimeType(entry.photoMimeType ?? 'image/jpeg');
    setAnalysisReport(entry.report ?? null);
    setActiveReportTab(entry.intent);
    setSelectedIntent(entry.intent);
    setTitle(entry.title);
    setCategory(entry.category);
    setCondition(entry.condition);
    setLocation(entry.location);
    setClearByDeadline(entry.clearByDeadline ?? '');
    setDescription(entry.description);
    setError(null);
    setStep(entry.step === 'report' && entry.report ? 'report' : 'form');
    setTab('publish');
  };

  const handlePublish = () => {
    if (!title.trim()) {
      setError('Please enter an item title.');
      return;
    }

    if (
      !editingItemId &&
      analysisReport &&
      (analysisReport.isGeneralWaste ||
        analysisReport.reports.Donate.suitability === 'Not Ideal')
    ) {
      setError(
        'This item was flagged as not suitable for donation and cannot be published.'
      );
      return;
    }

    if (editingItemId) {
      updateItem(editingItemId, {
        title,
        category,
        condition,
        intent: selectedIntent,
        location,
        clearByDeadline: selectedIntent === 'Donate' ? clearByDeadline : undefined,
        description,
        photoUri: photoUri ?? undefined,
      });
      const updatedTitle = title.trim();
      handleResetFlow();
      setBanner(`Updated "${updatedTitle}".`);
      setTab('history');
      return;
    }

    const { item: created, matchedOrgName } = addItem({
      title,
      category,
      condition,
      intent: 'Donate',
      location,
      clearByDeadline: clearByDeadline || undefined,
      description,
      photoUri: photoUri ?? undefined,
    });

    if (activeDraftId) {
      deleteSavedHistory(activeDraftId);
    }

    handleResetFlow();
    setBanner(
      matchedOrgName
        ? `Published "${created.title}" — Auto-matched with ${matchedOrgName} (Pending their confirmation).`
        : `Published "${created.title}" for donation.`
    );
    setTab('history');
  };

  if (!currentUser) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <RelifeHeader />
        <View style={styles.gateContainer}>
          <View style={styles.gateCard}>
            <View style={styles.gateIconWrap}>
              <Ionicons name="camera-outline" size={30} color={Palette.seaweed} />
            </View>
            <Text style={styles.pageTitle}>Sign in to give an item</Text>
            <Text style={styles.gateText}>
              Create an account or log in first so we can analyse your item and let
              organisations or neighbours reach you.
            </Text>
            <Pressable
              onPress={() =>
                openAuthModal({
                  defaultAccountType: 'user',
                  reason: 'Sign up or log in as an Individual to snap & give an item.',
                })
              }
              style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
              <Text style={styles.submitBtnText}>Sign up / Log in</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const myPublishedItems = items.filter(
    (item) =>
      item.intent === 'Donate' &&
      (item.publisherUid === currentUser.id ||
        (!item.publisherUid && item.publisherName === currentUser.name))
  );
  const myItemIds = new Set(myPublishedItems.map((i) => i.id));
  const incomingRequests = requests
    .filter((req) => myItemIds.has(req.itemId))
    .sort((a, b) => {
      if (a.requesterType === b.requesterType) return 0;
      return a.requesterType === 'organisation' ? -1 : 1;
    });

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <RelifeHeader />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <View style={styles.segmentRow}>
            <Pressable
              onPress={() => setTab('publish')}
              style={[styles.segmentBtn, tab === 'publish' && styles.segmentBtnActive]}>
              <Text
                style={[
                  styles.segmentText,
                  tab === 'publish' && styles.segmentTextActive,
                ]}>
                Snap &amp; Give
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTab('history')}
              style={[styles.segmentBtn, tab === 'history' && styles.segmentBtnActive]}>
              <Text
                style={[
                  styles.segmentText,
                  tab === 'history' && styles.segmentTextActive,
                ]}>
                Saved &amp; History ({savedHistory.length + myPublishedItems.length})
              </Text>
            </Pressable>
          </View>

          {banner ? (
            <View style={styles.banner}>
              <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
              <Text style={styles.bannerText}>{banner}</Text>
              <Pressable onPress={() => setBanner(null)}>
                <Ionicons name="close" size={18} color={Palette.muted} />
              </Pressable>
            </View>
          ) : null}

          {tab === 'publish' ? (
            <View style={styles.publishStack}>
              <View style={styles.stepperRow}>
                {[
                  { key: 'snap' as const, num: '1', label: 'Snap' },
                  { key: 'report' as const, num: '2', label: 'Report' },
                  { key: 'form' as const, num: '3', label: 'Publish' },
                ].map((s, idx) => {
                  const isCurrent = step === s.key;
                  const isDone =
                    (s.key === 'snap' && step !== 'snap') ||
                    (s.key === 'report' && step === 'form');
                  const canJump =
                    s.key === 'snap' ||
                    (s.key === 'report' && Boolean(analysisReport)) ||
                    (s.key === 'form' && !analysisReport?.isGeneralWaste);

                  return (
                    <Pressable
                      key={s.key}
                      disabled={!canJump}
                      onPress={() => {
                        if (canJump) setStep(s.key);
                      }}
                      style={styles.stepItem}>
                      <View
                        style={[
                          styles.stepCircle,
                          isCurrent && styles.stepCircleActive,
                          isDone && styles.stepCircleDone,
                        ]}>
                        {isDone ? (
                          <Ionicons name="checkmark" size={13} color={Palette.white} />
                        ) : (
                          <Text
                            style={[
                              styles.stepNum,
                              (isCurrent || isDone) && styles.stepNumActive,
                            ]}>
                            {s.num}
                          </Text>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.stepLabel,
                          (isCurrent || isDone) && styles.stepLabelActive,
                        ]}>
                        {s.label}
                      </Text>
                      {idx < 2 ? <View style={styles.stepLine} /> : null}
                    </Pressable>
                  );
                })}
              </View>

              {error ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {step === 'snap' ? (
                <View style={styles.snapCard}>
                  <Text style={styles.pageTitle}>Snap your item</Text>
                  <Text style={styles.stepSubtitle}>
                    Take or upload a photo. Gemini will generate a full report across Reuse,
                    Repair, Donate, and Recycle.
                  </Text>

                  {photoUri ? (
                    <View style={styles.previewWrap}>
                      <Image
                        source={{ uri: photoUri }}
                        style={styles.previewImage}
                        contentFit="cover"
                      />
                      <Pressable onPress={handleResetFlow} style={styles.clearPhotoBtn}>
                        <Ionicons name="close" size={16} color={Palette.white} />
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.snapDropzone}>
                      <View style={styles.snapIconCircle}>
                        <Ionicons name="camera-outline" size={32} color={Palette.seaweed} />
                      </View>
                      <Text style={styles.snapTitle}>Ready when you are</Text>
                      <Text style={styles.snapSubtitle}>
                        Good lighting helps Gemini detect condition and recommend the best
                        second-life path.
                      </Text>
                    </View>
                  )}

                  {isAnalysing ? (
                    <View style={styles.analysingCard}>
                      <ActivityIndicator size="large" color={Palette.seaweed} />
                      <Text style={styles.analysingTitle}>
                        Generating second-life report...
                      </Text>
                      <Text style={styles.analysingSub}>
                        Evaluating Reuse, Repair, Donate &amp; Recycle
                      </Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.snapActions}>
                        <Pressable
                          onPress={handleSnapPhoto}
                          style={({ pressed }) => [
                            styles.snapBtnPrimary,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="camera" size={18} color={Palette.white} />
                          <Text style={styles.snapBtnPrimaryText}>Snap Photo</Text>
                        </Pressable>

                        <Pressable
                          onPress={handlePickPhoto}
                          style={({ pressed }) => [
                            styles.snapBtnSecondary,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="images-outline" size={18} color={Palette.ink} />
                          <Text style={styles.snapBtnSecondaryText}>Choose Photo</Text>
                        </Pressable>
                      </View>

                      {photoBase64 ? (
                        <Pressable
                          onPress={handleReanalyse}
                          style={({ pressed }) => [
                            styles.secondaryOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="sparkles-outline" size={16} color={Palette.seaweed} />
                          <Text style={styles.secondaryOutlineBtnText}>
                            Generate Report with Gemini
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => setStep('form')}
                        style={({ pressed }) => [
                          styles.skipLinkBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Text style={styles.skipLinkText}>
                          Skip analysis &amp; fill listing manually &rarr;
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              ) : null}

              {step === 'report' && analysisReport ? (
                <>
                  <ItemReportView
                    photoUri={photoUri}
                    report={analysisReport}
                    activeTab={activeReportTab}
                    isAnalysing={isAnalysing}
                    autoSaveEnabled={autoSaveEnabled}
                    onSelectTab={setActiveReportTab}
                    onConfirmChoice={handleChoosePathAndContinue}
                    onSaveForLater={() => void handleSaveForLater()}
                    onSnapAnother={handleResetFlow}
                    onReanalyse={handleReanalyse}
                  />
                  {savedDraftConfirm ? (
                    <View style={styles.inlineSavedBox}>
                      <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
                      <Text style={styles.inlineSavedText}>{savedDraftConfirm}</Text>
                      <Pressable
                        onPress={() => setTab('history')}
                        style={({ pressed }) => [
                          styles.inlineHistoryBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Text style={styles.inlineHistoryBtnText}>View History &rarr;</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </>
              ) : null}

              {step === 'form' ? (
                <View style={styles.formCard}>
                  <View style={styles.formTopBar}>
                    <Pressable
                      onPress={() => {
                        if (editingItemId) {
                          handleCancelEdit();
                          return;
                        }
                        setStep(analysisReport ? 'report' : 'snap');
                      }}
                      style={({ pressed }) => [
                        styles.backPillBtn,
                        pressed && styles.pressed,
                      ]}>
                      <Ionicons name="arrow-back" size={16} color={Palette.seaweed} />
                      <Text style={styles.backLinkText}>
                        {editingItemId
                          ? 'Cancel Edit'
                          : analysisReport
                            ? 'Back to Report'
                            : 'Back to Snap'}
                      </Text>
                    </Pressable>

                    <View style={styles.chosenPathPill}>
                      <Text style={styles.chosenPathText}>{selectedIntent}</Text>
                    </View>
                  </View>

                  <Text style={styles.formHeading}>
                    {editingItemId
                      ? 'Edit Published Item'
                      : selectedIntent === 'Reuse'
                        ? 'Ways to Reuse This Item'
                        : selectedIntent === 'Repair'
                          ? 'Repair Guide & Nearby Spots'
                          : selectedIntent === 'Recycle'
                            ? 'Choose a Recycling Drop-Off'
                            : 'Finalize & Publish'}
                  </Text>

                  {photoUri ? (
                    <Image
                      source={{ uri: photoUri }}
                      style={styles.formPreviewImage}
                      contentFit="cover"
                    />
                  ) : null}

                  <View style={styles.field}>
                    <Text style={styles.label}>Second-Life Path</Text>
                    <View style={styles.wrapRow}>
                      {ALL_INTENTS.map((item) => {
                        const active = selectedIntent === item;
                        return (
                          <Pressable
                            key={item}
                            onPress={() => setSelectedIntent(item)}
                            style={[styles.chip, active && styles.chipSeaweedActive]}>
                            <Text
                              style={[
                                styles.chipText,
                                active && styles.chipTextWhite,
                              ]}>
                              {item}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {selectedIntent === 'Reuse' && !editingItemId ? (
                    <View style={styles.reuseGuideCard}>
                      <Text style={styles.reuseItemName}>
                        {title.trim() || analysisReport?.title || 'Your Item'}
                      </Text>
                      <Text style={styles.reuseSummary}>
                        {analysisReport?.reports.Reuse.summary ||
                          'No listing needed — here are practical ways you can reuse this item right away:'}
                      </Text>

                      <View style={styles.reuseList}>
                        {(analysisReport?.reports.Reuse.steps ?? DEFAULT_REUSE_IDEAS).map(
                          (idea, idx) => (
                            <View key={`reuse-${idx}`} style={styles.reuseRow}>
                              <View style={styles.reuseNumBadge}>
                                <Text style={styles.reuseNumText}>{idx + 1}</Text>
                              </View>
                              <Text style={styles.reuseIdeaText}>{idea}</Text>
                            </View>
                          )
                        )}
                      </View>

                      <View style={styles.safetyReminderBox}>
                        <Ionicons name="warning-outline" size={18} color="#9A5B00" />
                        <View style={styles.safetyReminderTextWrap}>
                          <Text style={styles.safetyReminderTitle}>
                            Safety &amp; Risk Reminder
                          </Text>
                          <Text style={styles.safetyReminderText}>
                            {analysisReport?.reports.Reuse.safetyNote ||
                              'Inspect for cracks, mould, worn coatings, or sharp edges before reusing. Avoid reusing scratched or ageing plastic containers for hot food or drinks.'}
                          </Text>
                        </View>
                      </View>

                      {analysisReport?.reports.Reuse.impact ? (
                        <View style={styles.impactNoteBox}>
                          <Ionicons name="leaf-outline" size={16} color={Palette.seaweed} />
                          <Text style={styles.impactNoteText}>
                            {analysisReport.reports.Reuse.impact}
                          </Text>
                        </View>
                      ) : null}

                      <Pressable
                        onPress={() => void handleSaveForLater()}
                        disabled={savingDraft}
                        style={({ pressed }) => [
                          styles.submitBtn,
                          savingDraft && { opacity: 0.7 },
                          pressed && styles.pressed,
                        ]}>
                        {savingDraft ? (
                          <ActivityIndicator size="small" color={Palette.white} />
                        ) : (
                          <Ionicons
                            name={savedDraftConfirm ? 'checkmark-circle' : 'bookmark-outline'}
                            size={18}
                            color={Palette.white}
                          />
                        )}
                        <Text style={styles.submitBtnText}>
                          {savingDraft
                            ? 'Saving to History...'
                            : savedDraftConfirm
                              ? 'Saved Reuse Ideas to History'
                              : 'Save Reuse Ideas to History'}
                        </Text>
                      </Pressable>

                      {savedDraftConfirm ? (
                        <View style={styles.inlineSavedBox}>
                          <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
                          <Text style={styles.inlineSavedText}>{savedDraftConfirm}</Text>
                          <Pressable
                            onPress={() => setTab('history')}
                            style={({ pressed }) => [
                              styles.inlineHistoryBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.inlineHistoryBtnText}>View History &rarr;</Text>
                          </Pressable>
                        </View>
                      ) : null}

                      <Pressable
                        onPress={handleResetFlow}
                        style={({ pressed }) => [
                          styles.secondaryOutlineBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons name="camera-outline" size={16} color={Palette.seaweed} />
                        <Text style={styles.secondaryOutlineBtnText}>
                          Done — Snap Another Item
                        </Text>
                      </Pressable>

                      {analysisReport ? (
                        <Pressable
                          onPress={() => setStep('report')}
                          style={({ pressed }) => [
                            styles.secondaryOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="arrow-back" size={16} color={Palette.seaweed} />
                          <Text style={styles.secondaryOutlineBtnText}>
                            Back to Report &amp; Change Option
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : selectedIntent === 'Repair' && !editingItemId ? (
                    <View style={styles.repairGuideWrap}>
                      {analysisReport?.reports.Repair ? (
                        <View style={styles.reuseGuideCard}>
                          <Text style={styles.reuseItemName}>
                            {title.trim() || analysisReport.title}
                          </Text>
                          <Text style={styles.reuseSummary}>
                            {analysisReport.reports.Repair.summary}
                          </Text>
                          <View style={styles.reuseList}>
                            {analysisReport.reports.Repair.steps.map((tip, idx) => (
                              <View key={`repair-${idx}`} style={styles.reuseRow}>
                                <View style={styles.reuseNumBadge}>
                                  <Text style={styles.reuseNumText}>{idx + 1}</Text>
                                </View>
                                <Text style={styles.reuseIdeaText}>{tip}</Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      ) : null}

                      <RepairLocationsPicker
                        category={category}
                        itemTitle={title || analysisReport?.title}
                        repairSuitability={analysisReport?.reports.Repair.suitability}
                        selectedLocation={location}
                        onSelectLocation={setLocation}
                      />

                      <Pressable
                        onPress={() => void handleSaveForLater()}
                        disabled={savingDraft}
                        style={({ pressed }) => [
                          styles.submitBtn,
                          savingDraft && { opacity: 0.7 },
                          pressed && styles.pressed,
                        ]}>
                        {savingDraft ? (
                          <ActivityIndicator size="small" color={Palette.white} />
                        ) : (
                          <Ionicons
                            name={savedDraftConfirm ? 'checkmark-circle' : 'bookmark-outline'}
                            size={18}
                            color={Palette.white}
                          />
                        )}
                        <Text style={styles.submitBtnText}>
                          {savingDraft
                            ? 'Saving to History...'
                            : savedDraftConfirm
                              ? 'Saved Repair Plan to History'
                              : 'Save Repair Plan to History'}
                        </Text>
                      </Pressable>

                      {savedDraftConfirm ? (
                        <View style={styles.inlineSavedBox}>
                          <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
                          <Text style={styles.inlineSavedText}>{savedDraftConfirm}</Text>
                          <Pressable
                            onPress={() => setTab('history')}
                            style={({ pressed }) => [
                              styles.inlineHistoryBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.inlineHistoryBtnText}>View History &rarr;</Text>
                          </Pressable>
                        </View>
                      ) : null}

                      <Pressable
                        onPress={handleResetFlow}
                        style={({ pressed }) => [
                          styles.secondaryOutlineBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons name="camera-outline" size={16} color={Palette.seaweed} />
                        <Text style={styles.secondaryOutlineBtnText}>
                          Done — Snap Another Item
                        </Text>
                      </Pressable>

                      {analysisReport ? (
                        <Pressable
                          onPress={() => setStep('report')}
                          style={({ pressed }) => [
                            styles.secondaryOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="arrow-back" size={16} color={Palette.seaweed} />
                          <Text style={styles.secondaryOutlineBtnText}>
                            Back to Report &amp; Change Option
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => {
                          setLocation('');
                          setSelectedIntent('Recycle');
                        }}
                        style={({ pressed }) => [
                          styles.secondaryOutlineBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons name="leaf-outline" size={16} color={Palette.seaweed} />
                        <Text style={styles.secondaryOutlineBtnText}>
                          Beyond repair? Where to recycle instead &rarr;
                        </Text>
                      </Pressable>
                    </View>
                  ) : selectedIntent === 'Recycle' && !editingItemId ? (
                    <View style={styles.repairGuideWrap}>
                      {analysisReport?.reports.Recycle ? (
                        <View style={styles.reuseGuideCard}>
                          <Text style={styles.reuseItemName}>
                            {title.trim() || analysisReport.title}
                          </Text>
                          <Text style={styles.reuseSummary}>
                            {analysisReport.reports.Recycle.summary}
                          </Text>
                          <View style={styles.reuseList}>
                            {analysisReport.reports.Recycle.steps.map((tip, idx) => (
                              <View key={`recycle-${idx}`} style={styles.reuseRow}>
                                <View style={styles.reuseNumBadge}>
                                  <Text style={styles.reuseNumText}>{idx + 1}</Text>
                                </View>
                                <Text style={styles.reuseIdeaText}>{tip}</Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      ) : null}

                      <RecycleLocationsPicker
                        category={category}
                        itemTitle={title || analysisReport?.title}
                        selectedLocation={location}
                        onSelectLocation={setLocation}
                      />

                      <Pressable
                        onPress={() => void handleSaveForLater()}
                        disabled={savingDraft}
                        style={({ pressed }) => [
                          styles.submitBtn,
                          savingDraft && { opacity: 0.7 },
                          pressed && styles.pressed,
                        ]}>
                        {savingDraft ? (
                          <ActivityIndicator size="small" color={Palette.white} />
                        ) : (
                          <Ionicons
                            name={savedDraftConfirm ? 'checkmark-circle' : 'bookmark-outline'}
                            size={18}
                            color={Palette.white}
                          />
                        )}
                        <Text style={styles.submitBtnText}>
                          {savingDraft
                            ? 'Saving to History...'
                            : savedDraftConfirm
                              ? 'Saved Recycling Plan to History'
                              : 'Save Recycling Plan to History'}
                        </Text>
                      </Pressable>

                      {savedDraftConfirm ? (
                        <View style={styles.inlineSavedBox}>
                          <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
                          <Text style={styles.inlineSavedText}>{savedDraftConfirm}</Text>
                          <Pressable
                            onPress={() => setTab('history')}
                            style={({ pressed }) => [
                              styles.inlineHistoryBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.inlineHistoryBtnText}>View History &rarr;</Text>
                          </Pressable>
                        </View>
                      ) : null}

                      <Pressable
                        onPress={handleResetFlow}
                        style={({ pressed }) => [
                          styles.secondaryOutlineBtn,
                          pressed && styles.pressed,
                        ]}>
                        <Ionicons name="camera-outline" size={16} color={Palette.seaweed} />
                        <Text style={styles.secondaryOutlineBtnText}>
                          Done — Snap Another Item
                        </Text>
                      </Pressable>

                      {analysisReport ? (
                        <Pressable
                          onPress={() => setStep('report')}
                          style={({ pressed }) => [
                            styles.secondaryOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="arrow-back" size={16} color={Palette.seaweed} />
                          <Text style={styles.secondaryOutlineBtnText}>
                            Back to Report &amp; Change Option
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : (
                    <>
                      <View style={styles.field}>
                        <Text style={styles.label}>Item Title *</Text>
                        <TextInput
                          value={title}
                          onChangeText={(v) => {
                            setTitle(v);
                            if (error) setError(null);
                          }}
                          placeholder="e.g., Wooden Study Desk"
                          placeholderTextColor={Palette.muted}
                          style={styles.input}
                        />
                      </View>

                      <View style={styles.field}>
                        <Text style={styles.label}>Category</Text>
                        <View style={styles.wrapRow}>
                          {CATEGORIES.map((cat) => {
                            const active = category === cat;
                            return (
                              <Pressable
                                key={cat}
                                onPress={() => setCategory(cat)}
                                style={[styles.chip, active && styles.chipTealActive]}>
                                <Text
                                  style={[
                                    styles.chipText,
                                    active && styles.chipTextWhite,
                                  ]}>
                                  {cat}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>

                      <View style={styles.field}>
                        <Text style={styles.label}>Condition</Text>
                        <View style={styles.wrapRow}>
                          {CONDITIONS.map((cond) => {
                            const active = condition === cond;
                            return (
                              <Pressable
                                key={cond}
                                onPress={() => setCondition(cond)}
                                style={[styles.chip, active && styles.chipMintActive]}>
                                <Text
                                  style={[
                                    styles.chipText,
                                    active && { color: Palette.ink },
                                  ]}>
                                  {cond}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>

                      {selectedIntent === 'Donate' ? (
                        <View style={styles.deadlineCard}>
                          <View style={styles.deadlineHeaderRow}>
                            <Ionicons name="time-outline" size={16} color={Palette.seaweed} />
                            <Text style={styles.label}>Aim to clear by (Deadline)</Text>
                          </View>
                          <Text style={styles.deadlineHint}>
                            Set a target date so organisations know when to collect this item.
                          </Text>
                          <View style={styles.wrapRow}>
                            {deadlinePresets.map((preset) => {
                              const active = clearByDeadline === preset.value;
                              return (
                                <Pressable
                                  key={preset.label}
                                  onPress={() => setClearByDeadline(preset.value)}
                                  style={[styles.chip, active && styles.chipSeaweedActive]}>
                                  <Text
                                    style={[
                                      styles.chipText,
                                      active && styles.chipTextWhite,
                                    ]}>
                                    {preset.label} ({preset.value})
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                          <TextInput
                            value={clearByDeadline}
                            onChangeText={setClearByDeadline}
                            placeholder="Or type a custom date (e.g., 20 Dec 2026)"
                            placeholderTextColor={Palette.muted}
                            style={styles.input}
                          />
                        </View>
                      ) : null}

                      <View style={styles.field}>
                        <Text style={styles.label}>Pickup Location</Text>
                        <LocationAutocomplete
                          value={location}
                          onChangeText={setLocation}
                          placeholder="Search Singapore address, MRT, mall, or postal..."
                        />
                      </View>

                      <View style={styles.field}>
                        <Text style={styles.label}>Description</Text>
                        <TextInput
                          value={description}
                          onChangeText={setDescription}
                          placeholder="Describe the item, dimensions, pickup notes..."
                          placeholderTextColor={Palette.muted}
                          multiline
                          numberOfLines={4}
                          textAlignVertical="top"
                          style={[styles.input, styles.textArea]}
                        />
                      </View>

                      <Pressable
                        onPress={handlePublish}
                        style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={18}
                          color={Palette.white}
                        />
                        <Text style={styles.submitBtnText}>
                          {editingItemId ? 'Save Changes' : 'Publish Donation'}
                        </Text>
                      </Pressable>

                      {editingItemId ? (
                        <Pressable
                          onPress={handleCancelEdit}
                          style={({ pressed }) => [
                            styles.secondaryOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.secondaryOutlineBtnText}>Cancel Edit</Text>
                        </Pressable>
                      ) : (
                        <>
                          <Pressable
                            onPress={() => void handleSaveForLater()}
                            disabled={savingDraft}
                            style={({ pressed }) => [
                              styles.secondaryOutlineBtn,
                              savingDraft && { opacity: 0.7 },
                              pressed && styles.pressed,
                            ]}>
                            {savingDraft ? (
                              <ActivityIndicator size="small" color={Palette.seaweed} />
                            ) : (
                              <Ionicons
                                name={savedDraftConfirm ? 'checkmark-circle' : 'bookmark-outline'}
                                size={16}
                                color={Palette.seaweed}
                              />
                            )}
                            <Text style={styles.secondaryOutlineBtnText}>
                              {savingDraft
                                ? 'Saving to History...'
                                : savedDraftConfirm
                                  ? 'Saved Draft to History'
                                  : 'Save Draft for Later'}
                            </Text>
                          </Pressable>

                          {savedDraftConfirm ? (
                            <View style={styles.inlineSavedBox}>
                              <Ionicons name="checkmark-circle" size={18} color={Palette.seaweed} />
                              <Text style={styles.inlineSavedText}>{savedDraftConfirm}</Text>
                              <Pressable
                                onPress={() => setTab('history')}
                                style={({ pressed }) => [
                                  styles.inlineHistoryBtn,
                                  pressed && styles.pressed,
                                ]}>
                                <Text style={styles.inlineHistoryBtnText}>View History &rarr;</Text>
                              </Pressable>
                            </View>
                          ) : null}

                          {analysisReport ? (
                            <Pressable
                              onPress={() => setStep('report')}
                              style={({ pressed }) => [
                                styles.secondaryOutlineBtn,
                                pressed && styles.pressed,
                              ]}>
                              <Ionicons
                                name="arrow-back"
                                size={16}
                                color={Palette.seaweed}
                              />
                              <Text style={styles.secondaryOutlineBtnText}>
                                Back to Report &amp; Change Option
                              </Text>
                            </Pressable>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.manageSection}>
              <Text style={styles.sectionHeading}>
                My Published Donations ({myPublishedItems.length})
              </Text>

              {myPublishedItems.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No donations published yet. Only items chosen for Donate are posted publicly.
                  </Text>
                </View>
              ) : (
                <View style={styles.cardList}>
                  {myPublishedItems.map((item) => (
                    <View key={item.id} style={styles.card}>
                      {item.photoUri ? (
                        <Image
                          source={{ uri: item.photoUri }}
                          style={styles.cardThumb}
                          contentFit="cover"
                        />
                      ) : null}
                      <View style={styles.cardTop}>
                        <View
                          style={[
                            styles.badge,
                            item.status === 'available'
                              ? styles.badgeMint
                              : styles.badgeGray,
                          ]}>
                          <Text style={styles.badgeText}>{item.status}</Text>
                        </View>
                        <Text style={styles.metaText}>
                          {item.intent} &middot; {item.category}
                        </Text>
                      </View>
                      <Text style={styles.cardTitle}>{item.title}</Text>
                      <Text style={styles.description}>
                        {item.description || 'No description provided.'}
                      </Text>
                      {item.clearByDeadline ? (
                        <View style={styles.deadlineTag}>
                          <Ionicons name="time-outline" size={14} color={Palette.seaweed} />
                          <Text style={styles.deadlineTagText}>
                            Aim to clear by {item.clearByDeadline}
                          </Text>
                        </View>
                      ) : null}
                      <View style={styles.cardBottom}>
                        <View style={styles.locationMetaWrap}>
                          <Text style={styles.metaText}>{item.condition}</Text>
                          {item.location ? (
                            <Pressable
                              onPress={() => openInGoogleMaps(item.location)}
                              style={({ pressed }) => [
                                styles.mapInlineBtn,
                                pressed && styles.pressed,
                              ]}>
                              <Ionicons
                                name="location-outline"
                                size={14}
                                color={Palette.seaweed}
                              />
                              <Text style={styles.mapInlineText} numberOfLines={1}>
                                {item.location}
                              </Text>
                            </Pressable>
                          ) : (
                            <Text style={styles.metaText}>&middot; N/A</Text>
                          )}
                        </View>
                        <View style={styles.cardBtnGroup}>
                          <Pressable
                            onPress={() => handleStartEditItem(item)}
                            style={({ pressed }) => [
                              styles.editBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Ionicons name="create-outline" size={14} color={Palette.seaweed} />
                            <Text style={styles.editBtnText}>Edit</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => deleteItem(item.id)}
                            style={({ pressed }) => [
                              styles.removeBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.removeBtnText}>Delete</Text>
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <View style={[styles.autoSaveCard, { marginTop: 10 }]}>
                <View style={styles.autoSaveTextWrap}>
                  <Text style={styles.autoSaveTitle}>Auto-save scans &amp; drafts</Text>
                  <Text style={styles.autoSaveSub}>
                    Automatically save your Gemini report &amp; progress if you step away.
                  </Text>
                </View>
                <Switch
                  value={autoSaveEnabled}
                  onValueChange={setAutoSaveEnabled}
                  trackColor={{ false: Palette.border, true: Palette.mintLeaf }}
                  thumbColor={autoSaveEnabled ? Palette.seaweed : Palette.white}
                />
              </View>

              <Text style={styles.sectionHeading}>
                Saved Drafts &amp; Reports ({savedHistory.length})
              </Text>

              {savedHistory.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No saved drafts yet. Snap an item or tap &ldquo;Save for Later&rdquo; to
                    pick up right where you left off.
                  </Text>
                </View>
              ) : (
                <View style={styles.cardList}>
                  {savedHistory.map((entry) => (
                    <View key={entry.id} style={styles.card}>
                      {entry.photoUri ? (
                        <Image
                          source={{ uri: entry.photoUri }}
                          style={styles.cardThumb}
                          contentFit="cover"
                        />
                      ) : null}
                      <View style={styles.cardTop}>
                        <View
                          style={[
                            styles.badge,
                            entry.savedMode === 'auto' ? styles.badgeTeal : styles.badgeMint,
                          ]}>
                          <Text style={styles.badgeText}>
                            {entry.savedMode === 'auto' ? 'Auto-saved' : 'Saved'}
                          </Text>
                        </View>
                        <Text style={styles.metaText}>
                          {entry.intent} &middot; {entry.category}
                        </Text>
                      </View>
                      <Text style={styles.cardTitle}>{entry.title}</Text>
                      {entry.description ? (
                        <Text style={styles.description} numberOfLines={2}>
                          {entry.description}
                        </Text>
                      ) : null}
                      <Text style={styles.metaText}>
                        Last saved {new Date(entry.updatedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                      <View style={styles.actionRow}>
                        <Pressable
                          onPress={() => handleResumeSaved(entry)}
                          style={({ pressed }) => [
                            styles.approveBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.approveBtnText}>Continue &rarr;</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => deleteSavedHistory(entry.id)}
                          style={({ pressed }) => [
                            styles.removeBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.removeBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <Text style={[styles.sectionHeading, { marginTop: 10 }]}>
                Incoming Requests ({incomingRequests.length})
              </Text>
              <Text style={styles.priorityNote}>
                Organisations are prioritized first; if unclaimed before the deadline,
                individual user requests are next in line.
              </Text>

              {incomingRequests.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No requests received on your donations yet.
                  </Text>
                </View>
              ) : (
                <View style={styles.cardList}>
                  {incomingRequests.map((req) => (
                    <View key={req.id} style={styles.card}>
                      <View style={styles.cardTop}>
                        <Text style={styles.cardTitle}>{req.itemTitle}</Text>
                        <View
                          style={[
                            styles.badge,
                            req.status === 'approved'
                              ? styles.badgeMint
                              : req.status === 'declined'
                                ? styles.badgeDeclined
                                : styles.badgeTeal,
                          ]}>
                          <Text
                            style={[
                              styles.badgeText,
                              req.status === 'declined' && { color: Palette.danger },
                            ]}>
                            {req.status}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.priorityRow}>
                        <View
                          style={[
                            styles.priorityBadge,
                            req.requesterType === 'organisation'
                              ? styles.priorityBadgeOrg
                              : styles.priorityBadgeUser,
                          ]}>
                          <Text
                            style={[
                              styles.priorityBadgeText,
                              req.requesterType === 'organisation' && { color: Palette.white },
                            ]}>
                            {req.isAutoMatch
                              ? 'Auto-Matched · Organisation'
                              : req.requesterType === 'organisation'
                                ? 'Priority · Organisation'
                                : 'After Deadline · Individual'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.metaText}>
                        Requested by {req.requesterName}
                      </Text>
                      {req.message ? (
                        <Text style={styles.quote}>&ldquo;{req.message}&rdquo;</Text>
                      ) : null}
                      {req.status === 'pending' && req.isAutoMatch ? (
                        <Text style={styles.autoMatchWaitText}>
                          Waiting for {req.requesterName} to confirm whether to continue.
                        </Text>
                      ) : req.status === 'pending' ? (
                        <View style={styles.actionRow}>
                          <Pressable
                            onPress={() => updateRequestStatus(req.id, 'approved')}
                            style={({ pressed }) => [
                              styles.approveBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.approveBtnText}>Approve</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => updateRequestStatus(req.id, 'declined')}
                            style={({ pressed }) => [
                              styles.declineBtn,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.declineBtnText}>Decline</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.white,
  },
  gateContainer: {
    flex: 1,
    backgroundColor: Palette.surfaceTint,
    padding: 20,
    justifyContent: 'center',
  },
  gateCard: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
    padding: 24,
    gap: 14,
    alignItems: 'center',
  },
  gateIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gateText: {
    fontSize: 15,
    lineHeight: 22,
    color: Palette.muted,
    textAlign: 'center',
  },
  scroll: {
    flex: 1,
    backgroundColor: Palette.surfaceTint,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 14,
  },
  pageTitle: {
    fontFamily: Fonts.serif,
    fontSize: 26,
    fontWeight: '700',
    color: Palette.ink,
  },
  stepSubtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: Palette.muted,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: Palette.seaweed,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.muted,
  },
  segmentTextActive: {
    color: Palette.white,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1.5,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleActive: {
    backgroundColor: Palette.seaweed,
    borderColor: Palette.seaweed,
  },
  stepCircleDone: {
    backgroundColor: Palette.lightSeaGreen,
    borderColor: Palette.lightSeaGreen,
  },
  stepNum: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.muted,
  },
  stepNumActive: {
    color: Palette.white,
  },
  stepLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.muted,
  },
  stepLabelActive: {
    color: Palette.ink,
  },
  stepLine: {
    flex: 1,
    height: 1.5,
    backgroundColor: Palette.border,
    marginHorizontal: 6,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 12,
    padding: 12,
  },
  bannerText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: Palette.ink,
  },
  publishStack: {
    gap: 14,
  },
  snapCard: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
    padding: 20,
    gap: 14,
  },
  snapDropzone: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Palette.mintLeaf,
    borderRadius: 16,
    paddingVertical: 30,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  snapIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Palette.ink,
  },
  snapSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Palette.muted,
    textAlign: 'center',
    maxWidth: 300,
  },
  previewWrap: {
    position: 'relative',
    borderRadius: 14,
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: 220,
    borderRadius: 14,
  },
  clearPhotoBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(11, 46, 39, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  analysingCard: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  analysingTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
  },
  analysingSub: {
    fontSize: 13,
    color: Palette.muted,
    textAlign: 'center',
  },
  snapActions: {
    flexDirection: 'row',
    gap: 10,
  },
  snapBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.seaweed,
    paddingVertical: 13,
    borderRadius: 999,
  },
  snapBtnPrimaryText: {
    color: Palette.white,
    fontSize: 14,
    fontWeight: '600',
  },
  snapBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.mintLeaf,
    paddingVertical: 13,
    borderRadius: 999,
  },
  snapBtnSecondaryText: {
    color: Palette.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: Palette.seaweed,
    borderRadius: 999,
    paddingVertical: 11,
  },
  secondaryOutlineBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  skipLinkBtn: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  skipLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.muted,
  },
  formCard: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 16,
    padding: 18,
    gap: 16,
  },
  formTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  backPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.seaweed,
  },
  backLinkText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  chosenPathPill: {
    backgroundColor: Palette.mintLeaf,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chosenPathText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.ink,
  },
  formHeading: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    fontWeight: '700',
    color: Palette.ink,
    marginTop: -4,
  },
  formPreviewImage: {
    width: '100%',
    height: 150,
    borderRadius: 12,
  },
  reuseGuideCard: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  repairGuideWrap: {
    gap: 14,
  },
  reuseItemName: {
    fontFamily: Fonts.serif,
    fontSize: 19,
    fontWeight: '700',
    color: Palette.ink,
  },
  reuseSummary: {
    fontSize: 14,
    lineHeight: 21,
    color: Palette.muted,
  },
  reuseList: {
    gap: 10,
  },
  reuseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  reuseNumBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Palette.seaweed,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  reuseNumText: {
    color: Palette.white,
    fontSize: 12,
    fontWeight: '700',
  },
  reuseIdeaText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.ink,
  },
  safetyReminderBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: '#FFF8EC',
    borderWidth: 1,
    borderColor: '#F3D299',
    borderRadius: 12,
    padding: 12,
  },
  safetyReminderTextWrap: {
    flex: 1,
    gap: 2,
  },
  safetyReminderTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7A4700',
  },
  safetyReminderText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#633B00',
  },
  impactNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 10,
    padding: 10,
  },
  impactNoteText: {
    flex: 1,
    fontSize: 13,
    color: Palette.ink,
    fontWeight: '500',
  },
  errorBox: {
    backgroundColor: Palette.dangerBg,
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: Palette.danger,
    fontSize: 14,
    fontWeight: '600',
  },
  field: {
    gap: 8,
  },
  deadlineCard: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  deadlineHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  deadlineHint: {
    fontSize: 13,
    color: Palette.muted,
    marginTop: -4,
  },
  deadlineTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(89, 201, 165, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  deadlineTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.ink,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mapLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  mapLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  locationMetaWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginRight: 8,
  },
  mapInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  mapInlineText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
    textDecorationLine: 'underline',
    flexShrink: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.ink,
  },
  input: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Palette.ink,
  },
  textArea: {
    minHeight: 96,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  chipSeaweedActive: {
    backgroundColor: Palette.seaweed,
    borderColor: Palette.seaweed,
  },
  chipTealActive: {
    backgroundColor: Palette.lightSeaGreen,
    borderColor: Palette.lightSeaGreen,
  },
  chipMintActive: {
    backgroundColor: Palette.mintLeaf,
    borderColor: Palette.mintLeaf,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.muted,
  },
  chipTextWhite: {
    color: Palette.white,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.seaweed,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 999,
    marginTop: 4,
    alignSelf: 'stretch',
  },
  submitBtnText: {
    color: Palette.white,
    fontSize: 15,
    fontWeight: '600',
  },
  manageSection: {
    gap: 12,
  },
  autoSaveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 14,
    padding: 14,
  },
  autoSaveTextWrap: {
    flex: 1,
    gap: 2,
  },
  autoSaveTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
  },
  autoSaveSub: {
    fontSize: 13,
    color: Palette.muted,
    lineHeight: 18,
  },
  sectionHeading: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    color: Palette.ink,
  },
  priorityNote: {
    fontSize: 13,
    lineHeight: 19,
    color: Palette.muted,
    marginTop: -6,
  },
  priorityRow: {
    flexDirection: 'row',
    marginTop: 2,
  },
  priorityBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  priorityBadgeOrg: {
    backgroundColor: Palette.seaweed,
  },
  priorityBadgeUser: {
    backgroundColor: 'rgba(89, 201, 165, 0.25)',
  },
  priorityBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.ink,
  },
  cardList: {
    gap: 12,
  },
  card: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 14,
    padding: 16,
    gap: 6,
  },
  cardThumb: {
    width: '100%',
    height: 140,
    borderRadius: 10,
    marginBottom: 6,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeMint: {
    backgroundColor: Palette.mintLeaf,
  },
  badgeTeal: {
    backgroundColor: 'rgba(0, 188, 175, 0.18)',
  },
  badgeGray: {
    backgroundColor: '#ECEFF1',
  },
  badgeDeclined: {
    backgroundColor: Palette.dangerBg,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.ink,
    textTransform: 'capitalize',
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Palette.ink,
    flexShrink: 1,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    color: Palette.ink,
  },
  metaText: {
    fontSize: 13,
    color: Palette.muted,
  },
  quote: {
    fontSize: 14,
    fontStyle: 'italic',
    color: Palette.ink,
  },
  autoMatchWaitText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
    marginTop: 4,
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  cardBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.seaweed,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  editBtnText: {
    color: Palette.seaweed,
    fontSize: 13,
    fontWeight: '600',
  },
  removeBtn: {
    backgroundColor: Palette.dangerBg,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  removeBtnText: {
    color: Palette.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  approveBtn: {
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  approveBtnText: {
    color: Palette.white,
    fontSize: 13,
    fontWeight: '600',
  },
  declineBtn: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
  },
  declineBtnText: {
    color: Palette.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyBox: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Palette.mintLeaf,
    borderRadius: 14,
    padding: 22,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: Palette.muted,
    textAlign: 'center',
  },
  inlineSavedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inlineSavedText: {
    flex: 1,
    minWidth: 160,
    fontSize: 13,
    fontWeight: '600',
    color: Palette.ink,
  },
  inlineHistoryBtn: {
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  inlineHistoryBtnText: {
    color: Palette.white,
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
