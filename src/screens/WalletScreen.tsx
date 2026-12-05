import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useApp } from '../context/AppContext';
import { calculateCreditValuation } from '../engine/creditReputation';
import { ValuationBreakdownCard } from '../components/ValuationBreakdownCard';
import { Transaction } from '../types/models';
import { colors, radius, spacing } from '../theme/theme';

const DEMAND_PRESETS = [0.7, 1.0, 1.4, 2.0, 3.0]; // 3.0 -> tavan 2.5'e sıkıştırılır

export const WalletScreen: React.FC = () => {
  const { currentUser, users, categories, transactions } = useApp();
  const [selectedCategoryId, setSelectedCategoryId] = useState(categories[0]?._id ?? 'c1');
  const [selectedProviderId, setSelectedProviderId] = useState(users[1]?._id ?? 'u2');
  const [demandOverride, setDemandOverride] = useState<number | null>(null);

  const selectedCategory = categories.find((c) => c._id === selectedCategoryId) ?? categories[0];
  const selectedProvider = users.find((u) => u._id === selectedProviderId) ?? users[0];

  const simBreakdown = useMemo(
    () =>
      calculateCreditValuation(
        selectedCategory?.base_skill_value ?? 1.0,
        demandOverride ?? selectedCategory?.demand_factor ?? 1.0,
        selectedProvider?.reputation_factor ?? 1.0
      ),
    [selectedCategory, selectedProvider, demandOverride]
  );

  const userTransactions = useMemo(() => {
    if (!currentUser) return [];
    return transactions.filter(
      (t) => t.sender_id === currentUser._id || t.receiver_id === currentUser._id
    );
  }, [transactions, currentUser]);

  const getUsername = (id: string) => users.find((u) => u._id === id)?.username ?? id;

  const renderTx = ({ item }: { item: Transaction }) => {
    const isIncoming = item.receiver_id === currentUser?._id;
    return (
      <View style={styles.txCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.txType}>
            {item.exchange_type} • {item.status}
          </Text>
          <Text style={[styles.txAmount, isIncoming ? styles.creditIn : styles.creditOut]}>
            {isIncoming ? '+' : '-'}
            {item.amount.toFixed(2)} CR
          </Text>
        </View>
        <Text style={styles.txMeta}>
          @{getUsername(item.sender_id)} → @{getUsername(item.receiver_id)} •{' '}
          {item.created_at.slice(0, 10)}
        </Text>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.balanceGrid}>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Available</Text>
          <Text style={styles.balanceValue}>
            {(currentUser?.wallet.available_balance ?? 0).toFixed(2)} CR
          </Text>
        </View>
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>In Escrow</Text>
          <Text style={[styles.balanceValue, styles.escrowValue]}>
            {(currentUser?.wallet.escrow_balance ?? 0).toFixed(2)} CR
          </Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Credit Engine Simulator</Text>
        <Text style={styles.hint}>Select category, provider reputation, and demand:</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
          {categories.map((c) => (
            <Pressable
              key={c._id}
              style={[styles.pill, selectedCategoryId === c._id && styles.pillActive]}
              onPress={() => {
                setSelectedCategoryId(c._id);
                setDemandOverride(null);
              }}
            >
              <Text style={[styles.pillText, selectedCategoryId === c._id && styles.pillTextActive]}>
                {c.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.pillRow}>
          {users.map((u) => (
            <Pressable
              key={u._id}
              style={[styles.pill, selectedProviderId === u._id && styles.pillActive]}
              onPress={() => setSelectedProviderId(u._id)}
            >
              <Text style={[styles.pillText, selectedProviderId === u._id && styles.pillTextActive]}>
                @{u.username} ({u.reputation_factor}x)
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.pillRow}>
          {DEMAND_PRESETS.map((d) => {
            const active = (demandOverride ?? selectedCategory?.demand_factor) === d;
            return (
              <Pressable
                key={d}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setDemandOverride(d)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  Demand {d.toFixed(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ValuationBreakdownCard breakdown={simBreakdown} title="Calculated Formula Output" />
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Ledger & Audit History ({userTransactions.length})</Text>
        <FlatList
          data={userTransactions}
          keyExtractor={(item) => item._id}
          renderItem={renderTx}
          scrollEnabled={false}
          contentContainerStyle={styles.txList}
          ListEmptyComponent={<Text style={styles.empty}>No transactions yet.</Text>}
        />
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.lg },
  balanceGrid: { flexDirection: 'row', gap: spacing.sm },
  balanceCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  balanceLabel: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
  balanceValue: { fontSize: 20, fontWeight: '800', color: colors.primary },
  escrowValue: { color: colors.warning },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { fontSize: 12, color: colors.textMuted },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  pillTextActive: { color: '#FFFFFF' },
  txList: { gap: 8 },
  txCard: {
    padding: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  txType: { fontSize: 12, fontWeight: '700', color: colors.text },
  txAmount: { fontSize: 14, fontWeight: '800' },
  creditIn: { color: colors.success },
  creditOut: { color: colors.danger },
  txMeta: { fontSize: 11, color: colors.textMuted },
  empty: { color: colors.textMuted, fontSize: 13 },
});