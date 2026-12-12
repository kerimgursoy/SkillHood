import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { AuthScreen } from '../screens/AuthScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { ExchangesScreen } from '../screens/ExchangesScreen';
import { WalletScreen } from '../screens/WalletScreen';
import { ScheduleScreen } from '../screens/ScheduleScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { colors, radius, shadows } from '../theme/theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IconName; idle: IconName }> = {
  Explore: { active: 'compass', idle: 'compass-outline' },
  Exchanges: { active: 'swap-horizontal', idle: 'swap-horizontal-outline' },
  Wallet: { active: 'wallet', idle: 'wallet-outline' },
  Schedule: { active: 'calendar', idle: 'calendar-outline' },
  Profile: { active: 'person', idle: 'person-outline' },
};

const MainTabs: React.FC = () => (
  <Tab.Navigator
    screenOptions={({ route }) => ({
      header: ({ options, navigation }) => (
        <AppHeader
          title={options.title ?? route.name}
          onNotificationsPress={() => navigation.navigate('Notifications')}
          onWalletPress={() => navigation.navigate('Wallet')}
          onProfilePress={() => navigation.navigate('Profile')}
        />
      ),
      tabBarActiveTintColor: colors.primaryDark,
      tabBarInactiveTintColor: colors.textMuted,
      tabBarStyle: {
        backgroundColor: colors.surface,
        borderTopColor: colors.border,
        height: 64,
        paddingBottom: 8,
        paddingTop: 6,
      },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      tabBarIcon: ({ color, focused }) => {
        const icon = TAB_ICONS[route.name];
        return (
          <View style={[styles.tabIconPill, focused && styles.tabIconPillActive]}>
            <Ionicons
              name={icon ? (focused ? icon.active : icon.idle) : 'ellipse-outline'}
              size={20}
              color={color}
            />
          </View>
        );
      },
    })}
  >
    <Tab.Screen name="Explore" component={ExploreScreen} options={{ title: 'Marketplace' }} />
    <Tab.Screen name="Exchanges" component={ExchangesScreen} options={{ title: 'Exchanges' }} />
    <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: 'Wallet' }} />
    <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Schedule' }} />
    <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile' }} />
  </Tab.Navigator>
);

export const RootNavigator: React.FC = () => {
  const { currentUser, authLoading } = useApp();

  if (authLoading) {
    return (
      <View style={styles.outer}>
        <View style={styles.shell}>
          <View style={styles.loader}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.outer}>
      <View style={styles.shell}>
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            {currentUser ? (
              <>
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen
                  name="Notifications"
                  component={NotificationsScreen}
                  options={{
                    headerShown: true,
                    title: 'Notifications',
                    headerStyle: { backgroundColor: colors.surface },
                    headerTintColor: colors.text,
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerShadowVisible: false,
                  }}
                />
              </>
            ) : (
              <Stack.Screen name="Auth" component={AuthScreen} />
            )}
          </Stack.Navigator>
        </NavigationContainer>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? colors.outerBg : colors.background,
    alignItems: Platform.OS === 'web' ? 'center' : 'stretch',
  },
  shell: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 520 : undefined,
    backgroundColor: colors.background,
    ...(Platform.OS === 'web' ? shadows.elevated : {}),
    overflow: 'hidden',
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconPill: {
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  tabIconPillActive: {
    backgroundColor: colors.primarySoft,
  },
});
