import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { AuthScreen } from '../screens/AuthScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { ExchangesScreen } from '../screens/ExchangesScreen';
import { WalletScreen } from '../screens/WalletScreen';
import { ScheduleScreen } from '../screens/ScheduleScreen';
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
    <Tab.Screen name="Explore" component={ExploreScreen} options={{ title: 'Explore Marketplace' }} />
    <Tab.Screen name="Exchanges" component={ExchangesScreen} options={{ title: 'My Exchanges' }} />
    <Tab.Screen name="Wallet" component={WalletScreen} options={{ title: 'Credit Wallet' }} />
    <Tab.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Schedule & Availability' }} />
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