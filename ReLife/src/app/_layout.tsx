import { DefaultTheme, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import AppTabs from '@/components/app-tabs';
import { AuthModal } from '@/components/auth-modal';
import { FirebaseErrorBoundary } from '@/components/firebase-error-boundary';
import { Palette } from '@/constants/theme';
import { ReLifeProvider } from '@/context/relife-store';

const ReLifeNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Palette.seaweed,
    background: Palette.white,
    card: Palette.white,
    text: Palette.ink,
    border: Palette.border,
  },
};

export default function RootLayout() {
  return (
    <ThemeProvider value={ReLifeNavTheme}>
      <FirebaseErrorBoundary>
        <ReLifeProvider>
          <StatusBar style="dark" />
          <AppTabs />
          <AuthModal />
        </ReLifeProvider>
      </FirebaseErrorBoundary>
    </ThemeProvider>
  );
}
