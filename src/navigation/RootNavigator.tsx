import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { AuthScreen } from '../screens/AuthScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { ExchangesScreen } from '../screens/ExchangesScreen';
import { WalletScreen } from '../screens/WalletScreen';
import { ScheduleScreen } from '../screens/ScheduleScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { colors } from '../theme/theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, IconName> = {
  Explore: 'compass-outline',
  Exchanges: 'swap-horizontal-outline',
  Wallet: 'wallet-outline',
  Schedule: 'calendar-outline',
  Profile: 'person-outline',
};

const MainTabs: React.FC = () => (
  <Tab.Navigator
    screenOptions={({ route }) => ({
      header: ({ options }) => <AppHeader title={options.title ?? route.name} />,
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.textMuted,
      tabBarIcon: ({ color, size }) => (
        <Ionicons name={TAB_ICONS[route.name] ?? 'ellipse-outline'} size={size} color={color} />
      ),
    })}
  >
    <Tab.Screen name="Explore" component={ExploreScreen} options={{ title: 'Explore Marketplace' }} />
    <Tab.Screen name="Exchanges" component={ExchangesScreen} options={{ title: 'My Exchanges' }} />
    <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: 'Credit Wallet' }} />
    <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Schedule & Availability' }} />
    <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile & Privacy' }} />
  </Tab.Navigator>
);

export const RootNavigator: React.FC = () => {
  const { currentUser, authLoading } = useApp();

  // While Firebase checks for a saved login, show a spinner instead of flashing the login screen.
  if (authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {currentUser ? (
          <Stack.Screen name="Main" component={MainTabs} />
        ) : (
          <Stack.Screen name="Auth" component={AuthScreen} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};