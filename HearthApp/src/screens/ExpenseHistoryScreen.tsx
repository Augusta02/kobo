import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import Card from '../components/Card';
import IconBadge from '../components/IconBadge';
import BackButton from '../components/BackButton';
import { colors, fontFamily, spacing } from '../theme';
import { useAuth } from '../lib/AuthContext';
import { api } from '../lib/apiClient';
import { subscribeToDataChanged } from '../lib/events';

type ExpenseContribution = { member_id: string; amount_contributed: number };
type ExpenseSplit = { member_id: string; share_amount: number; paid: boolean };
type Expense = {
  id: string;
  name: string;
  category: string;
  total_amount: number;
  created_at: string;
  contributions: ExpenseContribution[];
  splits: ExpenseSplit[];
};

function formatNaira(value: number) {
  return `₦${Math.round(value).toLocaleString()}`;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ExpenseHistoryScreen() {
  const navigation = useNavigation();
  const { household, members } = useAuth();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  const loadExpenses = useCallback(async () => {
    if (!household) return;
    try {
      const data = await api.get<Expense[]>(`/households/${household.id}/expenses`);
      setExpenses(data);
    } catch (err) {
      console.error('Failed to load expenses', err);
    } finally {
      setLoading(false);
    }
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      loadExpenses();
    }, [loadExpenses])
  );

  useEffect(() => {
    const unsubscribe = subscribeToDataChanged(loadExpenses);
    return unsubscribe;
  }, [loadExpenses]);

  const nameFor = (memberId: string) =>
    members.find((m) => m.id === memberId)?.display_name ?? 'Someone';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <Text style={styles.headerTitle}>Expense history</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : expenses.length === 0 ? (
          <Text style={styles.emptyText}>No expenses logged yet.</Text>
        ) : (
          expenses.map((expense) => {
            const payers = expense.contributions.filter((c) => c.amount_contributed > 0);
            const payerLabel =
              payers.length === 0
                ? 'Not yet paid'
                : payers.length === 1
                ? `Paid by ${nameFor(payers[0].member_id)}`
                : `Paid by ${payers.map((p) => nameFor(p.member_id)).join(', ')}`;

            return (
              <Card key={expense.id} style={styles.card}>
                <View style={styles.row}>
                  <IconBadge tone="primary">
                    <Feather name="shopping-bag" size={18} color={colors.primary} />
                  </IconBadge>
                  <View style={styles.body}>
                    <Text style={styles.name}>{expense.category}</Text>
                    <Text style={styles.subtitle}>
                      {formatDate(expense.created_at)} · {payerLabel} · split {expense.splits.length} way
                      {expense.splits.length > 1 ? 's' : ''}
                    </Text>
                  </View>
                  <Text style={styles.amount}>{formatNaira(expense.total_amount)}</Text>
                </View>
              </Card>
            );
          })
        )}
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
  headerTitle: {
    fontFamily: fontFamily.extrabold,
    fontSize: 19,
    color: colors.textPrimary,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  card: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  body: { flex: 1 },
  name: { fontFamily: fontFamily.bold, fontSize: 15, color: colors.textPrimary },
  subtitle: { fontFamily: fontFamily.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  amount: { fontFamily: fontFamily.bold, fontSize: 14, color: colors.textPrimary },
});