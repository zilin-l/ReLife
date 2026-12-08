import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Fonts, Palette } from '@/constants/theme';
import { AccountType, useReLifeStore } from '@/context/relife-store';

function AuthModalForm({
  initialAccountType,
  reason,
  onClose,
}: {
  initialAccountType: AccountType;
  reason: string | null;
  onClose: () => void;
}) {
  const { signInWithGoogle } = useReLifeStore();
  const [accountType, setAccountType] = useState<AccountType>(initialAccountType);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await signInWithGoogle({
        accountType,
        customName: name.trim() || undefined,
      });
      if (!res.ok) {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.brandRow}>
          <Image
            source={require('@/assets/images/Logo.jpg')}
            style={styles.brandLogo}
            contentFit="cover"
            contentPosition="center"
          />
        </View>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close sign in popup"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <Ionicons name="close" size={20} color={Palette.muted} />
        </Pressable>
      </View>

      {reason ? (
        <View style={styles.reasonBanner}>
          <Ionicons name="information-circle-outline" size={16} color={Palette.seaweed} />
          <Text style={styles.reasonText}>{reason}</Text>
        </View>
      ) : null}

      <Text style={styles.title}>Sign in to ReLife</Text>
      <Text style={styles.subtitle}>
        Continue with Google to save your listings, drafts, AI reports, and requests across
        sessions.
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>Account type</Text>
        <View style={styles.typeGrid}>
          <Pressable
            onPress={() => setAccountType('user')}
            style={[
              styles.typeCard,
              accountType === 'user' && styles.typeCardActive,
            ]}>
            <View style={styles.typeCardHeader}>
              <Ionicons
                name="person-outline"
                size={18}
                color={accountType === 'user' ? Palette.seaweed : Palette.muted}
              />
              <Text
                style={[
                  styles.typeTitle,
                  accountType === 'user' && styles.typeTitleActive,
                ]}>
                Individual
              </Text>
            </View>
            <Text style={styles.typeDesc}>
              Share items to reuse, repair, or donate to organisations
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setAccountType('organisation')}
            style={[
              styles.typeCard,
              accountType === 'organisation' && styles.typeCardActive,
            ]}>
            <View style={styles.typeCardHeader}>
              <Ionicons
                name="business-outline"
                size={18}
                color={accountType === 'organisation' ? Palette.seaweed : Palette.muted}
              />
              <Text
                style={[
                  styles.typeTitle,
                  accountType === 'organisation' && styles.typeTitleActive,
                ]}>
                Organisation
              </Text>
            </View>
            <Text style={styles.typeDesc}>
              Orphanage, shelter, or group requesting needed items
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>
          {accountType === 'organisation'
            ? 'Organisation Name (Optional)'
            : 'Display Name (Optional)'}
        </Text>
        <TextInput
          value={name}
          onChangeText={(v) => {
            setName(v);
            if (error) setError(null);
          }}
          placeholder={
            accountType === 'organisation'
              ? 'e.g., Hope Children Shelter'
              : 'Uses your Google name if left blank'
          }
          placeholderTextColor={Palette.muted}
          style={styles.input}
        />
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Pressable
        onPress={handleGoogleSignIn}
        disabled={submitting}
        style={({ pressed }) => [
          styles.submitBtn,
          submitting && { opacity: 0.7 },
          pressed && styles.pressed,
        ]}>
        {submitting ? (
          <ActivityIndicator size="small" color={Palette.white} />
        ) : (
          <Ionicons name="logo-google" size={18} color={Palette.white} />
        )}
        <Text style={styles.submitBtnText}>
          {submitting
            ? 'Signing in...'
            : `Continue with Google (${accountType === 'organisation' ? 'Organisation' : 'Individual'})`}
        </Text>
      </Pressable>
    </View>
  );
}

export function AuthModal() {
  const { authModalVisible, authModalDefaultType, authModalReason, closeAuthModal } =
    useReLifeStore();

  return (
    <Modal
      visible={authModalVisible}
      transparent
      animationType="fade"
      onRequestClose={closeAuthModal}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeAuthModal} />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardWrap}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {authModalVisible ? (
              <AuthModalForm
                key={`${authModalDefaultType}-${authModalReason ?? 'default'}`}
                initialAccountType={authModalDefaultType}
                reason={authModalReason}
                onClose={closeAuthModal}
              />
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 46, 39, 0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  keyboardWrap: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    maxHeight: '92%',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: Palette.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 20,
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandLogo: {
    width: 152,
    height: 55,
    borderRadius: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Palette.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reasonBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.mintLeaf,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  reasonText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: Palette.ink,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    fontWeight: '700',
    color: Palette.ink,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Palette.muted,
    marginTop: -6,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.ink,
  },
  typeGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  typeCard: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: Palette.border,
    borderRadius: 12,
    padding: 11,
    backgroundColor: Palette.white,
    gap: 4,
  },
  typeCardActive: {
    borderColor: Palette.seaweed,
    backgroundColor: 'rgba(89, 201, 165, 0.16)',
  },
  typeCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  typeTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.muted,
  },
  typeTitleActive: {
    color: Palette.ink,
  },
  typeDesc: {
    fontSize: 12,
    lineHeight: 16,
    color: Palette.muted,
  },
  errorBox: {
    backgroundColor: Palette.dangerBg,
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: Palette.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    backgroundColor: Palette.surfaceTint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 15,
    color: Palette.ink,
  },
  submitBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: Palette.seaweed,
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  submitBtnText: {
    color: Palette.white,
    fontSize: 15,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
