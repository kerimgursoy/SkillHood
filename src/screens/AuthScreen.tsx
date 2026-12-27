import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { BrandMark } from '../components/BrandMark';
import { colors, radius, shadows, spacing, fonts } from '../theme/theme';

export const AuthScreen: React.FC = () => {
  const { login, register } = useApp();
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const handleSubmit = async () => {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    const result = isRegister
      ? await register(username, email, password)
      : await login(email, password);
    if (!result.ok) {
      setError(result.error ?? 'Authentication failed.');
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <BrandMark size={88} />
          <Text style={styles.eyebrow}>THE NEIGHBOURHOOD SKILL BOARD</Text>
          <Text style={styles.brand}>SkillHood</Text>
          <Text style={styles.tagline}>
            Trade live 1-on-1 lessons and creative tasks using community credits.
          </Text>
          <View style={styles.highlights}>
            <View style={[styles.highlightChip, styles.chipInk]}>
              <Ionicons name="sparkles-outline" size={12} color={colors.onInk} />
              <Text style={[styles.highlightText, styles.chipInkText]}>100 CR starter</Text>
            </View>
            <View style={[styles.highlightChip, styles.chipLive]}>
              <Ionicons name="videocam-outline" size={12} color={colors.ink} />
              <Text style={styles.highlightText}>Live sessions</Text>
            </View>
            <View style={[styles.highlightChip, styles.chipPink]}>
              <Ionicons name="shield-checkmark-outline" size={12} color={colors.ink} />
              <Text style={styles.highlightText}>Escrow protected</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.modeTrack}>
            <Pressable
              style={[styles.modeBtn, !isRegister && styles.modeBtnActive]}
              onPress={() => {
                setError(null);
                setIsRegister(false);
              }}
            >
              <Text style={[styles.modeText, !isRegister && styles.modeTextActive]}>Sign In</Text>
            </Pressable>
            <Pressable
              style={[styles.modeBtn, isRegister && styles.modeBtnActive]}
              onPress={() => {
                setError(null);
                setIsRegister(true);
              }}
            >
              <Text style={[styles.modeText, isRegister && styles.modeTextActive]}>Create Account</Text>
            </Pressable>
          </View>

          {isRegister && (
            <View style={styles.inputRow}>
              <Ionicons name="person-outline" size={18} color={colors.textMuted} />
              <TextInput
                style={styles.input}
                placeholder="Username"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                returnKeyType="next"
                onSubmitEditing={() => {
                  if (email.trim() && password) {
                    void handleSubmit();
                  } else {
                    emailRef.current?.focus();
                  }
                }}
                value={username}
                onChangeText={setUsername}
              />
            </View>
          )}

          <View style={styles.inputRow}>
            <Ionicons name="mail-outline" size={18} color={colors.textMuted} />
            <TextInput
              ref={emailRef}
              style={styles.input}
              placeholder="Email address"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              returnKeyType="next"
              onSubmitEditing={() => {
                if (password && (!isRegister || username.trim())) {
                  void handleSubmit();
                } else {
                  passwordRef.current?.focus();
                }
              }}
              value={email}
              onChangeText={setEmail}
            />
          </View>

          <View style={styles.inputRow}>
            <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} />
            <TextInput
              ref={passwordRef}
              style={styles.input}
              placeholder="Password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              returnKeyType="go"
              onSubmitEditing={() => {
                void handleSubmit();
              }}
              value={password}
              onChangeText={setPassword}
            />
          </View>

          {error && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color={colors.danger} />
              <Text style={styles.error}>{error}</Text>
            </View>
          )}

          <Pressable
            style={[styles.button, submitting && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={colors.onInk} />
            ) : (
              <Text style={styles.buttonText}>{isRegister ? 'Get Started' : 'Sign In'}</Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.lg,
  },
  hero: { alignItems: 'center', gap: 8 },
  eyebrow: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    letterSpacing: 1.2,
    color: colors.textMuted,
    marginTop: 6,
  },
  brand: {
    fontFamily: fonts.display,
    fontSize: 54,
    lineHeight: 56,
    color: colors.text,
    textTransform: 'uppercase',
  },
  tagline: { fontFamily: fonts.body,
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 320,
  },
  highlights: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipInk: { backgroundColor: colors.ink },
  chipLive: { backgroundColor: colors.live },
  chipPink: { backgroundColor: colors.pink },
  highlightText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    color: colors.ink,
    textTransform: 'uppercase',
  },
  chipInkText: { color: colors.onInk },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 2,
    borderColor: colors.border,
    gap: 12,
    ...shadows.card,
  },
  modeTrack: {
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
    marginBottom: 4,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  modeBtnActive: {
    backgroundColor: colors.ink,
  },
  modeText: { fontFamily: fonts.bodyHeavy, fontSize: 14, color: colors.text },
  modeTextActive: { color: colors.onInk },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    backgroundColor: colors.surfaceSubtle,
  },
  input: { fontFamily: fonts.body,
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerSoft,
    padding: 10,
    borderRadius: radius.sm,
  },
  error: { fontFamily: fonts.bodySemi, color: colors.danger, fontSize: 13, flex: 1 },
  // Main button as in the mockup: ink, uppercase, with a hard pink shadow.
  button: {
    backgroundColor: colors.ink,
    paddingVertical: 16,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    marginTop: 6,
    marginRight: 5,
    ...Platform.select({
      web: { boxShadow: `5px 5px 0 ${colors.pink}` },
      ios: {
        shadowColor: colors.pink,
        shadowOffset: { width: 5, height: 5 },
        shadowOpacity: 1,
        shadowRadius: 0,
      },
      default: {},
    }),
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: {
    fontFamily: fonts.bodyHeavy,
    color: colors.onInk,
    fontSize: 17,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
});
