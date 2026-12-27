import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider } from './src/context/AppContext';
import { RootNavigator } from './src/navigation/RootNavigator';
import { colors, fonts } from './src/theme/theme';

export default function App() {
  // Design D fonts (assets/fonts, SIL Open Font License). Until they load, show the plain
  // paper background instead of flashing text in the wrong font.
  const [fontsLoaded, fontError] = useFonts({
    [fonts.display]: require('./assets/fonts/ArchivoNarrow_700Bold.ttf'),
    [fonts.body]: require('./assets/fonts/Archivo_400Regular.ttf'),
    [fonts.bodySemi]: require('./assets/fonts/Archivo_600SemiBold.ttf'),
    [fonts.bodyBold]: require('./assets/fonts/Archivo_700Bold.ttf'),
    [fonts.bodyHeavy]: require('./assets/fonts/Archivo_800ExtraBold.ttf'),
    [fonts.mono]: require('./assets/fonts/IBMPlexMono_500Medium.ttf'),
    [fonts.monoBold]: require('./assets/fonts/IBMPlexMono_600SemiBold.ttf'),
  });

  // If a font file fails to load, start anyway with system fonts rather than blocking the app.
  if (!fontsLoaded && !fontError) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </AppProvider>
    </SafeAreaProvider>
  );
}
