/*
npx expo start
*/


import React from 'react';
import { TouchableOpacity, Text, Alert, Platform } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import HistoryScreen from './src/screens/HistoryScreen';
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';
import LayoutScreen from './src/screens/LayoutScreen';
import ChecklistScreen from './src/screens/ChecklistScreen';
import { clearCurrentSession } from './src/utils/tenantStorage';

const Stack = createNativeStackNavigator();

const handleHeaderLogout = (navigation) => {
  const executeLogout = async () => {
    await clearCurrentSession();
    navigation.replace('Login');
  };

  if (Platform.OS === 'web') {
    if (window.confirm('정말 로그아웃 하시겠습니까?')) {
      executeLogout();
    }
  } else {
    Alert.alert(
      '로그아웃',
      '정말 로그아웃 하시겠습니까?',
      [
        { text: '취소', style: 'cancel' },
        { text: '확인', onPress: executeLogout },
      ],
      { cancelable: true }
    );
  }
};

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Login">
        <Stack.Screen
          name="Login"
          component={LoginScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Register"
          component={RegisterScreen}
          options={{ title: '신규 사원 등록' }}
        />
        <Stack.Screen
          name="Layout"
          component={LayoutScreen}
          options={({ navigation }) => ({
            title: '공장 레이아웃 및 점검 순서',
            headerBackVisible: false,
            headerRight: () => (
              <TouchableOpacity
                onPress={() => handleHeaderLogout(navigation)}
                style={{ marginRight: 8, paddingHorizontal: 10, paddingVertical: 5 }}
              >
                <Text style={{ color: '#e84118', fontWeight: 'bold', fontSize: 15 }}>
                  로그아웃
                </Text>
              </TouchableOpacity>
            ),
          })}
        />
        <Stack.Screen
          name="Checklist"
          component={ChecklistScreen}
          options={{ title: '설비 점검 체크리스트' }}
        />
        <Stack.Screen
          name="History"
          component={HistoryScreen}
          options={{ title: '점검 이력 로그' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}