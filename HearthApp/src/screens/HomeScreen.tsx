import { useState, useCallback, useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View, Pressable, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '../lib/AuthContext';
import Card from '../components/Card';
import Avatar from '../components/Avatar';
import AvatarStack from '../components/AvatarStack';
import IconBadge from '../components/IconBadge';
import MoneyText from '../components/MoneyText';
import BalancePill from '../components/BalancePill';
import { colors, fontFamily, spacing, radius } from '../theme';
import { api } from '../lib/apiClient';
import { subscribeToDataChanged } from '../lib/events';

type BillSplit = { member_id: string; share_amount: number; paid: boolean };
type Bill = {
  id: string;
  name: string;
  total_amount: number;
  num_days: number;
  next_due_date: string | null;
  is_due: boolean;
  splits: BillSplit[];
};

type BillBalance = {
  bill_id: string;
  bill_name: string;
  from_member_id: string;
  to_member_id: string;
  amount: number;
};

type ExpenseBalance = {
  expense_id: string;
  expense_name: string;
  from_member_id: string;
  to_member_id: string;
  amount: number;
};

type Rotation = {
  id: string;
  name: string;
  num_days: number;
  current_member_id: string | null;
  next_due_date: string | null;
  is_due: boolean;
  participant_ids: string[];
};

type Balance = { from_member_id: string; to_member_id: string; amount: number };

function formatNaira(value: number) {
  return `₦${Math.round(value).toLocaleString()}`;
}

function daysUntil(dateStr: string | null) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function dueLabel(isDue: boolean, daysAway: number | null) {
  if (isDue || (daysAway !== null && daysAway <= 0)) return 'due now';
  if (daysAway === 1) return 'due tomorrow';
  if (daysAway !== null) return `due in ${daysAway} days`;
  return '';
}

const quickActions = [
  { label: 'Bills', icon: 'credit-card' as const, tone: 'primary' as const, screen: 'Bills' },
  { label: 'Rotations', icon: 'refresh-cw' as const, tone: 'secondary' as const, screen: 'Rotations' },
  { label: 'Goals', icon: 'target' as const, tone: 'success' as const, screen: 'Goals' },
  { label: 'Invite', icon: 'user-plus' as const, tone: 'warning' as const, screen: 'Invite' },
];

export default function HomeScreen() {
  const navigation = useNavigation();
  const { household, member, members, allMembers, signOut } = useAuth();
  const [bills, setBills] = useState<Bill[]>([]);
  const [billBalances, setBillBalances] = useState<BillBalance[]>([]);
  const [expenseBalances, setExpenseBalances] = useState<ExpenseBalance[]>([]);
  const [rotations, setRotations] = useState<Rotation[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!household) return;
    setLoading(true);
    try {
      const [billsData, rotationsData, balancesData, billBalancesData, expenseBalancesData] = await Promise.all([
        api.get<Bill[]>(`/households/${household.id}/bills`),
        api.get<Rotation[]>(`/households/${household.id}/rotations`),
        api.get<Balance[]>(`/households/${household.id}/balances`),
        api.get<BillBalance[]>(`/households/${household.id}/bill-balances`),
        api.get<ExpenseBalance[]>(`/households/${household.id}/expense-balances`),
      ]);
      setBills(billsData);
      setRotations(rotationsData);
      setBalances(balancesData);
      setBillBalances(billBalancesData);
      setExpenseBalances(expenseBalancesData);
    } catch (err) {
      console.error('Failed to load home data', err);
    } finally {
      setLoading(false);
    }
  }, [household]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  useEffect(() => {
    const unsubscribe = subscribeToDataChanged(loadData);
    return unsubscribe;
  }, [loadData]);

  function displayNameFor(memberId: string | null) {
    const found = allMembers.find((m) => m.id === memberId);
    if (!found) return 'Unknown';
    return found.left_at ? `${found.display_name} (left)` : found.display_name;
  }

  const myBalances = balances.filter(
    (b) => b.from_member_id === member?.id || b.to_member_id === member?.id
  );

  const owedToMe = myBalances.filter((b) => b.to_member_id === member?.id);
  const iOwe = myBalances.filter((b) => b.from_member_id === member?.id);

  const owedToMeTotal = owedToMe.reduce((sum, b) => sum + Number(b.amount), 0);
  const iOweTotal = iOwe.reduce((sum, b) => sum + Number(b.amount), 0);

  async function handleSettleBillSplit(billId: string, debtorMemberId: string) {
    if (!household) return;
    try {
      await api.patch(`/households/${household.id}/bills/${billId}/splits/${debtorMemberId}/settle`);
      loadData();
    } catch (err) {
      console.error('Failed to settle bill split', err);
    }
  }

  async function handleSettleExpenseSplit(expenseId: string, debtorMemberId: string) {
    if (!household) return;
    try {
      await api.patch(`/households/${household.id}/expenses/${expenseId}/splits/${debtorMemberId}/settle`);
      loadData();
    } catch (err) {
      console.error('Failed to settle expense split', err);
    }
  }

  function handleMarkSettled(otherMemberId: string, amount: number, youAreOwed: boolean) {
    if (!household || !member) return;
    const otherName = displayNameFor(otherMemberId);
    const fromId = youAreOwed ? otherMemberId : member.id;
    const toId = youAreOwed ? member.id : otherMemberId;

    Alert.alert(
      'Mark settled',
      youAreOwed
        ? `Record that ${otherName} paid you ₦${Math.round(amount).toLocaleString()}? This won't move any money — it just updates the balance here.`
        : `Record that you paid ${otherName} ₦${Math.round(amount).toLocaleString()}? This won't move any money — it just updates the balance here.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark settled',
          onPress: async () => {
            try {
              await api.post(`/households/${household.id}/settlements`, {
                from_member_id: fromId,
                to_member_id: toId,
                amount,
              });
              loadData();
            } catch (err) {
              console.error('Failed to record settlement', err);
              Alert.alert('Error', 'Could not record this as settled. Try again.');
            }
          },
        },
      ]
    );
  }

  const myBillBalances = billBalances.filter(
    (b) => b.from_member_id === member?.id || b.to_member_id === member?.id
  );

  const myExpenseBalances = expenseBalances.filter(
    (b) => b.from_member_id === member?.id || b.to_member_id === member?.id
  );

  const upcomingRotation = [...rotations]
    .filter((r) => r.next_due_date)
    .sort((a, b) => new Date(a.next_due_date!).getTime() - new Date(b.next_due_date!).getTime())[0];

  const upcomingBills = [...bills]
    .filter((b) => b.next_due_date)
    .sort((a, b) => new Date(a.next_due_date!).getTime() - new Date(b.next_due_date!).getTime())
    .slice(0, 2);

  function BalanceRow({ otherId, amount, youAreOwed }: { otherId: string; amount: number; youAreOwed: boolean }) {
    const otherName = displayNameFor(otherId);
    return (
      <View style={styles.balancePersonRow}>
        <View style={styles.balancePersonLeft}>
          <Avatar initial={otherName.charAt(0).toUpperCase()} variant="tint" size={36} />
          <Text style={styles.balanceName}>{otherName}</Text>
        </View>
        <View style={styles.balancePersonRight}>
          <BalancePill amount={formatNaira(amount)} direction={youAreOwed ? 'in' : 'out'} size="sm" />
          <Pressable onPress={() => handleMarkSettled(otherId, amount, youAreOwed)} style={styles.settleLinkWrap}>
            <Text style={styles.settleLink}>Mark settled</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.wordmark}>Hearth</Text>
          <Pressable onPress={() => navigation.navigate('Invite' as never)} style={styles.inviteIcon}>
            <Feather name="users" size={18} color={colors.textSecondary} />
          </Pressable>
          <Pressable onPress={() => signOut()} style={styles.inviteIcon}>
            <Feather name="log-out" size={18} color={colors.textSecondary} />
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.lg }} />
        ) : (
          <>
            <Card style={styles.overviewCard}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderLeft}>
                  <IconBadge tone="success" size={40}>
                    <Feather name="arrow-down-left" size={18} color={colors.success} />
                  </IconBadge>
                  <Text style={styles.cardTitle}>You're owed</Text>
                </View>
                <BalancePill amount={formatNaira(owedToMeTotal)} direction="in" size="lg" />
              </View>
              {owedToMe.length === 0 ? (
                <Text style={styles.emptyRowText}>No one owes you right now.</Text>
              ) : (
                owedToMe.map((b, index) => (
                  <View key={index} style={index > 0 && styles.rowDivider}>
                    <BalanceRow otherId={b.from_member_id} amount={Number(b.amount)} youAreOwed />
                  </View>
                ))
              )}
            </Card>

            <Card style={styles.overviewCard}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderLeft}>
                  <IconBadge tone="error" size={40}>
                    <Feather name="arrow-up-right" size={18} color={colors.error} />
                  </IconBadge>
                  <Text style={styles.cardTitle}>You owe</Text>
                </View>
                <BalancePill amount={formatNaira(iOweTotal)} direction="out" size="lg" />
              </View>
              {iOwe.length === 0 ? (
                <Text style={styles.emptyRowText}>You're all settled up.</Text>
              ) : (
                iOwe.map((b, index) => (
                  <View key={index} style={index > 0 && styles.rowDivider}>
                    <BalanceRow otherId={b.to_member_id} amount={Number(b.amount)} youAreOwed={false} />
                  </View>
                ))
              )}
            </Card>

            <View style={styles.quickRow}>
              {quickActions.map((action) => (
                <Pressable
                  key={action.label}
                  style={styles.quickItem}
                  onPress={() => navigation.navigate(action.screen as never)}
                >
                  <IconBadge tone={action.tone} size={48}>
                    <Feather name={action.icon} size={20} color={colors[action.tone]} />
                  </IconBadge>
                  <Text style={styles.quickLabel}>{action.label}</Text>
                </Pressable>
              ))}
            </View>

            {myBillBalances.length > 0 && (
              <Card style={styles.overviewCard}>
                <Text style={styles.cardTitle}>Bills</Text>
                {myBillBalances.map((b, index) => {
                  const youAreOwed = b.to_member_id === member?.id;
                  const otherId = youAreOwed ? b.from_member_id : b.to_member_id;
                  return (
                    <View key={index} style={styles.billBalanceRow}>
                      <View style={styles.balanceRow}>
                        <Text style={styles.balanceLine}>
                          {youAreOwed ? `${displayNameFor(otherId)} owes you` : `You owe ${displayNameFor(otherId)}`}
                        </Text>
                        <BalancePill
                          amount={formatNaira(Number(b.amount))}
                          direction={youAreOwed ? 'in' : 'out'}
                          size="sm"
                        />
                      </View>
                      <Text style={styles.billBalanceTag}>{b.bill_name}</Text>
                      {youAreOwed && (
                        <Pressable onPress={() => handleSettleBillSplit(b.bill_id, otherId)}>
                          <Text style={styles.settleLink}>Mark paid</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </Card>
            )}


            {upcomingRotation && (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>This week</Text>
                </View>
                <Card style={styles.listCard}>
                  <View style={styles.listCardTop}>
                    <IconBadge tone="secondary">
                      <Feather name="refresh-cw" size={18} color={colors.secondary} />
                    </IconBadge>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{upcomingRotation.name}</Text>
                      <Text style={styles.rowSubtitle}>
                        {dueLabel(upcomingRotation.is_due, daysUntil(upcomingRotation.next_due_date))}
                      </Text>
                    </View>
                    <Avatar
                      initial={displayNameFor(upcomingRotation.current_member_id).charAt(0).toUpperCase()}
                      variant="solid"
                      size={34}
                    />
                  </View>
                  <View style={styles.listCardBottom}>
                    <Text style={styles.sharingText}>
                      {displayNameFor(upcomingRotation.current_member_id)}'s turn
                    </Text>
                    <View style={styles.sharingRight}>
                      <Text style={styles.sharingCount}>
                        {upcomingRotation.participant_ids.length} people
                      </Text>
                      <AvatarStack
                        people={upcomingRotation.participant_ids.map((id) => ({
                          id,
                          initial: displayNameFor(id).charAt(0).toUpperCase(),
                        }))}
                        size={24}
                      />
                    </View>
                  </View>
                </Card>
              </>
            )}

            {upcomingBills.length > 0 && (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Coming up</Text>
                </View>
                {upcomingBills.map((bill, index) => (
                  <Card key={bill.id} style={styles.rowCard}>
                    <IconBadge tone={index % 2 === 0 ? 'primary' : 'secondary'}>
                      <Feather
                        name="credit-card"
                        size={18}
                        color={index % 2 === 0 ? colors.primary : colors.secondary}
                      />
                    </IconBadge>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{bill.name}</Text>
                      <Text style={styles.rowSubtitle}>{dueLabel(bill.is_due, daysUntil(bill.next_due_date))}</Text>
                    </View>
                    <MoneyText amount={formatNaira(bill.total_amount)} direction="neutral" size={14} />
                  </Card>
                ))}
              </>
            )}

            {!upcomingRotation && upcomingBills.length === 0 && (
              <Text style={styles.emptyText}>Nothing due right now.</Text>
            )}
          </>
        )}
      </ScrollView>

      <Pressable style={styles.fab} onPress={() => navigation.navigate('LogExpense' as never)}>
        <Feather name="plus" size={24} color={colors.surface} />
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  wordmark: {
    fontFamily: fontFamily.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  inviteIcon: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewCard: {
    gap: spacing.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  cardTitle: {
    fontFamily: fontFamily.extrabold,
    fontSize: 16,
    color: colors.textPrimary,
  },
  emptyRowText: {
    fontFamily: fontFamily.regular,
    fontSize: 13.5,
    color: colors.textSecondary,
  },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceLine: {
    fontFamily: fontFamily.regular,
    fontSize: 14,
    color: colors.textPrimary,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
  },
  balancePersonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  balancePersonLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  balanceName: {
    fontFamily: fontFamily.semibold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  balancePersonRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  settleLinkWrap: {
    marginTop: 2,
  },
  settleLink: {
    fontFamily: fontFamily.semibold,
    fontSize: 12,
    color: colors.primary,
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  quickItem: {
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  quickLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  billBalanceRow: {
    marginBottom: spacing.sm,
  },
  billBalanceTag: {
    fontFamily: fontFamily.regular,
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 4,
  },
  sectionHeader: {
    marginTop: spacing.sm,
  },
  sectionTitle: {
    fontFamily: fontFamily.bold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  listCard: {
    gap: spacing.sm,
  },
  listCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  listCardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  sharingText: {
    fontFamily: fontFamily.regular,
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  sharingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sharingCount: {
    fontFamily: fontFamily.semibold,
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  rowBody: {
    flex: 1,
  },
  rowTitle: {
    fontFamily: fontFamily.semibold,
    fontSize: 14.5,
    color: colors.textPrimary,
  },
  rowSubtitle: {
    fontFamily: fontFamily.regular,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginVertical: spacing.lg,
  },
  fab: {
    position: 'absolute',
    right: spacing.lg,
    bottom: spacing.xl,
    width: 56,
    height: 56,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#202521',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
});