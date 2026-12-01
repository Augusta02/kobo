import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, KeyboardAvoidingView, Platform, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../lib/AuthContext';
import PrimaryButton from '../components/PrimaryButton';
import { Feather } from '@expo/vector-icons';
import { colors, fontFamily, radius } from '../theme';

export default function SignUpScreen() {
  const navigation = useNavigation();
  const { signUp } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await signUp(email.trim(), password);
      // No navigation call needed — AuthContext picks up the new session
      // automatically and the navigator routes to JoinHousehold.
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use') {
        setError('An account already exists with that email. Try signing in instead.');
      } else if (err?.code === 'auth/invalid-email') {
        setError('That email address looks invalid.');
      } else {
        setError('Could not create your account. Check your details and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.title}>Hearth</Text>
      <Text style={styles.subtitle}>Create your account</Text>

      <View style={styles.field}>
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="you@example.com"
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Password</Text>
        <View style={styles.passwordRow}>
          <TextInput
            style={styles.passwordInput}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            placeholder="At least 6 characters"
            placeholderTextColor={colors.textSecondary}
          />
          <Pressable onPress={() => setShowPassword((prev) => !prev)} style={styles.eyeButton}>
            <Feather name={showPassword ? 'eye-off' : 'eye'} size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Confirm password</Text>
        <TextInput
          style={styles.input}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry={!showPassword}
          placeholder="••••••••"
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <PrimaryButton
        label={submitting ? 'Creating account…' : 'Create account'}
        onPress={handleSubmit}
        disabled={submitting || !email || !password || !confirmPassword}
      />

      <Pressable onPress={() => navigation.navigate('Login' as never)} style={styles.switchLink}>
        <Text style={styles.switchLinkText}>Already have an account? Sign in</Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', paddingHorizontal: 20 },
  title: { fontFamily: fontFamily.bold, fontSize: 32, color: colors.primary, textAlign: 'center', marginBottom: 6 },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginBottom: 28 },
  field: { marginBottom: 16 },
  label: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.textPrimary, marginBottom: 6 },
  input: {
    fontFamily: fontFamily.regular, fontSize: 16, color: colors.textPrimary, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 12,
  },
  passwordRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, paddingRight: 8,
  },
  passwordInput: { flex: 1, fontFamily: fontFamily.regular, fontSize: 16, color: colors.textPrimary, paddingHorizontal: 14, paddingVertical: 12 },
  eyeButton: { padding: 6 },
  error: { fontFamily: fontFamily.regular, fontSize: 13, color: colors.error, marginBottom: 16, textAlign: 'center' },
  switchLink: { alignItems: 'center', marginTop: 20 },
  switchLinkText: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.primary },
});