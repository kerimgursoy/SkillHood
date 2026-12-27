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
          <View style={styles.brandBadge}>
            <Ionicons name="swap-horizontal" size={26} color="#FFFFFF" />
          </View>
          <Text style={styles.brand}>SkillHood</Text>
          <Text style={styles.tagline}>
            Trade live 1-on-1 lessons and creative tasks using community credits.
          </Text>
          <View style={styles.highlights}>
            <View style={styles.highlightChip}>
              <Ionicons name="sparkles-outline" size={13} color={colors.primaryDark} />
              <Text style={styles.highlightText}>100 CR starter</Text>
            </View>
            <View style={styles.highlightChip}>
              <Ionicons name="videocam-outline" size={13} color={colors.primaryDark} />
              <Text style={styles.highlightText}>Live sessions</Text>
            </View>
            <View style={styles.highlightChip}>
              <Ionicons name="shield-checkmark-outline" size={13} color={colors.primaryDark} />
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
              <ActivityIndicator color="#FFFFFF" />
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
  hero: { alignItems: 'center', gap: 10 },
  brandBadge: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.elevated,
  },
  brand: { fontFamily: fonts.bodyHeavy,
    fontSize: 30,
    color: colors.text,
    letterSpacing: -0.6,
  },
  tagline: { fontFamily: fonts.body,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  highlights: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  highlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  highlightText: { fontFamily: fonts.bodyBold, fontSize: 11, color: colors.primaryDark },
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
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    padding: 4,
    gap: 4,
    marginBottom: 4,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.sm - 2,
    alignItems: 'center',
  },
  modeBtnActive: {
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  modeText: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.textMuted },
  modeTextActive: { color: colors.text },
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
  button: {
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.sm,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { fontFamily: fonts.bodyBold, color: '#FFFFFF', fontSize: 15 },
});
