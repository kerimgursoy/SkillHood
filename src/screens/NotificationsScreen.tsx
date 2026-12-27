import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NavigationProp, ParamListBase, useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { AppNotification } from '../types/models';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';
import { formatRelative } from '../utils/datetime';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// One icon per kind of event the backend sends (see NotificationService callers).
const TYPE_ICONS: Record<string, IconName> = {
  LIVE_BOOKED: 'calendar-outline',
  LIVE_LINK_SET: 'videocam-outline',
  LIVE_CANCELLED: 'close-circle-outline',
  CONFIRMATION_PENDING: 'hourglass-outline',
  EXCHANGE_COMPLETED: 'checkmark-circle-outline',
  CREDIT_SETTLED: 'wallet-outline',
  SERVICE_REQUESTED: 'briefcase-outline',
  SERVICE_STATUS_UPDATED: 'sync-outline',
  SERVICE_CANCELLED: 'close-circle-outline',
  SERVICE_DISPUTED: 'alert-circle-outline',
};

export const NotificationsScreen: React.FC = () => {
  const {
    notifications,
    unreadCount,
    notificationsLoading,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useApp();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState<string | null>(null);

  // Always show the latest when the screen opens.
  useFocusEffect(
    useCallback(() => {
      refreshNotifications();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  const open = async (n: AppNotification) => {
    setError(null);
    const targetTab = n.action_url.startsWith('/liveexchanges')
      ? 'LIVE'
      : n.action_url.startsWith('/serviceexchanges')
        ? 'SERVICE'
        : null;

    if (targetTab) {
      // Optimistic state flips immediately in markNotificationRead, so navigate right away.
      if (!n.is_read) {
        void markNotificationRead(n._id);
      }
      navigation.navigate('Main', { screen: 'Exchanges', params: { tab: targetTab } });
      return;
    }

    if (!n.is_read) {
      const res = await markNotificationRead(n._id);
      if (!res.ok) setError(res.error ?? 'Could not mark as read.');
    }
  };

  const readAll = async () => {
    setError(null);
    const res = await markAllNotificationsRead();
    if (!res.ok) setError(res.error ?? 'Could not mark all as read.');
  };

  const renderItem = ({ item }: { item: AppNotification }) => (
    <Pressable
      style={[styles.card, !item.is_read && styles.cardUnread]}
      onPress={() => open(item)}
      accessibilityRole="button"
      accessibilityLabel={`${item.is_read ? '' : 'Unread. '}${item.title}. ${item.message}`}
    >
      <View style={[styles.iconWrap, !item.is_read && styles.iconWrapUnread]}>
        <Ionicons
          name={TYPE_ICONS[item.type] ?? 'notifications-outline'}
          size={20}
          color={item.is_read ? colors.textMuted : colors.primary}
        />
      </View>
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, !item.is_read && styles.titleUnread]} numberOfLines={2}>
            {item.title}
          </Text>
          {!item.is_read && <View style={styles.dot} />}
        </View>
        <Text style={styles.message}>{item.message}</Text>
        <Text style={styles.time}>{formatRelative(item.created_at)}</Text>
      </View>
    </Pressable>
  );

  return (
    <View style={styles.container}>
      <View style={styles.topWrap}>
        <View style={styles.topBar}>
          <Text style={styles.summary}>{unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}</Text>
          {unreadCount > 0 && (
            <Pressable onPress={readAll} hitSlop={8}>
              <Text style={styles.readAll}>Mark all as read</Text>
            </Pressable>
          )}
        </View>
      </View>

      {(error || notificationsError) && (
        <Pressable style={styles.errorBanner} onPress={() => setError(null)}>
          <Text style={styles.errorText}>{error ?? notificationsError}</Text>
        </Pressable>
      )}

      <FlatList
        data={notifications}
        keyExtractor={(n) => n._id}
        renderItem={renderItem}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: Math.max(insets.bottom, spacing.md) },
        ]}
        refreshControl={<RefreshControl refreshing={notificationsLoading} onRefresh={refreshNotifications} />}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="notifications-off-outline" size={36} color={colors.textMuted} />
            <Text style={styles.empty}>{notificationsLoading ? 'Loading...' : 'No notifications yet.'}</Text>
            {!notificationsLoading && (
              <Text style={styles.emptyHint}>Bookings, deliveries and payments will show up here.</Text>
            )}
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topWrap: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  summary: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.textMuted },
  readAll: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.primary },
  errorBanner: { backgroundColor: colors.dangerSoft, paddingHorizontal: spacing.md, paddingVertical: 10 },
  errorText: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  list: {
    padding: spacing.md,
    gap: 10,
    flexGrow: 1,
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 2,
    borderColor: colors.border,
    ...shadows.card,
  },
  cardUnread: { borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  iconWrapUnread: { backgroundColor: colors.surface },
  body: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontFamily: fonts.bodySemi, flex: 1, fontSize: 14, color: colors.text },
  titleUnread: { fontFamily: fonts.bodyHeavy },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  message: { fontFamily: fonts.body, fontSize: 13, color: colors.text, lineHeight: 19 },
  time: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
  emptyWrap: { alignItems: 'center', marginTop: 60, gap: 6 },
  empty: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  emptyHint: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, textAlign: 'center' },
});
