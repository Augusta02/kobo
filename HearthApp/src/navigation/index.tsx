import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Feather } from '@expo/vector-icons';
import HomeScreen from '../screens/HomeScreen';
import BillsScreen from '../screens/BillsScreen';
import RotationsScreen from '../screens/RotationsScreen';
import GoalsScreen from '../screens/GoalsScreen';
import LogExpenseScreen from '../screens/LogExpenseScreen';
import CreateRotationScreen from '../screens/CreateRotationScreen';
import InviteScreen from '../screens/InviteScreen';
import CreateBillScreen from '../screens/CreateBillScreen';
import CreateGoalScreen from '../screens/CreateGoalScreen';
import AddContributionScreen from '../screens/AddContributionScreen';
import { colors, fontFamily } from '../theme';
import { useAuth } from '../lib/AuthContext';
import LoginScreen from '../screens/LoginScreen';
import EditBillScreen from '../screens/EditBillScreen';
import EditRotationScreen from '../screens/EditRotationScreen';
import EditGoalScreen from '../screens/EditGoalScreen';
import JoinHouseholdScreen from '../screens/JoinHouseholdScreen';
import SignUpScreen from '../screens/SignUpScreen';
import ExpenseHistoryScreen from '../screens/ExpenseHistoryScreen';
import GoalContributionsScreen from '../screens/GoalContributionsScreen';
import EditContributionScreen from '../screens/EditContributionScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const tabIcons: Record<string, keyof typeof Feather.glyphMap> = {
  Home: 'home',
  Bills: 'credit-card',
  Rotations: 'refresh-cw',
  Goals: 'target',
};

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64,
          paddingTop: 8,
          paddingBottom: 10,
        },
        tabBarLabelStyle: {
          fontFamily: fontFamily.semibold,
          fontSize: 11,
        },
        tabBarIcon: ({ color, size }) => (
          <Feather name={tabIcons[route.name]} size={size ? size - 2 : 20} color={color} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Bills" component={BillsScreen} />
      <Tab.Screen name="Rotations" component={RotationsScreen} />
      <Tab.Screen name="Goals" component={GoalsScreen} />
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  const { user, household, loading } = useAuth();

  if (loading) {
    return null;
  }
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {user && household ? (
          <>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="LogExpense" component={LogExpenseScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="CreateRotation" component={CreateRotationScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="Invite" component={InviteScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="AddContribution" component={AddContributionScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="CreateBill" component={CreateBillScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="EditBill" component={EditBillScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="EditRotation" component={EditRotationScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="CreateGoal" component={CreateGoalScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="EditGoal" component={EditGoalScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="ExpenseHistory" component={ExpenseHistoryScreen} />
            <Stack.Screen name="GoalContributions" component={GoalContributionsScreen} options={{ presentation: 'modal' }} />
            <Stack.Screen name="EditContribution" component={EditContributionScreen} />
          </>
        ) : user ? (
          <Stack.Screen name="JoinHousehold" component={JoinHouseholdScreen} />
        ) : (
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="SignUp" component={SignUpScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}