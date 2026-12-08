import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Fonts, Palette } from '@/constants/theme';
import { ItemIntent } from '@/context/relife-store';
import {
  ALL_INTENTS,
  ItemAnalysisResult,
  PathSuitability,
} from '@/services/gemini-analyser';

function getSuitabilityStyle(suitability: PathSuitability) {
  switch (suitability) {
    case 'Best Match':
      return { bg: Palette.seaweed, text: Palette.white };
    case 'Good Option':
      return { bg: Palette.mintLeaf, text: Palette.ink };
    case 'Possible':
      return { bg: 'rgba(0, 188, 175, 0.16)', text: '#006B64' };
    default:
      return { bg: '#ECEFF1', text: '#4F5B62' };
  }
}

interface ItemReportViewProps {
  photoUri: string | null;
  report: ItemAnalysisResult;
  activeTab: ItemIntent;
  isAnalysing: boolean;
  autoSaveEnabled: boolean;
  onSelectTab: (intent: ItemIntent) => void;
  onConfirmChoice: () => void;
  onSaveForLater: () => void;
  onSnapAnother: () => void;
  onReanalyse: () => void;
}

export function ItemReportView({
  photoUri,
  report,
  activeTab,
  isAnalysing,
  autoSaveEnabled,
  onSelectTab,
  onConfirmChoice,
  onSaveForLater,
  onSnapAnother,
  onReanalyse,
}: ItemReportViewProps) {
  const activeReport = report.reports[activeTab];
  const suitabilityStyle = getSuitabilityStyle(activeReport.suitability);
  const isPathBlocked =
    report.isGeneralWaste ||
    (activeReport.suitability === 'Not Ideal' && activeTab === 'Donate');
  const isConditionalFallback =
    !report.isGeneralWaste &&
    activeReport.suitability === 'Not Ideal' &&
    activeTab !== 'Donate';

  return (
    <View style={styles.reportStack}>
      {report.isGeneralWaste ? (
        <View style={styles.wasteBanner}>
          <Ionicons name="trash-outline" size={20} color={Palette.danger} />
          <View style={styles.wasteTextWrap}>
            <Text style={styles.wasteTitle}>General Waste — Cannot Be Listed</Text>
            <Text style={styles.wasteBody}>{report.disposalAdvice}</Text>
          </View>
        </View>
      ) : null}

      <View style={styles.reportHeroCard}>
        <View style={styles.reportHeroRow}>
          {photoUri ? (
            <Image
              source={{ uri: photoUri }}
              style={styles.reportThumb}
              contentFit="cover"
            />
          ) : null}
          <View style={styles.reportHeroInfo}>
            <View
              style={[
                styles.recommendedPill,
                report.isGeneralWaste && styles.wastePill,
              ]}>
              <Ionicons
                name={report.isGeneralWaste ? 'alert-circle' : 'sparkles'}
                size={12}
                color={Palette.white}
              />
              <Text style={styles.recommendedPillText}>
                {report.isGeneralWaste
                  ? 'General Waste'
                  : `Top pick: ${report.recommendedIntent}`}
              </Text>
            </View>
            <Text style={styles.reportItemTitle}>{report.title}</Text>
            <Text style={styles.metaText}>
              {report.category} &middot; {report.condition}
            </Text>
          </View>
        </View>

        <View style={styles.reportHeroActions}>
          <Pressable
            onPress={onSnapAnother}
            style={({ pressed }) => [styles.miniGhostBtn, pressed && styles.pressed]}>
            <Ionicons name="camera-outline" size={14} color={Palette.muted} />
            <Text style={styles.miniGhostText}>Snap another</Text>
          </Pressable>

          <Pressable
            onPress={onReanalyse}
            disabled={isAnalysing}
            style={({ pressed }) => [styles.miniGhostBtn, pressed && styles.pressed]}>
            <Ionicons name="refresh-outline" size={14} color={Palette.seaweed} />
            <Text style={[styles.miniGhostText, { color: Palette.seaweed }]}>
              {isAnalysing ? 'Analysing...' : 'Re-analyse'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.reportTabsSection}>
        <Text style={styles.exploreHeading}>Explore second-life options</Text>
        <Text style={styles.exploreSub}>
          Tap each tab to compare advice, then choose your final option.
        </Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.reportTabsRow}>
          {ALL_INTENTS.map((intent) => {
            const isActive = activeTab === intent;
            const isBest = report.recommendedIntent === intent;
            return (
              <Pressable
                key={intent}
                onPress={() => onSelectTab(intent)}
                style={({ pressed }) => [
                  styles.reportTabPill,
                  isActive && styles.reportTabPillActive,
                  pressed && styles.pressed,
                ]}>
                {isBest ? (
                  <Ionicons
                    name="sparkles"
                    size={13}
                    color={isActive ? Palette.white : Palette.seaweed}
                  />
                ) : null}
                <Text
                  style={[
                    styles.reportTabText,
                    isActive && styles.reportTabTextActive,
                  ]}>
                  {intent}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.reportDetailCard}>
        <View style={styles.reportDetailHeader}>
          <Text style={styles.reportDetailTitle}>{activeReport.intent}</Text>
          <View
            style={[
              styles.suitabilityBadge,
              { backgroundColor: suitabilityStyle.bg },
            ]}>
            <Text
              style={[
                styles.suitabilityText,
                { color: suitabilityStyle.text },
              ]}>
              {activeReport.suitability}
            </Text>
          </View>
        </View>

        <Text style={styles.reportSummary}>{activeReport.summary}</Text>

        <View style={styles.stepsBlock}>
          <Text style={styles.stepsHeading}>Suggested steps</Text>
          {activeReport.steps.map((tip, i) => (
            <View key={`${activeReport.intent}-${i}`} style={styles.tipRow}>
              <View style={styles.tipBullet}>
                <Text style={styles.tipBulletText}>{i + 1}</Text>
              </View>
              <Text style={styles.tipText}>{tip}</Text>
            </View>
          ))}
        </View>

        {activeReport.safetyNote ? (
          <View style={styles.safetyBox}>
            <Ionicons name="warning-outline" size={16} color="#9A5B00" />
            <View style={styles.safetyTextWrap}>
              <Text style={styles.safetyTitle}>Safety &amp; Risk Reminder</Text>
              <Text style={styles.safetyText}>{activeReport.safetyNote}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.impactBox}>
          <Ionicons name="leaf-outline" size={16} color={Palette.seaweed} />
          <Text style={styles.impactText}>{activeReport.impact}</Text>
        </View>
      </View>

      {isPathBlocked ? (
        <View style={styles.blockedBox}>
          <Ionicons name="ban-outline" size={18} color={Palette.danger} />
          <View style={styles.blockedTextWrap}>
            <Text style={styles.blockedTitle}>
              {report.isGeneralWaste
                ? 'Not eligible for Reuse, Repair, Donate, or Recycle'
                : 'Not suitable for Donate'}
            </Text>
            <Text style={styles.blockedSub}>
              {report.isGeneralWaste
                ? 'Please dispose of this item in a general waste bin and snap another reusable item.'
                : 'This item cannot proceed with Donate. Try Repair, Reuse, or Recycle above.'}
            </Text>
          </View>
        </View>
      ) : (
        <>
          {isConditionalFallback ? (
            <View style={styles.advisoryBox}>
              <Ionicons name="information-circle-outline" size={18} color="#9A5B00" />
              <View style={styles.blockedTextWrap}>
                <Text style={styles.advisoryTitle}>
                  {report.recommendedIntent} is recommended first
                </Text>
                <Text style={styles.advisorySub}>
                  {activeTab === 'Recycle'
                    ? 'If your item is already beyond repair or unusable, you can still view Singapore recycling & e-waste drop-offs below.'
                    : `While ${report.recommendedIntent} is the stronger option first, you can still view ${activeTab.toLowerCase()} guidance and spots below.`}
                </Text>
              </View>
            </View>
          ) : null}

          <Pressable
            onPress={onConfirmChoice}
            style={({ pressed }) => [styles.confirmBtn, pressed && styles.pressed]}>
            <Text style={styles.confirmBtnText}>
              {activeTab === 'Recycle' && isConditionalFallback
                ? 'See Where to Recycle (Singapore Drop-Offs) \u2192'
                : activeTab === 'Repair' && isConditionalFallback
                  ? 'See Repair Guide & Nearby Spots \u2192'
                  : `Choose \u201c${activeTab}\u201d & Continue \u2192`}
            </Text>
          </Pressable>

          {activeTab === 'Repair' && !report.isGeneralWaste ? (
            <Pressable
              onPress={() => onSelectTab('Recycle')}
              style={({ pressed }) => [styles.altRecycleBtn, pressed && styles.pressed]}>
              <Ionicons name="leaf-outline" size={15} color={Palette.seaweed} />
              <Text style={styles.altRecycleText}>
                Beyond repair? See where to recycle instead &rarr;
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={onSaveForLater}
            style={({ pressed }) => [styles.saveLaterBtn, pressed && styles.pressed]}>
            <Ionicons name="bookmark-outline" size={16} color={Palette.seaweed} />
            <Text style={styles.saveLaterText}>
              {autoSaveEnabled
                ? 'Bookmark to Saved & History (Auto-saved)'
                : 'Save Report for Later'}
            </Text>
          </Pressable>
        </>
      )}

      {report.isGeneralWaste ? (
        <Pressable
          onPress={onSnapAnother}
          style={({ pressed }) => [styles.confirmBtn, pressed && styles.pressed]}>
          <Text style={styles.confirmBtnText}>Snap Another Item</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  reportStack: {
    gap: 14,
  },
  wasteBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Palette.dangerBg,
    borderWidth: 1,
    borderColor: '#F4B8B8',
    borderRadius: 14,
    padding: 14,
  },
  wasteTextWrap: {
    flex: 1,
    gap: 3,
  },
  wasteTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.danger,
  },
  wasteBody: {
    fontSize: 13,
    lineHeight: 19,
    color: '#7A1C1C',
  },
  wastePill: {
    backgroundColor: Palette.danger,
  },
  blockedBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Palette.dangerBg,
    borderWidth: 1,
    borderColor: '#F4B8B8',
    borderRadius: 14,
    padding: 14,
  },
  blockedTextWrap: {
    flex: 1,
    gap: 2,
  },
  blockedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.danger,
  },
  blockedSub: {
    fontSize: 13,
    lineHeight: 18,
    color: '#7A1C1C',
  },
  advisoryBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFF8EC',
    borderWidth: 1,
    borderColor: '#F3D299',
    borderRadius: 14,
    padding: 13,
  },
  advisoryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#7A4700',
  },
  advisorySub: {
    fontSize: 13,
    lineHeight: 18,
    color: '#633B00',
  },
  reportHeroCard: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  reportHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  reportThumb: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: Palette.surfaceTint,
  },
  reportHeroInfo: {
    flex: 1,
    gap: 4,
  },
  recommendedPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.seaweed,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  recommendedPillText: {
    color: Palette.white,
    fontSize: 11,
    fontWeight: '700',
  },
  reportItemTitle: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    color: Palette.ink,
  },
  metaText: {
    fontSize: 13,
    color: Palette.muted,
  },
  reportHeroActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Palette.surfaceTint,
    paddingTop: 10,
  },
  miniGhostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  miniGhostText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.muted,
  },
  reportTabsSection: {
    gap: 6,
  },
  exploreHeading: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: '700',
    color: Palette.ink,
  },
  exploreSub: {
    fontSize: 13,
    color: Palette.muted,
    marginBottom: 4,
  },
  reportTabsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  reportTabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: Palette.white,
    borderWidth: 1.5,
    borderColor: Palette.border,
  },
  reportTabPillActive: {
    backgroundColor: Palette.seaweed,
    borderColor: Palette.seaweed,
  },
  reportTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.ink,
  },
  reportTabTextActive: {
    color: Palette.white,
  },
  reportDetailCard: {
    backgroundColor: Palette.white,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 16,
    padding: 18,
    gap: 14,
  },
  reportDetailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  reportDetailTitle: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    fontWeight: '700',
    color: Palette.ink,
  },
  suitabilityBadge: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  suitabilityText: {
    fontSize: 12,
    fontWeight: '700',
  },
  reportSummary: {
    fontSize: 15,
    lineHeight: 22,
    color: Palette.ink,
  },
  stepsBlock: {
    gap: 8,
  },
  stepsHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tipBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(89, 201, 165, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  tipBulletText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.ink,
  },
  tipText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.ink,
  },
  safetyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFF8EC',
    borderWidth: 1,
    borderColor: '#F3D299',
    borderRadius: 12,
    padding: 12,
  },
  safetyTextWrap: {
    flex: 1,
    gap: 2,
  },
  safetyTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7A4700',
  },
  safetyText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#633B00',
  },
  impactBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 12,
    padding: 12,
  },
  impactText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Palette.ink,
  },
  confirmBtn: {
    backgroundColor: Palette.seaweed,
    paddingVertical: 15,
    paddingHorizontal: 24,
    borderRadius: 999,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: Palette.white,
    fontSize: 15,
    fontWeight: '600',
  },
  saveLaterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: Palette.seaweed,
    backgroundColor: Palette.white,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  saveLaterText: {
    color: Palette.seaweed,
    fontSize: 14,
    fontWeight: '600',
  },
  altRecycleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  altRecycleText: {
    color: Palette.seaweed,
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
