import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme/theme';

export interface TrailStep {
  label: string;
  detail?: string;
}

interface Props {
  steps: TrailStep[];
  /** how many steps are finished (0..steps.length) */
  done: number;
  /** colour of the finished part, usually the skill's category colour */
  color: string;
  /** shown instead of the next step when the exchange was cancelled or disputed */
  stoppedLabel?: string;
}

/**
 * Design D: an exchange shown as a line of stops, from booking to payment.
 * Finished stops are filled, the next one is a ring, later ones are grey.
 */
export const StepTrail: React.FC<Props> = ({ steps, done, color, stoppedLabel }) => (
  <View style={styles.wrap}>
    {steps.map((step, i) => {
      const finished = i < done;
      const next = i === done && !stoppedLabel;
      const last = i === steps.length - 1;
      return (
        <View key={step.label} style={styles.row}>
          <View style={styles.rail}>
            <View
              style={[
                styles.dot,
                finished && { backgroundColor: color, borderColor: colors.border, borderWidth: 2 },
                next && { borderColor: color, borderWidth: 3, backgroundColor: colors.surface },
              ]}
            />
            {!last && (
              // the line leaving a finished stop is coloured; the rest is grey
              <View style={[styles.line, { backgroundColor: i < done ? color : colors.borderSoft }]} />
            )}
          </View>
          <Text style={[styles.text, !finished && !next && styles.textLater]} numberOfLines={2}>
            <Text style={styles.label}>{step.label}</Text>
            {step.detail ? ` · ${step.detail}` : ''}
          </Text>
        </View>
      );
    })}
    {stoppedLabel ? <Text style={styles.stopped}>{stoppedLabel}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  wrap: { marginTop: 4, marginBottom: 2 },
  row: { flexDirection: 'row', gap: 12, minHeight: 34 },
  rail: { width: 14, alignItems: 'center' },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 3,
    borderColor: colors.borderSoft,
    backgroundColor: colors.surface,
    marginTop: 2,
  },
  line: { width: 4, flex: 1, marginVertical: 1 },
  text: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.text, lineHeight: 18 },
  textLater: { color: colors.textMuted },
  label: { fontFamily: fonts.bodyHeavy },
  stopped: {
    fontFamily: fonts.monoBold,
    fontSize: 12,
    color: colors.warning,
    textTransform: 'uppercase',
    marginTop: 2,
  },
});
