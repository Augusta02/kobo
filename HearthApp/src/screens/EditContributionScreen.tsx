import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, Pressable, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import BackButton from '../components/BackButton';
import PrimaryButton from '../components/PrimaryButton';
import { colors, fontFamily, radius, spacing } from '../theme';
import { api } from '../lib/apiClient';
import { emitDataChanged } from '../lib/events';

export default function EditContributionScreen() {
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { goalId, contribution } = route.params;

  const [amount, setAmount] = useState(String(contribution.amount));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountValue = parseFloat(amount.replace(/,/g, '')) || 0;

  async function handleSubmit() {
    setError(null);
    if (!amountValue || amountValue <= 0) {
      setError('Enter a valid amount.');
      return;
    }
    setSubmitting(true);
    try {
      await api.patch(`/goals/${goalId}/contributions/${contribution.id}`, { amount: amountValue });
      emitDataChanged();
      navigation.goBack();
    } catch (err) {
      console.error('Failed to update contribution', err);
      setError("Couldn't save — check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleDelete() {
    Alert.alert('Delete contribution', "Delete this contribution? This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/goals/${goalId}/contributions/${contribution.id}`);
            emitDataChanged();
            navigation.goBack();
          } catch (err) {
            console.error('Failed to delete contribution', err);
            setError('Could not delete the contribution. Try again.');
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Edit contribution</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <Text style={styles.label}>Amount</Text>
          <View style={styles.amountWrap}>
            <Text style={styles.currencySymbol} pointerEvents="none">₦</Text>
            <TextInput
              style={styles.amountInput}
              value={amount}
              onChangeText={(text) => setAmount(text.replace(/[^0-9.]/g, ''))}
              placeholder="0"
              placeholderTextColor={colors.textSecondary}
            />
          </View>
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        <PrimaryButton label={submitting ? 'Saving…' : 'Save changes'} onPress={handleSubmit} disabled={submitting} />

        <Pressable onPress={handleDelete}>
          <Text style={styles.deleteLink}>Delete contribution</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  headerTitle: { fontFamily: fontFamily.extrabold, fontSize: 19, color: colors.textPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.lg },
  label: { fontFamily: fontFamily.semibold, fontSize: 12.5, color: colors.textSecondary, marginBottom: spacing.sm },
  amountWrap: { position: 'relative', justifyContent: 'center' },
  currencySymbol: {
    position: 'absolute',
    left: 16,
    fontFamily: fontFamily.extrabold,
    fontSize: 18,
    color: colors.textPrimary,
    zIndex: 1,
  },
  amountInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.input,
    paddingVertical: 14,
    paddingLeft: 36,
    paddingRight: 16,
    fontFamily: fontFamily.extrabold,
    fontSize: 18,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  errorText: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.error },
  deleteLink: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.error, textAlign: 'center' },
});