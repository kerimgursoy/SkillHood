import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { AuthScreen } from '../screens/AuthScreen';
import { PlaceholderScreen } from '../screens/PlaceholderScreen';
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
    <Tab.Screen name="Explore">
      {() => <PlaceholderScreen name="Explore Marketplace" description="Phase 2: Search, filters & live credit valuation." />}
    </Tab.Screen>
    <Tab.Screen name="Exchanges">
      {() => <PlaceholderScreen name="My Exchanges" description="Phase 3: Live sessions, dual confirmation & service tasks." />}
    </Tab.Screen>
    <Tab.Screen name="Wallet">
      {() => <PlaceholderScreen name="Credit Wallet" description="Phase 4: Balance, escrow & 4-factor formula breakdown." />}
    </Tab.Screen>
    <Tab.Screen name="Schedule">
      {() => <PlaceholderScreen name="Schedule & Availability" description="Phase 4: Weekly slots & conflict checks." />}
    </Tab.Screen>
    <Tab.Screen name="Profile">
      {() => <PlaceholderScreen name="Profile & Privacy" description="Phase 5: Bio, skills, GDPR/KVKK export & delete." showLogout />}
    </Tab.Screen>
  </Tab.Navigator>
);

export const RootNavigator: React.FC = () => {
  const { currentUser } = useApp();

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