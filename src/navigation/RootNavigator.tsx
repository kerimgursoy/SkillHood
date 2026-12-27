import React, { useEffect } from 'react';
import {
  NavigationContainer,
  ParamListBase,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { colors, fonts, shadows } from '../theme/theme';
import { subscribeToPushEvents } from '../utils/pushNotifications';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef<ParamListBase>();

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IconName; idle: IconName }> = {
  Explore: { active: 'compass', idle: 'compass-outline' },
  Exchanges: { active: 'swap-horizontal', idle: 'swap-horizontal-outline' },
  Wallet: { active: 'wallet', idle: 'wallet-outline' },
  Schedule: { active: 'calendar', idle: 'calendar-outline' },
  Profile: { active: 'person', idle: 'person-outline' },
};

const MainTabs: React.FC = () => {
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, 8);

  return (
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
        tabBarActiveTintColor: '#FFFFFF',
        tabBarInactiveTintColor: '#CFCABB',
        tabBarHideOnKeyboard: Platform.OS !== 'web',
        tabBarStyle: {
          backgroundColor: colors.ink,
          borderTopColor: colors.ink,
          height: 60 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 8,
        },
        // React Navigation gives the icon a fixed-size box, so the icon is drawn on its own
        // (a padded wrapper got clipped on iPhone). The active tab is marked under its label,
        // like the pink bar in design D.
        tabBarIcon: ({ color, focused }) => {
          const icon = TAB_ICONS[route.name];
          return (
            <Ionicons
              name={icon ? (focused ? icon.active : icon.idle) : 'ellipse-outline'}
              size={22}
              color={focused ? colors.pink : color}
            />
          );
        },
        tabBarLabel: ({ focused, color, children }) => (
          <View style={styles.tabLabelWrap}>
            <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>
              {children}
            </Text>
            <View style={[styles.tabIndicator, focused && styles.tabIndicatorActive]} />
          </View>
        ),
      })}
    >
      {/* Route names stay the same (push-notification taps and screens navigate by them);
          only the visible titles and tab labels follow design D. */}
      <Tab.Screen
        name="Explore"
        component={ExploreScreen}
        options={{ title: "What's on the board?", tabBarLabel: 'Explore' }}
      />
      <Tab.Screen
        name="Exchanges"
        component={ExchangesScreen}
        options={{ title: 'Your exchanges', tabBarLabel: 'Swaps' }}
      />
      <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: 'Wallet' }} />
      <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Schedule' }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Me', tabBarLabel: 'Me' }} />
    </Tab.Navigator>
  );
};

export const RootNavigator: React.FC = () => {
  const { currentUser, authLoading } = useApp();

  useEffect(() => {
    if (!currentUser) return;
    return subscribeToPushEvents({
      onTapped: (data) => {
        if (!navigationRef.isReady()) return;
        const actionUrl = data.action_url ?? '';
        if (actionUrl.startsWith('/liveexchanges')) {
          navigationRef.navigate('Main', { screen: 'Exchanges', params: { tab: 'LIVE' } });
        } else if (actionUrl.startsWith('/serviceexchanges')) {
          navigationRef.navigate('Main', { screen: 'Exchanges', params: { tab: 'SERVICE' } });
        } else {
          navigationRef.navigate('Notifications');
        }
      },
    });
  }, [currentUser]);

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
        <NavigationContainer ref={navigationRef}>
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
                    headerStyle: { backgroundColor: colors.background },
                    headerTintColor: colors.text,
                    headerTitleStyle: { fontFamily: fonts.display, fontSize: 22 },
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
  tabLabelWrap: { alignItems: 'center', gap: 3 },
  tabLabel: {
    fontFamily: fonts.display,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  tabIndicator: { width: 22, height: 3, borderRadius: 2, backgroundColor: 'transparent' },
  tabIndicatorActive: { backgroundColor: colors.pink },
});
