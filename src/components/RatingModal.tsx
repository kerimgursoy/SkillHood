import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { ExchangeType } from '../types/models';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';

export interface RatingTarget {
  rateeId: string;
  rateeName: string;
  exchangeType: ExchangeType;
  exchangeId: string;
  title: string;
}

interface Props {
  target: RatingTarget | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const RatingForm: React.FC<{
  target: RatingTarget;
  onClose: () => void;
  onSuccess: (message: string) => void;
}> = ({ target, onClose, onSuccess }) => {
  const { submitRating } = useApp();
  const [score, setScore] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    const res = await submitRating(
      target.rateeId,
      target.exchangeType,
      target.exchangeId,
      score,
      feedback
    );
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not submit rating.');
      return;
    }
    onSuccess(`Rated @${target.rateeName} (${score}/5). Their reputation was recalculated.`);
    onClose();
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Rate Peer Exchange</Text>
      <Text style={styles.subtitle}>
        @{target.rateeName} • {target.title}
      </Text>

      <View style={styles.starsRow}>
        {[1, 2, 3, 4, 5].map((num) => (
          <Pressable key={num} onPress={() => setScore(num)} style={styles.starBtn}>
            <Ionicons
              name={num <= score ? 'star' : 'star-outline'}
              size={30}
              color={num <= score ? colors.warning : colors.border}
            />
          </Pressable>
        ))}
      </View>

      <TextInput
        style={[styles.input, styles.multiline]}
        multiline
        placeholder="Optional feedback on session quality or delivery..."
        value={feedback}
        onChangeText={setFeedback}
      />

      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.actions}>
        <Pressable style={styles.cancelBtn} onPress={onClose}>
          <Text style={styles.cancelText}>Later</Text>
        </Pressable>
        <Pressable style={styles.submitBtn} onPress={handleSubmit} disabled={submitting}>
          <Text style={styles.submitText}>{submitting ? 'Submitting...' : 'Submit Rating'}</Text>
        </Pressable>
      </View>
    </View>
  );
};

export const RatingModal: React.FC<Props> = ({ target, onClose, onSuccess }) => {
  if (!target) return null;

  return (
    <Modal visible={!!target} animationType="fade" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}
      >
        <RatingForm key={target.exchangeId} target={target} onClose={onClose} onSuccess={onSuccess} />
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.elevated,
  },
  title: { fontFamily: fonts.bodyHeavy, fontSize: 19, color: colors.text },
  subtitle: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  starsRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 4 },
  starBtn: { padding: 4 },
  input: { fontFamily: fonts.body,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 12,
    fontSize: 14,
    backgroundColor: colors.background,
    color: colors.text,
  },
  multiline: { minHeight: 76, textAlignVertical: 'top' },
  error: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
  },
  cancelText: { fontFamily: fonts.bodyBold, color: colors.text },
  submitBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  submitText: { fontFamily: fonts.bodyBold, color: '#FFFFFF' },
});