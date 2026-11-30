import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrimaryButton from '../components/PrimaryButton';
import { colors, fontFamily, radius, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';

export default function JoinHouseholdScreen() {
  const { refreshHousehold, signOut } = useAuth();
  const [mode, setMode] = useState<'join' | 'create'>('join');

  const [code, setCode] = useState('');
  const [joinName, setJoinName] = useState('');

  const [householdName, setHouseholdName] = useState('');
  const [createName, setCreateName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin() {
    setError(null);
    const trimmedCode = code.trim();
    const trimmedName = joinName.trim();

    if (!trimmedCode) {
      setError('Enter the invite code you were sent.');
      return;
    }
    if (!trimmedName) {
      setError('Tell us what to call you.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post(`/invites/${trimmedCode}/accept`, { display_name: trimmedName });
      await refreshHousehold();
    } catch (err) {
      console.error('Failed to accept invite', err);
      setError('That code is invalid, expired, or already used.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreate() {
    setError(null);
    const trimmedHousehold = householdName.trim();
    const trimmedName = createName.trim();

    if (!trimmedHousehold) {
      setError('Give your household a name.');
      return;
    }
    if (!trimmedName) {
      setError('Tell us what to call you.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/households', { name: trimmedHousehold, display_name: trimmedName });
      await refreshHousehold();
    } catch (err) {
      console.error('Failed to create household', err);
      setError('Could not create the household. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Hearth</Text>
        <Text style={styles.subtitle}>
          {mode === 'join' ? 'Join your household' : 'Start a new household'}
        </Text>

        <View style={styles.toggleRow}>
          <Pressable
            onPress={() => setMode('join')}
            style={mode === 'join' ? styles.toggleActive : styles.toggleInactive}
          >
            <Text style={mode === 'join' ? styles.toggleLabelActive : styles.toggleLabel}>I have an invite</Text>
          </Pressable>
          <Pressable
            onPress={() => setMode('create')}
            style={mode === 'create' ? styles.toggleActive : styles.toggleInactive}
          >
            <Text style={mode === 'create' ? styles.toggleLabelActive : styles.toggleLabel}>Start fresh</Text>
          </Pressable>
        </View>

        {mode === 'join' ? (
          <>
            <View>
              <Text style={styles.label}>Invite code</Text>
              <TextInput
                style={styles.input}
                value={code}
                onChangeText={setCode}
                autoCapitalize="none"
                placeholder="e.g. aZ3x9Qp1"
                placeholderTextColor={colors.textSecondary}
              />
            </View>
            <View>
              <Text style={styles.label}>Your name</Text>
              <TextInput
                style={styles.input}
                value={joinName}
                onChangeText={setJoinName}
                placeholder="e.g. Zainab"
                placeholderTextColor={colors.textSecondary}
              />
            </View>

            {error && <Text style={styles.errorText}>{error}</Text>}

            {submitting ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <PrimaryButton label="Join household" onPress={handleJoin} />
            )}
          </>
        ) : (
          <>
            <View>
              <Text style={styles.label}>Household name</Text>
              <TextInput
                style={styles.input}
                value={householdName}
                onChangeText={setHouseholdName}
                placeholder="e.g. Flat 4B, Chevron Drive"
                placeholderTextColor={colors.textSecondary}
              />
            </View>
            <View>
              <Text style={styles.label}>Your name</Text>
              <TextInput
                style={styles.input}
                value={createName}
                onChangeText={setCreateName}
                placeholder="e.g. Nene"
                placeholderTextColor={colors.textSecondary}
              />
            </View>

            {error && <Text style={styles.errorText}>{error}</Text>}

            {submitting ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <PrimaryButton label="Create household" onPress={handleCreate} />
            )}
          </>
        )}

        <Pressable style={styles.signOutLink} onPress={() => signOut()}>
          <Text style={styles.signOutLabel}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.lg,
  },
  title: {
    fontFamily: fontFamily.extrabold,
    fontSize: 28,
    color: colors.primary,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    padding: 4,
    gap: 4,
  },
  toggleActive: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.button - 4,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  toggleInactive: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.button - 4,
    alignItems: 'center',
  },
  toggleLabelActive: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.surface,
  },
  toggleLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.textSecondary,
  },
  label: {
    fontFamily: fontFamily.semibold,
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  errorText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
  },
  signOutLink: {
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  signOutLabel: {
    fontFamily: fontFamily.semibold,
    fontSize: 13,
    color: colors.textSecondary,
  },
});