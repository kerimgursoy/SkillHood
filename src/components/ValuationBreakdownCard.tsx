import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ValuationBreakdown } from '../types/models';
import { colors, spacing, fonts } from '../theme/theme';

interface Props {
  breakdown: ValuationBreakdown;
  title?: string;
}

/**
 * A dashed rule, used on receipts. iOS only draws dashed borders reliably when all four sides
 * have one, so this is a 1px-tall box with a dashed outline, which reads as a single line.
 */
export const DashedRule: React.FC<{ thick?: boolean }> = ({ thick }) => (
  <View style={[styles.dashed, thick && styles.dashedThick]} />
);

/** The price breakdown, printed as a receipt (design D). Same numbers and formula as before. */
export const ValuationBreakdownCard: React.FC<Props> = ({
  breakdown,
  title = 'Price receipt',
}) => {
  const rows = [
    { label: 'Base rate', value: `${breakdown.base_rate.toFixed(2)} CR` },
    { label: 'Skill value', value: `× ${breakdown.skill_value.toFixed(2)}` },
    { label: 'Demand', value: `× ${breakdown.demand_factor.toFixed(2)}` },
    { label: 'Reputation', value: `× ${breakdown.reputation_factor.toFixed(2)}` },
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
      <View style={styles.ruleGap}>
        <DashedRule thick />
      </View>
      <View style={styles.row}>
        <Text style={styles.totalLabel}>TOTAL</Text>
        <Text style={styles.totalValue}>{breakdown.total_credits.toFixed(2)} CR</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderWidth: 2,
    borderColor: colors.border,
  },
  title: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.text,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 23, color: colors.text },
  value: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 23, color: colors.text },
  ruleGap: { marginTop: 6, marginBottom: 6 },
  dashed: {
    height: 1,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: 1,
  },
  dashedThick: { height: 2, borderWidth: 1.5 },
  totalLabel: { fontFamily: fonts.monoBold, fontSize: 18, color: colors.text },
  totalValue: { fontFamily: fonts.monoBold, fontSize: 18, color: colors.text },
});
