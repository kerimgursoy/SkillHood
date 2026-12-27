import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ValuationBreakdown } from '../types/models';
import { colors, radius, spacing, fonts } from '../theme/theme';

interface Props {
  breakdown: ValuationBreakdown;
  title?: string;
}

export const ValuationBreakdownCard: React.FC<Props> = ({
  breakdown,
  title = 'Dynamic Credit Valuation',
}) => {
  const rows = [
    { label: 'Base Rate', value: `${breakdown.base_rate.toFixed(1)} CR` },
    { label: 'Skill Value', value: `× ${breakdown.skill_value.toFixed(2)}` },
    { label: 'Demand Factor', value: `× ${breakdown.demand_factor.toFixed(2)}` },
    { label: 'Reputation Factor', value: `× ${breakdown.reputation_factor.toFixed(2)}` },
  ];

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {rows.map((row) => (
        <View key={row.label} style={styles.row}>
          <Text style={styles.label}>{row.label}</Text>
          <Text style={styles.value}>{row.value}</Text>
        </View>
      ))}
      <View style={styles.divider} />
      <View style={styles.row}>
        <Text style={styles.totalLabel}>Total Escrow Cost</Text>
        <Text style={styles.totalValue}>{breakdown.total_credits.toFixed(2)} CR</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    gap: 6,
  },
  title: { fontFamily: fonts.bodyBold,
    fontSize: 13,
    color: colors.primary,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  value: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text },
  divider: {
    height: 1,
    backgroundColor: colors.primaryBorder,
    marginVertical: 4,
  },
  totalLabel: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
  totalValue: { fontFamily: fonts.bodyHeavy, fontSize: 16, color: colors.primary },
});