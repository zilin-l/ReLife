import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RelifeHeader } from '@/components/relife-header';
import { Fonts, MaxContentWidth, Palette } from '@/constants/theme';
import { useReLifeStore } from '@/context/relife-store';
import { openInGoogleMaps } from '@/utils/maps';

export default function HomeScreen() {
  const router = useRouter();
  const { currentUser, items, categoryRequests, openAuthModal } = useReLifeStore();

  const availableItems = items.filter(
    (item) => item.status === 'available' && item.intent === 'Donate'
  );

  const handleRequestCategoryPress = () => {
    router.navigate('/request-item');
  };

  const handleHomeRequestPress = (itemTitle: string) => {
    if (!currentUser) {
      openAuthModal({
        defaultAccountType: 'organisation',
        reason: `Sign up or log in as an Organisation to request "${itemTitle}".`,
        onSuccess: () => router.navigate('/needs'),
      });
      return;
    }
    router.navigate('/needs');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <RelifeHeader />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <LinearGradient
          colors={[
            'rgba(89, 201, 165, 0.36)',
            'rgba(0, 188, 175, 0.22)',
            'rgba(255, 255, 255, 0.96)',
            Palette.white,
          ]}
          locations={[0, 0.35, 0.78, 1]}
          start={{ x: 0.05, y: 0 }}
          end={{ x: 0.9, y: 0.95 }}
          style={styles.heroGradient}>
          <View style={styles.heroInner}>
            {!currentUser ? (
              <>
                <View style={styles.eyebrowPill}>
                  <Ionicons name="sparkles-outline" size={14} color={Palette.seaweed} />
                  <Text style={styles.eyebrowText}>Give items a second life</Text>
                </View>

                <Text style={styles.heroTitle}>
                  Welcome to <Text style={styles.heroTitleAccent}>ReLife.</Text>
                </Text>

                <Text style={styles.heroSubtitle}>
                  Connect generous donors with households, elderly homes, orphanages, and
                  community groups. Sign in to request needed items by category or share pre-loved
                  items with people who need them.
                </Text>

                <View style={styles.ctaGroup}>
                  <Pressable
                    onPress={() =>
                      openAuthModal({
                        defaultAccountType: 'organisation',
                        reason:
                          'Log in or create an account to request items or share pre-loved items.',
                      })
                    }
                    style={({ pressed }) => [
                      styles.pillBtn,
                      styles.pillBtnPrimary,
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="log-in-outline" size={18} color={Palette.white} />
                    <Text style={styles.pillBtnPrimaryText}>Sign in / Create account</Text>
                  </Pressable>
                </View>
              </>
            ) : currentUser.accountType === 'user' ? (
              <>
                <View style={styles.eyebrowPill}>
                  <Ionicons name="videocam-outline" size={14} color={Palette.seaweed} />
                  <Text style={styles.eyebrowText}>
                    Welcome back, {currentUser.name.split(' ')[0]}
                  </Text>
                </View>

                <Text style={styles.heroTitle}>
                  Give your items a{' '}
                  <Text style={styles.heroTitleAccent}>second life.</Text>
                </Text>

                <Text style={styles.heroSubtitle}>
                  Start a live AI video call to find out if your item can be reused, repaired,
                  donated, or recycled &mdash; or publish it directly to community organisations.
                </Text>

                <View style={styles.ctaGroup}>
                  <Pressable
                    onPress={() => router.navigate('/ai-call')}
                    style={({ pressed }) => [
                      styles.pillBtn,
                      styles.pillBtnPrimary,
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="videocam-outline" size={18} color={Palette.white} />
                    <Text style={styles.pillBtnPrimaryText}>Live AI Video Call</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.navigate('/give')}
                    style={({ pressed }) => [
                      styles.pillBtn,
                      styles.pillBtnSecondary,
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="camera-outline" size={18} color={Palette.ink} />
                    <Text style={styles.pillBtnSecondaryText}>Snap &amp; Give an item</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.eyebrowPill}>
                  <Ionicons name="heart-outline" size={14} color={Palette.seaweed} />
                  <Text style={styles.eyebrowText}>
                    Welcome back, {currentUser.name.split(' ')[0]}
                  </Text>
                </View>

                <Text style={styles.heroTitle}>
                  Get the items that matter{' '}
                  <Text style={styles.heroTitleAccent}>most.</Text>
                </Text>

                <Text style={styles.heroSubtitle}>
                  Share the categories your household or organisation needs &mdash; from furniture
                  and clean clothes to books, toys, and working appliances &mdash; so generous
                  donors can reach you directly.
                </Text>

                <View style={styles.ctaGroup}>
                  <Pressable
                    onPress={handleRequestCategoryPress}
                    style={({ pressed }) => [
                      styles.pillBtn,
                      styles.pillBtnPrimary,
                      pressed && styles.pressed,
                    ]}>
                    <Ionicons name="add-circle-outline" size={18} color={Palette.white} />
                    <Text style={styles.pillBtnPrimaryText}>Request items by category</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => router.navigate('/needs')}
                    style={({ pressed }) => [
                      styles.pillBtn,
                      styles.pillBtnSecondary,
                      pressed && styles.pressed,
                    ]}>
                    <MaterialCommunityIcons
                      name="hand-heart-outline"
                      size={18}
                      color={Palette.ink}
                    />
                    <Text style={styles.pillBtnSecondaryText}>Browse &amp; manage needs</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </LinearGradient>

        <View style={styles.sectionsContainer}>
          {!currentUser ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>How ReLife works</Text>
              <View style={styles.cardList}>
                <View style={styles.card}>
                  <View style={styles.cardRowTop}>
                    <Text style={styles.cardTitle}>For Requesters &amp; Organisations</Text>
                    <Ionicons name="heart-outline" size={20} color={Palette.seaweed} />
                  </View>
                  <Text style={styles.cardDescription}>
                    Post the generic item categories you need &mdash; such as furniture, clean
                    clothes, books, toys, or working appliances &mdash; and track every request in
                    one place.
                  </Text>
                </View>

                <View style={styles.card}>
                  <View style={styles.cardRowTop}>
                    <Text style={styles.cardTitle}>For Donors &amp; Individuals</Text>
                    <Ionicons name="gift-outline" size={20} color={Palette.seaweed} />
                  </View>
                  <Text style={styles.cardDescription}>
                    Give pre-loved items a meaningful second life by matching them directly with
                    elderly homes, orphanages, and families asking for them.
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Organisations need</Text>
              {currentUser ? (
                <Pressable
                  onPress={() => router.navigate('/request-item')}
                  style={({ pressed }) => pressed && styles.pressed}>
                  <Text style={styles.sectionLink}>+ New request</Text>
                </Pressable>
              ) : null}
            </View>

            {categoryRequests.length === 0 ? (
              <Text style={styles.emptyText}>No category requests yet.</Text>
            ) : (
              <View style={styles.cardList}>
                {categoryRequests.slice(0, 4).map((req) => (
                  <View key={req.id} style={styles.card}>
                    <View style={styles.cardRowTop}>
                      <Text style={styles.cardTitle}>{req.title}</Text>
                      <View
                        style={[
                          styles.statusBadge,
                          req.urgency === 'High'
                            ? styles.badgeDanger
                            : req.status === 'open'
                              ? styles.badgeMint
                              : styles.badgeTeal,
                        ]}>
                        <Text
                          style={[
                            styles.statusBadgeText,
                            req.urgency === 'High'
                              ? { color: Palette.danger }
                              : { color: Palette.ink },
                          ]}>
                          {req.urgency}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.cardMeta}>Requested by {req.requesterName}</Text>
                    <View style={styles.tagWrap}>
                      {req.categories.map((cat) => (
                        <View key={cat} style={[styles.statusBadge, styles.badgeMint]}>
                          <Text style={[styles.statusBadgeText, { color: Palette.ink }]}>
                            {cat}
                          </Text>
                        </View>
                      ))}
                      {req.specificItems.map((sub) => (
                        <View key={sub} style={styles.subChip}>
                          <Text style={styles.subChipText}>{sub}</Text>
                        </View>
                      ))}
                    </View>
                    {req.notes ? (
                      <Text style={styles.cardDescription}>{req.notes}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Recently given</Text>
            </View>

            {availableItems.length === 0 ? (
              <Text style={styles.emptyText}>Nothing listed yet &mdash; be the first.</Text>
            ) : (
              <View style={styles.cardList}>
                {availableItems.slice(0, 8).map((item) => (
                  <View key={item.id} style={styles.card}>
                    {item.photoUri ? (
                      <Image
                        source={{ uri: item.photoUri }}
                        style={styles.cardThumb}
                        contentFit="cover"
                      />
                    ) : null}
                    <View style={styles.cardRowTop}>
                      <View style={[styles.statusBadge, styles.badgeMint]}>
                        <Text style={[styles.statusBadgeText, { color: Palette.ink }]}>
                          {item.intent}
                        </Text>
                      </View>
                      <Text style={styles.cardMeta}>{item.category}</Text>
                    </View>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    {item.description ? (
                      <Text style={styles.cardDescription}>{item.description}</Text>
                    ) : null}
                    {item.clearByDeadline ? (
                      <View style={styles.deadlineRow}>
                        <Ionicons name="time-outline" size={14} color={Palette.seaweed} />
                        <Text style={styles.deadlineText}>
                          Aim to clear by {item.clearByDeadline}
                        </Text>
                      </View>
                    ) : null}
                    <View style={styles.cardFooter}>
                      <View style={styles.footerLocationWrap}>
                        <Text style={styles.cardMeta}>{item.condition}</Text>
                        {item.location ? (
                          <Pressable
                            onPress={() => openInGoogleMaps(item.location)}
                            style={({ pressed }) => [
                              styles.mapLinkInline,
                              pressed && styles.pressed,
                            ]}>
                            <Ionicons
                              name="location-outline"
                              size={14}
                              color={Palette.seaweed}
                            />
                            <Text style={styles.mapLinkInlineText} numberOfLines={1}>
                              {item.location}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      {currentUser && item.publisherUid === currentUser.id ? (
                        <Pressable
                          onPress={() => router.navigate('/give')}
                          style={({ pressed }) => [
                            styles.smallOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.smallOutlineBtnText}>Manage</Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={() => handleHomeRequestPress(item.title)}
                          style={({ pressed }) => [
                            styles.smallOutlineBtn,
                            pressed && styles.pressed,
                          ]}>
                          <Text style={styles.smallOutlineBtnText}>Request</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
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
  scroll: {
    flex: 1,
    backgroundColor: Palette.white,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  heroGradient: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 30,
  },
  heroInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  eyebrowPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.white,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(25, 181, 150, 0.22)',
    marginBottom: 18,
  },
  eyebrowText: {
    fontSize: 13,
    fontWeight: '500',
    color: Palette.ink,
  },
  heroTitle: {
    fontFamily: Fonts.serif,
    fontSize: 38,
    lineHeight: 43,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.6,
    marginBottom: 14,
    maxWidth: 340,
  },
  heroTitleAccent: {
    fontFamily: Fonts.serif,
    fontStyle: 'italic',
    color: Palette.seaweed,
  },
  heroSubtitle: {
    fontSize: 16,
    lineHeight: 24,
    color: Palette.muted,
    marginBottom: 22,
    maxWidth: 420,
  },
  ctaGroup: {
    alignItems: 'flex-start',
    gap: 12,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 999,
    minWidth: 200,
  },
  pillBtnPrimary: {
    backgroundColor: Palette.seaweed,
  },
  pillBtnPrimaryText: {
    color: Palette.white,
    fontSize: 15,
    fontWeight: '600',
  },
  pillBtnSecondary: {
    backgroundColor: Palette.mintLeaf,
  },
  pillBtnSecondaryText: {
    color: Palette.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  sectionsContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 6,
    gap: 28,
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    color: Palette.ink,
  },
  sectionLink: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  emptyText: {
    fontSize: 15,
    color: Palette.muted,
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
    height: 150,
    borderRadius: 10,
    marginBottom: 4,
  },
  cardRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Palette.ink,
    flexShrink: 1,
  },
  cardDescription: {
    fontSize: 14,
    lineHeight: 20,
    color: Palette.ink,
  },
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deadlineText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  cardMeta: {
    fontSize: 13,
    color: Palette.muted,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
  },
  footerLocationWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  mapLinkInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  mapLinkInlineText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
    textDecorationLine: 'underline',
    flexShrink: 1,
  },
  statusBadge: {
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
  badgeDanger: {
    backgroundColor: Palette.dangerBg,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  smallOutlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Palette.seaweed,
    backgroundColor: Palette.white,
  },
  smallOutlineBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.seaweed,
  },
  pressed: {
    opacity: 0.78,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  subChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: Palette.ink,
  },
});
