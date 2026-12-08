import { Ionicons } from '@expo/vector-icons';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RelifeHeader } from '@/components/relife-header';
import { Fonts, MaxContentWidth, Palette } from '@/constants/theme';
import {
  ItemCategory,
  ItemCondition,
  ItemIntent,
  useReLifeStore,
} from '@/context/relife-store';
import {
  ALL_INTENTS,
  analyseLiveVideoFrame,
  ItemAnalysisResult,
  LiveCallAssessment,
  LiveVerdict,
  PathReport,
  prepareImageForGemini,
} from '@/services/gemini-analyser';

const QUICK_QUESTIONS = [
  'Can this be donated?',
  'Is it worth repairing?',
  'How do I recycle this?',
  'Any reuse ideas?',
];

const VERDICT_COLORS: Record<LiveVerdict, { bg: string; text: string; icon: string }> = {
  Reuse: { bg: '#19B596', text: '#FFFFFF', icon: 'refresh-outline' },
  Repair: { bg: '#F59E0B', text: '#FFFFFF', icon: 'build-outline' },
  Donate: { bg: '#00BCAF', text: '#FFFFFF', icon: 'heart-outline' },
  Recycle: { bg: '#3B82F6', text: '#FFFFFF', icon: 'leaf-outline' },
  Dispose: { bg: '#DC2626', text: '#FFFFFF', icon: 'close-circle-outline' },
};

const DEMO_ASSESSMENTS: LiveCallAssessment[] = [
  {
    itemDetected: 'Household Item (Demo)',
    verdict: 'Donate',
    canDonate: true,
    canRecycle: true,
    confidence: 'High',
    spokenResponse:
      'This looks like it is still in great usable shape! Donating it to a local community group or orphanage is the best way to give it a second life.',
    quickTips: [
      'Wipe it clean before handoff',
      'List it on the Give tab so organisations can request it',
    ],
  },
  {
    itemDetected: 'Worn Item (Demo)',
    verdict: 'Repair',
    canDonate: false,
    canRecycle: true,
    confidence: 'Medium',
    spokenResponse:
      'With a quick fix, this item has plenty of life left. Tightening or replacing the worn part will keep it out of landfill.',
    quickTips: [
      'Check if screws or hinges just need tightening',
      'Test that it works safely before using it again',
    ],
  },
  {
    itemDetected: 'Non-Recyclable Waste (Demo)',
    verdict: 'Dispose',
    canDonate: false,
    canRecycle: false,
    confidence: 'High',
    spokenResponse:
      'This item cannot be recycled or donated due to mixed or contaminated materials. Please dispose of it safely in general waste.',
    quickTips: [
      'Do not place it in the recycling bin to avoid contaminating other recyclables',
      'Dispose of it in general household waste',
    ],
  },
];

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function inferCategoryFromText(text: string): ItemCategory {
  const lower = text.toLowerCase();
  if (
    /(chair|desk|table|sofa|couch|shelf|cabinet|bed|stool|wardrobe|furniture|drawer)/.test(lower)
  ) {
    return 'Furniture';
  }
  if (
    /(phone|laptop|tablet|charger|cable|fan|kettle|rice cooker|microwave|tv|camera|speaker|headphone|appliance|electronic|toaster|lamp)/.test(
      lower
    )
  ) {
    return 'Electronics';
  }
  if (
    /(shirt|pant|jeans|dress|jacket|coat|shoe|sneaker|cloth|apparel|bag|backpack|hat|scarf|towel)/.test(
      lower
    )
  ) {
    return 'Clothing';
  }
  if (/(book|novel|textbook|notebook|magazine|storybook|comic|dictionary)/.test(lower)) {
    return 'Books';
  }
  if (/(bike|bicycle|racket|ball|yoga|dumbbell|skateboard|helmet|camp|tent|sport)/.test(lower)) {
    return 'Sports & Outdoors';
  }
  return 'Other';
}

function buildReportFromLiveAssessment(assessment: LiveCallAssessment): ItemAnalysisResult {
  const isGeneralWaste =
    assessment.verdict === 'Dispose' ||
    (!assessment.canRecycle && !assessment.canDonate && assessment.verdict === 'Recycle');
  const recommendedIntent: ItemIntent =
    assessment.verdict === 'Dispose' ? 'Recycle' : assessment.verdict;
  const category = inferCategoryFromText(
    `${assessment.itemDetected} ${assessment.spokenResponse}`
  );
  const condition: ItemCondition =
    assessment.verdict === 'Donate' || assessment.verdict === 'Reuse' ? 'Good' : 'Fair';
  const steps =
    assessment.quickTips.length > 0
      ? assessment.quickTips.slice(0, 4)
      : [
          isGeneralWaste
            ? 'Dispose of this item in a general waste bin to avoid contaminating recyclables.'
            : `Clean and inspect the item before proceeding with ${recommendedIntent.toLowerCase()}.`,
        ];

  const reports = {} as Record<ItemIntent, PathReport>;
  for (const intent of ALL_INTENTS) {
    let suitability: PathReport['suitability'] = 'Possible';
    if (isGeneralWaste) {
      suitability = 'Not Ideal';
    } else if (intent === recommendedIntent) {
      suitability = 'Best Match';
    } else if (intent === 'Donate') {
      suitability = assessment.canDonate ? 'Good Option' : 'Not Ideal';
    } else if (intent === 'Recycle') {
      suitability = assessment.canRecycle ? 'Good Option' : 'Not Ideal';
    }

    const defaultSafety =
      intent === 'Reuse'
        ? 'Inspect for cracks, mould, worn coatings, or sharp edges before reusing.'
        : intent === 'Repair'
          ? 'Unplug powered items and test safely or visit a qualified repair spot.'
          : 'Clean the item and check for leaks or hazardous components before handoff.';

    reports[intent] = {
      intent,
      suitability,
      summary:
        intent === recommendedIntent || isGeneralWaste
          ? assessment.spokenResponse
          : `Alternative ${intent.toLowerCase()} option from your Live AI Video Call scan.`,
      steps:
        intent === recommendedIntent || isGeneralWaste
          ? steps
          : [`Consider ${intent.toLowerCase()} if it suits your item's condition.`],
      impact: isGeneralWaste
        ? 'Proper general waste disposal protects Singapore recycling streams from contamination.'
        : 'Extends item lifespan and keeps usable materials out of landfill.',
      safetyNote: defaultSafety,
    };
  }

  const tipsLine =
    assessment.quickTips.length > 0 ? ` Tips: ${assessment.quickTips.join(' • ')}` : '';

  return {
    title: assessment.itemDetected.trim() || 'Scanned Item',
    category,
    condition,
    recommendedIntent,
    isGeneralWaste,
    disposalAdvice: assessment.spokenResponse,
    description: `${assessment.spokenResponse}${tipsLine}`.trim(),
    reports,
  };
}

export default function AICallScreen() {
  const router = useRouter();
  const {
    currentUser,
    setSelectedIntent,
    setGiveStep,
    patchGiveDraft,
    upsertSavedHistory,
    openAuthModal,
  } = useReLifeStore();
  const [permission, requestPermission] = useCameraPermissions();

  const cameraRef = useRef<CameraView | null>(null);
  const isAnalysingRef = useRef(false);
  const demoIndexRef = useRef(0);
  const pendingSaveAfterAuthRef = useRef(false);

  const [inCall, setInCall] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [muted, setMuted] = useState(false);
  const [autoScan, setAutoScan] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);

  const [analysing, setAnalysing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [assessment, setAssessment] = useState<LiveCallAssessment | null>(null);
  const [lastScanFrame, setLastScanFrame] = useState<{
    uri?: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [savingToHistory, setSavingToHistory] = useState(false);
  const [savedHistoryId, setSavedHistoryId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [missingKey, setMissingKey] = useState(false);

  const speakText = useCallback(
    (text: string) => {
      Speech.stop();
      if (muted) return;
      setSpeaking(true);
      Speech.speak(text, {
        language: 'en-US',
        rate: 1.0,
        onDone: () => setSpeaking(false),
        onStopped: () => setSpeaking(false),
        onError: () => setSpeaking(false),
      });
    },
    [muted]
  );

  const captureAndAnalyse = useCallback(
    async (customQuestion?: string) => {
      if (isAnalysingRef.current || !cameraRef.current) return;

      isAnalysingRef.current = true;
      setAnalysing(true);
      setCallError(null);

      try {
        const photo = await cameraRef.current.takePictureAsync({
          base64: true,
          quality: 0.4,
          shutterSound: false,
        });

        const prepared = await prepareImageForGemini({
          uri: photo?.uri,
          base64: photo?.base64,
          mimeType: 'image/jpeg',
        });

        if (!prepared) {
          throw new Error('Could not capture a valid camera frame. Please try again.');
        }

        const capturedFrame = {
          uri: photo?.uri,
          base64: prepared.base64,
          mimeType: prepared.mimeType,
        };
        setLastScanFrame(capturedFrame);

        const result = await analyseLiveVideoFrame({
          base64: prepared.base64,
          mimeType: prepared.mimeType,
          userQuestion: customQuestion,
        });

        setMissingKey(false);
        setAssessment(result);
        setSavedHistoryId(null);
        setSaveError(null);
        speakText(result.spokenResponse);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to analyse frame.';
        if (msg === 'MISSING_API_KEY') {
          setMissingKey(true);
          setCallError(
            'Live AI vision requires a server GEMINI_API_KEY (or EXPO_PUBLIC_GEMINI_API_KEY locally). Tap "Demo AI Reply" below to try the interactive demo.'
          );
        } else {
          setCallError(msg);
        }
      } finally {
        isAnalysingRef.current = false;
        setAnalysing(false);
      }
    },
    [speakText]
  );

  const handleDemoReply = () => {
    const sample = DEMO_ASSESSMENTS[demoIndexRef.current % DEMO_ASSESSMENTS.length];
    demoIndexRef.current += 1;
    setCallError(null);
    setAssessment(sample);
    setSavedHistoryId(null);
    setSaveError(null);
    speakText(sample.spokenResponse);
  };

  // Call timer
  useEffect(() => {
    if (!inCall) {
      return;
    }
    const timer = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [inCall]);

  // Auto-scan live video frame every 7 seconds while call is active
  useEffect(() => {
    if (!inCall || !autoScan || missingKey) return;
    const interval = setInterval(() => {
      if (!isAnalysingRef.current) {
        captureAndAnalyse();
      }
    }, 7000);
    return () => clearInterval(interval);
  }, [inCall, autoScan, missingKey, captureAndAnalyse]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      Speech.stop();
    };
  }, []);

  const handleStartCall = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setCallError('Camera permission is required for the live AI video call.');
        return;
      }
    }
    setCallError(null);
    setAssessment(null);
    setLastScanFrame(null);
    setSavedHistoryId(null);
    setSaveError(null);
    setCallSeconds(0);
    setInCall(true);
    speakText(
      'Hi! I am ReLife AI. Point your camera at any item and tap Scan Now, or ask me a question.'
    );
  };

  const handleEndCall = () => {
    Speech.stop();
    setSpeaking(false);
    setInCall(false);
    setCallSeconds(0);
    setAnalysing(false);
    isAnalysingRef.current = false;
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      if (next) {
        Speech.stop();
        setSpeaking(false);
      }
      return next;
    });
  };

  const handleAskQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestionText('');
    captureAndAnalyse(trimmed);
  };

  const saveCurrentScanToHistory = useCallback(async () => {
    if (!assessment || savingToHistory) return;
    if (!currentUser) {
      pendingSaveAfterAuthRef.current = true;
      openAuthModal({
        defaultAccountType: 'user',
        reason: 'Sign in with Google to save this scanned item to your History.',
      });
      return;
    }

    setSavingToHistory(true);
    setSaveError(null);
    try {
      const report = buildReportFromLiveAssessment(assessment);
      const entryId = savedHistoryId || `live-${Date.now()}`;
      const saved = await upsertSavedHistory({
        id: entryId,
        title: report.title,
        category: report.category,
        condition: report.condition,
        intent: report.recommendedIntent,
        location: '',
        description: report.description,
        photoUri: lastScanFrame?.uri,
        photoBase64: lastScanFrame?.base64,
        photoMimeType: lastScanFrame?.mimeType ?? 'image/jpeg',
        report,
        step: 'report',
        savedMode: 'manual',
      });
      setSavedHistoryId(saved.id);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not save this scan to History right now.';
      setSaveError(msg);
    } finally {
      setSavingToHistory(false);
    }
  }, [assessment, currentUser, lastScanFrame, openAuthModal, savedHistoryId, savingToHistory, upsertSavedHistory]);

  useEffect(() => {
    if (currentUser && currentUser.accountType === 'user' && pendingSaveAfterAuthRef.current) {
      pendingSaveAfterAuthRef.current = false;
      void saveCurrentScanToHistory();
    }
  }, [currentUser, saveCurrentScanToHistory]);

  const handleGoToHistory = () => {
    handleEndCall();
    router.navigate('/give?tab=history');
  };

  const handleContinueWithIntent = (targetIntent: ItemIntent) => {
    if (assessment) {
      const report = buildReportFromLiveAssessment(assessment);
      patchGiveDraft({
        activeDraftId: savedHistoryId,
        editingItemId: null,
        photoUri: lastScanFrame?.uri ?? null,
        photoBase64: lastScanFrame?.base64 ?? null,
        photoMimeType: lastScanFrame?.mimeType ?? 'image/jpeg',
        analysisReport: report,
        activeReportTab: targetIntent,
        title: report.title,
        category: report.category,
        condition: report.condition,
        location: '',
        clearByDeadline: '',
        description: report.description,
      });
      setSelectedIntent(targetIntent);
      setGiveStep('form');
    } else {
      setSelectedIntent(targetIntent);
    }
    handleEndCall();
    router.navigate('/give');
  };

  // Guard: Publisher (Individual) feature
  if (currentUser && currentUser.accountType !== 'user') {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <RelifeHeader />
        <View style={styles.guardContainer}>
          <Ionicons name="videocam-off-outline" size={44} color={Palette.seaweed} />
          <Text style={styles.guardTitle}>Publisher Feature Only</Text>
          <Text style={styles.guardText}>
            Live AI Video Call is available for Publisher (Individual) accounts to inspect items
            for Reuse, Repair, Donate, or Recycle.
          </Text>
          <Pressable
            onPress={() => router.navigate('/auth')}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>Switch Account Type</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // Active Live Video Call Screen
  if (inCall) {
    const verdictStyle = assessment ? VERDICT_COLORS[assessment.verdict] : null;

    return (
      <SafeAreaView style={styles.callSafeArea} edges={['top', 'bottom']}>
        <View style={styles.cameraContainer}>
          <CameraView ref={cameraRef} style={styles.camera} facing={facing} />

          {/* Top Call HUD */}
          <View style={styles.topHud}>
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE · {formatDuration(callSeconds)}</Text>
            </View>

            <Pressable
              onPress={() => setAutoScan((prev) => !prev)}
              style={[styles.autoPill, autoScan && styles.autoPillActive]}>
              <Ionicons
                name={autoScan ? 'scan-circle' : 'pause-circle-outline'}
                size={15}
                color={Palette.white}
              />
              <Text style={styles.autoPillText}>Auto: {autoScan ? 'ON' : 'OFF'}</Text>
            </Pressable>
          </View>

          {/* AI Advisor Status Pill */}
          <View style={styles.statusBannerWrap}>
            <View style={styles.aiStatusPill}>
              {analysing ? (
                <ActivityIndicator size="small" color={Palette.mintLeaf} />
              ) : (
                <Ionicons
                  name={speaking ? 'volume-high' : 'sparkles'}
                  size={15}
                  color={Palette.mintLeaf}
                />
              )}
              <Text style={styles.aiStatusText}>
                {analysing
                  ? 'ReLife AI is inspecting your item...'
                  : speaking
                    ? 'ReLife AI is speaking...'
                    : 'Point camera at an item & tap Scan'}
              </Text>
            </View>
          </View>

          {/* Bottom Interactive Overlay */}
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.bottomOverlay}>
            {/* Error or Missing Key Notice */}
            {callError ? (
              <View style={styles.callErrorCard}>
                <Text style={styles.callErrorText}>{callError}</Text>
                {missingKey ? (
                  <Pressable onPress={handleDemoReply} style={styles.demoBtn}>
                    <Text style={styles.demoBtnText}>Try Demo AI Reply</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Live AI Verdict Card */}
            {assessment && verdictStyle ? (
              (() => {
                const isDispose = assessment.verdict === 'Dispose';
                const inferredCategory = inferCategoryFromText(
                  `${assessment.itemDetected} ${assessment.spokenResponse}`
                );
                const showRecycleFallback =
                  !isDispose &&
                  assessment.verdict !== 'Recycle' &&
                  (assessment.canRecycle ||
                    inferredCategory !== 'Other' ||
                    /recycl|e-waste|ewaste|beyond repair|bloobin|alba/i.test(
                      `${assessment.spokenResponse} ${assessment.quickTips.join(' ')}`
                    ));

                return (
                  <View
                    style={[
                      styles.verdictCard,
                      isDispose && styles.verdictCardNotRecyclable,
                    ]}>
                    <View style={styles.verdictTop}>
                      <View
                        style={[
                          styles.verdictBadge,
                          {
                            backgroundColor: isDispose ? '#DC2626' : verdictStyle.bg,
                          },
                        ]}>
                        <Ionicons
                          name={
                            (isDispose
                              ? 'close-circle-outline'
                              : verdictStyle.icon) as keyof typeof Ionicons.glyphMap
                          }
                          size={15}
                          color="#FFFFFF"
                        />
                        <Text style={[styles.verdictBadgeText, { color: '#FFFFFF' }]}>
                          {isDispose ? 'Dispose (General Waste)' : assessment.verdict}
                        </Text>
                      </View>
                      <Text style={styles.itemDetectedText} numberOfLines={1}>
                        {assessment.itemDetected}
                      </Text>
                      <Text
                        style={[
                          styles.confidenceText,
                          isDispose && { color: '#FCA5A5' },
                        ]}>
                        {assessment.confidence}
                      </Text>
                    </View>

                    <Text style={styles.spokenText}>{assessment.spokenResponse}</Text>

                    {assessment.quickTips.length > 0 ? (
                      <View style={styles.tipsList}>
                        {assessment.quickTips.map((tip, i) => (
                          <Text key={i} style={styles.tipItem}>
                            • {tip}
                          </Text>
                        ))}
                      </View>
                    ) : null}

                    {saveError ? (
                      <Text style={styles.saveErrorText}>{saveError}</Text>
                    ) : null}

                    <View style={styles.verdictActionsRow}>
                      <Pressable
                        onPress={() => void saveCurrentScanToHistory()}
                        disabled={savingToHistory}
                        style={({ pressed }) => [
                          styles.saveHistoryBtn,
                          savedHistoryId && styles.saveHistoryBtnDone,
                          savingToHistory && { opacity: 0.7 },
                          pressed && styles.pressed,
                        ]}>
                        {savingToHistory ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Ionicons
                            name={savedHistoryId ? 'checkmark-circle' : 'bookmark-outline'}
                            size={14}
                            color="#FFFFFF"
                          />
                        )}
                        <Text style={styles.saveHistoryBtnText}>
                          {savingToHistory
                            ? 'Saving...'
                            : savedHistoryId
                              ? 'Saved to History'
                              : 'Save to History'}
                        </Text>
                      </Pressable>

                      {savedHistoryId ? (
                        <Pressable
                          onPress={handleGoToHistory}
                          style={({ pressed }) => [
                            styles.viewHistoryBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.viewHistoryBtnText}>View History →</Text>
                        </Pressable>
                      ) : null}

                      {!isDispose ? (
                        <Pressable
                          onPress={() =>
                            handleContinueWithIntent(assessment.verdict as ItemIntent)
                          }
                          style={({ pressed }) => [styles.listNowBtn, pressed && styles.pressed]}>
                          <Text style={styles.listNowBtnText}>
                            {assessment.verdict === 'Recycle'
                              ? 'Where to Recycle →'
                              : assessment.verdict === 'Repair'
                                ? 'Repair Spots →'
                                : assessment.verdict === 'Reuse'
                                  ? 'Reuse Ideas →'
                                  : 'Donate Item →'}
                          </Text>
                        </Pressable>
                      ) : null}

                      {showRecycleFallback ? (
                        <Pressable
                          onPress={() => handleContinueWithIntent('Recycle')}
                          style={({ pressed }) => [
                            styles.recycleAltBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Ionicons name="leaf-outline" size={13} color="#FFFFFF" />
                          <Text style={styles.recycleAltBtnText}>Where to Recycle →</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })()
            ) : null}

            {/* Quick Question Chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickQRow}>
              {QUICK_QUESTIONS.map((q) => (
                <Pressable
                  key={q}
                  onPress={() => handleAskQuestion(q)}
                  style={({ pressed }) => [styles.quickQChip, pressed && styles.pressed]}>
                  <Text style={styles.quickQText}>{q}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* Ask Custom Question */}
            <View style={styles.askRow}>
              <TextInput
                value={questionText}
                onChangeText={setQuestionText}
                onSubmitEditing={() => handleAskQuestion(questionText)}
                placeholder="Ask AI about this item..."
                placeholderTextColor="rgba(255,255,255,0.65)"
                style={styles.askInput}
                returnKeyType="send"
              />
              <Pressable
                onPress={() => handleAskQuestion(questionText)}
                style={({ pressed }) => [styles.askSendBtn, pressed && styles.pressed]}>
                <Ionicons name="send" size={16} color={Palette.white} />
              </Pressable>
            </View>

            {/* Video Call Action Bar */}
            <View style={styles.controlsRow}>
              <Pressable
                onPress={handleToggleMute}
                style={({ pressed }) => [
                  styles.controlCircle,
                  muted && styles.controlCircleMuted,
                  pressed && styles.pressed,
                ]}>
                <Ionicons
                  name={muted ? 'volume-mute' : 'volume-high'}
                  size={22}
                  color={Palette.white}
                />
                <Text style={styles.controlLabel}>{muted ? 'Muted' : 'Voice'}</Text>
              </Pressable>

              <Pressable
                onPress={() => captureAndAnalyse()}
                disabled={analysing}
                style={({ pressed }) => [
                  styles.scanMainBtn,
                  analysing && { opacity: 0.65 },
                  pressed && styles.pressed,
                ]}>
                {analysing ? (
                  <ActivityIndicator size="small" color={Palette.white} />
                ) : (
                  <Ionicons name="scan-outline" size={24} color={Palette.white} />
                )}
                <Text style={styles.scanMainText}>Scan Now</Text>
              </Pressable>

              <Pressable
                onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
                style={({ pressed }) => [styles.controlCircle, pressed && styles.pressed]}>
                <Ionicons name="camera-reverse-outline" size={22} color={Palette.white} />
                <Text style={styles.controlLabel}>Flip</Text>
              </Pressable>

              <Pressable
                onPress={handleEndCall}
                style={({ pressed }) => [styles.endCallCircle, pressed && styles.pressed]}>
                <Ionicons
                  name="call"
                  size={22}
                  color={Palette.white}
                  style={{ transform: [{ rotate: '135deg' }] }}
                />
                <Text style={styles.controlLabel}>End</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      </SafeAreaView>
    );
  }

  // Pre-Call Lobby Screen
  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <RelifeHeader />

      <ScrollView
        style={styles.lobbyScroll}
        contentContainerStyle={styles.lobbyContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.lobbyInner}>
          <View style={styles.lobbyIconWrap}>
            <Ionicons name="videocam" size={38} color={Palette.white} />
          </View>

          <Text style={styles.lobbyTitle}>Live AI Video Call</Text>
          <Text style={styles.lobbySubtitle}>
            Start a real-time video call with ReLife AI. Show your item on camera and hear
            instantly whether it should be reused, repaired, donated, or recycled.
          </Text>

          <View style={styles.verdictPreviewRow}>
            {(['Reuse', 'Repair', 'Donate', 'Recycle'] as LiveVerdict[]).map((v) => (
              <View
                key={v}
                style={[styles.previewPill, { backgroundColor: VERDICT_COLORS[v].bg }]}>
                <Ionicons
                  name={VERDICT_COLORS[v].icon as keyof typeof Ionicons.glyphMap}
                  size={14}
                  color="#FFFFFF"
                />
                <Text style={styles.previewPillText}>{v}</Text>
              </View>
            ))}
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoHeading}>What you can do on the call</Text>
            <View style={styles.infoItem}>
              <Ionicons name="camera-outline" size={18} color={Palette.seaweed} />
              <Text style={styles.infoText}>
                Live camera stream with automatic scanning every 7 seconds or manual Scan Now.
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Ionicons name="volume-high-outline" size={18} color={Palette.seaweed} />
              <Text style={styles.infoText}>
                Spoken AI guidance telling you the best second-life path and practical next steps.
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={Palette.seaweed} />
              <Text style={styles.infoText}>
                Ask follow-up questions live (e.g., &ldquo;Is it worth repairing?&rdquo;).
              </Text>
            </View>
          </View>

          {callError ? (
            <View style={styles.lobbyError}>
              <Text style={styles.lobbyErrorText}>{callError}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleStartCall}
            style={({ pressed }) => [styles.startCallBtn, pressed && styles.pressed]}>
            <Ionicons name="videocam-outline" size={22} color={Palette.white} />
            <Text style={styles.startCallBtnText}>Start Live AI Video Call</Text>
          </Pressable>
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
  callSafeArea: {
    flex: 1,
    backgroundColor: '#000000',
  },
  guardContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
    backgroundColor: Palette.surfaceTint,
  },
  guardTitle: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    color: Palette.ink,
  },
  guardText: {
    fontSize: 15,
    color: Palette.muted,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 340,
  },
  primaryBtn: {
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
    marginTop: 6,
  },
  primaryBtnText: {
    color: Palette.white,
    fontSize: 15,
    fontWeight: '600',
  },
  lobbyScroll: {
    flex: 1,
    backgroundColor: Palette.surfaceTint,
  },
  lobbyContent: {
    padding: 22,
    paddingBottom: 40,
  },
  lobbyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 16,
  },
  lobbyIconWrap: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Palette.seaweed,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  lobbyTitle: {
    fontFamily: Fonts.serif,
    fontSize: 28,
    fontWeight: '700',
    color: Palette.ink,
    textAlign: 'center',
  },
  lobbySubtitle: {
    fontSize: 15,
    color: Palette.muted,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 380,
  },
  verdictPreviewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  previewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  previewPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  infoCard: {
    width: '100%',
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  infoHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
  },
  infoItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  infoText: {
    flex: 1,
    fontSize: 14,
    color: Palette.muted,
    lineHeight: 20,
  },
  lobbyError: {
    width: '100%',
    backgroundColor: Palette.dangerBg,
    borderRadius: 12,
    padding: 12,
  },
  lobbyErrorText: {
    color: Palette.danger,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  startCallBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Palette.seaweed,
    borderRadius: 14,
    paddingVertical: 16,
  },
  startCallBtnText: {
    color: Palette.white,
    fontSize: 16,
    fontWeight: '700',
  },
  cameraContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#000000',
  },
  camera: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  autoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  autoPillActive: {
    backgroundColor: 'rgba(25, 181, 150, 0.85)',
  },
  autoPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  statusBannerWrap: {
    alignItems: 'center',
    marginTop: 10,
    paddingHorizontal: 16,
  },
  aiStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(11, 46, 39, 0.78)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  aiStatusText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  bottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 10,
  },
  callErrorCard: {
    backgroundColor: 'rgba(198, 54, 54, 0.9)',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  callErrorText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 17,
  },
  demoBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  demoBtnText: {
    color: Palette.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  verdictCard: {
    backgroundColor: 'rgba(11, 46, 39, 0.88)',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(89, 201, 165, 0.45)',
    gap: 8,
  },
  verdictCardNotRecyclable: {
    backgroundColor: 'rgba(127, 29, 29, 0.92)',
    borderColor: 'rgba(248, 113, 113, 0.7)',
  },
  verdictTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  verdictBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  verdictBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemDetectedText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  confidenceText: {
    color: Palette.mintLeaf,
    fontSize: 11,
    fontWeight: '600',
  },
  spokenText: {
    color: '#F4FBF8',
    fontSize: 13,
    lineHeight: 19,
  },
  tipsList: {
    gap: 2,
  },
  tipItem: {
    color: 'rgba(244, 251, 248, 0.85)',
    fontSize: 12,
    lineHeight: 17,
  },
  verdictActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  saveHistoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  saveHistoryBtnDone: {
    backgroundColor: 'rgba(25, 181, 150, 0.85)',
    borderColor: Palette.mintLeaf,
  },
  saveHistoryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  viewHistoryBtn: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  viewHistoryBtnText: {
    color: Palette.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  saveErrorText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  listNowBtn: {
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  listNowBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  recycleAltBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  recycleAltBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  quickQRow: {
    gap: 8,
  },
  quickQChip: {
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  quickQText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  askInput: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 13,
  },
  askSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.seaweed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  controlCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    gap: 2,
  },
  controlCircleMuted: {
    backgroundColor: 'rgba(245, 158, 11, 0.75)',
  },
  scanMainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 18,
    height: 52,
    borderRadius: 26,
  },
  scanMainText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  endCallCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 56,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#DC2626',
    gap: 2,
  },
  controlLabel: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
});
