import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Alert,
  Platform,
  KeyboardAvoidingView,
  ScrollView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  getCurrentSession,
  setCurrentSession,
  normalizeCompanyCode,
  normalizeRole,
  getJsonStorage,
  setJsonStorage,
} from '../utils/tenantStorage';

const USERS_STORAGE_KEY = '@factory_platform_users_v1';
const COMPANIES_STORAGE_KEY = '@factory_platform_companies_v1';

const collectRegisteredCompanyCodes = (users, explicitCompanies) => {
  const codeSet = new Set();

  (Array.isArray(explicitCompanies) ? explicitCompanies : []).forEach((c) => {
    const normalized = normalizeCompanyCode(
      typeof c === 'string' ? c : c?.companyCode
    );
    if (normalized && normalized !== 'DEFAULT_CO') {
      codeSet.add(normalized);
    }
  });

  (Array.isArray(users) ? users : []).forEach((u) => {
    const normalized = normalizeCompanyCode(u?.companyCode);
    if (normalized && normalized !== 'DEFAULT_CO') {
      codeSet.add(normalized);
    }
  });

  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) || '';
        const layoutMatch = key.match(/^@factory_platform_(.+)_layout_v1$/);
        const logsMatch = key.match(/^@factory_platform_(.+)_logs_v1$/);
        const dailyMatch = key.match(/^@factory_platform_(.+)_\d{4}-\d{2}-\d{2}_v1$/);
        const rawCode = layoutMatch?.[1] || logsMatch?.[1] || dailyMatch?.[1];
        const normalized = normalizeCompanyCode(rawCode);
        if (normalized && normalized !== 'DEFAULT_CO') {
          codeSet.add(normalized);
        }
      }
    } catch (e) {
      console.error('로컬 회사 코드 스캔 실패:', e);
    }
  }

  return Array.from(codeSet);
};

export default function LoginScreen({ navigation }) {
  const [isRegisterMode, setIsRegisterMode] = useState(false); // false: 로그인, true: 회원가입
  const [registeredCompanies, setRegisteredCompanies] = useState([]);
  const [selectedLoginCompany, setSelectedLoginCompany] = useState('');

  // 회원가입 전용 상태
  const [registerCompanyCode, setRegisterCompanyCode] = useState('');
  const [role, setRole] = useState('WORKER'); // 회원가입 시에만 지정 ('WORKER' | 'ADMIN')

  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const showAlert = (title, message, onOk) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
      if (onOk) onOk();
    } else {
      Alert.alert(title, message, [{ text: '확인', onPress: onOk }]);
    }
  };

  const refreshCompanyList = useCallback(async () => {
    try {
      const [users, savedCompanies, savedSession] = await Promise.all([
        getJsonStorage(USERS_STORAGE_KEY, []),
        getJsonStorage(COMPANIES_STORAGE_KEY, []),
        getCurrentSession(),
      ]);

      const codes = collectRegisteredCompanyCodes(users, savedCompanies);
      setRegisteredCompanies(codes);

      const savedCode = normalizeCompanyCode(savedSession?.companyCode);
      if (savedCode && codes.includes(savedCode)) {
        setSelectedLoginCompany(savedCode);
      } else if (codes.length > 0) {
        setSelectedLoginCompany((prev) => (prev && codes.includes(prev) ? prev : codes[0]));
      } else {
        setSelectedLoginCompany('');
      }
    } catch (e) {
      console.error('회사 코드 목록 불러오기 실패:', e);
    }
  }, []);

  useEffect(() => {
    refreshCompanyList();
  }, [refreshCompanyList]);

  useFocusEffect(
    useCallback(() => {
      refreshCompanyList();
    }, [refreshCompanyList])
  );

  const moveToLayout = async (rawCompanyCode, accountRole, currentUserId = '') => {
    const normalizedCode = normalizeCompanyCode(rawCompanyCode);
    const fixedRole = normalizeRole(accountRole);

    const session = await setCurrentSession({
      companyCode: normalizedCode,
      userId: currentUserId,
      role: fixedRole,
    });

    navigation.replace('Layout', {
      companyCode: session.companyCode,
      role: session.role,
      userId: session.userId,
    });
  };

  const handleLogin = async () => {
    const trimmedId = userId.trim();

    if (registeredCompanies.length === 0) {
      showAlert(
        '등록된 회사 없음',
        '로그인할 수 있는 등록된 회사가 없습니다. 회원가입 탭에서 관리자 권한으로 회사를 먼저 등록해주세요.'
      );
      return;
    }

    if (!selectedLoginCompany) {
      showAlert('회사 선택 필요', '등록된 회사 코드 중 하나를 선택해주세요.');
      return;
    }

    if (!trimmedId || !password) {
      showAlert('입력 확인', '아이디와 비밀번호를 모두 입력해주세요.');
      return;
    }

    const users = (await getJsonStorage(USERS_STORAGE_KEY, [])) || [];
    const matchedUser = users.find(
      (u) =>
        u.userId === trimmedId &&
        u.password === password &&
        normalizeCompanyCode(u.companyCode) === normalizeCompanyCode(selectedLoginCompany)
    );

    if (!matchedUser) {
      showAlert(
        '로그인 실패',
        `[${selectedLoginCompany}] 회사에 등록된 아이디/비밀번호가 일치하지 않습니다.`
      );
      return;
    }

    const accountRole = normalizeRole(matchedUser.role);
    await moveToLayout(matchedUser.companyCode, accountRole, matchedUser.userId);
  };

  const handleRegister = async () => {
    const normalizedCode = normalizeCompanyCode(registerCompanyCode);
    const trimmedId = userId.trim();
    const assignedRole = normalizeRole(role);

    if (!normalizedCode || normalizedCode === 'DEFAULT_CO') {
      showAlert('입력 확인', '소속 회사 코드(예: COMP_A, POSCO_01)를 입력해주세요.');
      return;
    }

    const [users, savedCompanies] = await Promise.all([
      getJsonStorage(USERS_STORAGE_KEY, []),
      getJsonStorage(COMPANIES_STORAGE_KEY, []),
    ]);

    const currentUsers = Array.isArray(users) ? users : [];
    const currentCodes = collectRegisteredCompanyCodes(currentUsers, savedCompanies);
    const isExistingCompany = currentCodes.includes(normalizedCode);

    // 미등록 회사 코드는 관리자(ADMIN) 회원가입일 때만 신규 회사로 등록 허용
    if (!isExistingCompany && assignedRole !== 'ADMIN') {
      showAlert(
        '미등록 회사',
        `'${normalizedCode}' 회사는 아직 등록되지 않았습니다. 관리자 권한으로 회원가입할 때만 새 회사를 등록할 수 있습니다.`
      );
      return;
    }

    if (!trimmedId) {
      showAlert('입력 확인', '사용할 아이디를 입력해주세요.');
      return;
    }
    if (password.length < 4) {
      showAlert('입력 확인', '비밀번호는 4자 이상 입력해주세요.');
      return;
    }
    if (password !== confirmPassword) {
      showAlert('입력 확인', '비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    const duplicated = currentUsers.some(
      (u) =>
        u.userId === trimmedId &&
        normalizeCompanyCode(u.companyCode) === normalizedCode
    );

    if (duplicated) {
      showAlert(
        '중복 계정',
        `[${normalizedCode}] 회사에 이미 '${trimmedId}' 아이디가 등록되어 있습니다.`
      );
      return;
    }

    let updatedCodes = currentCodes;
    if (!isExistingCompany && assignedRole === 'ADMIN') {
      updatedCodes = [...currentCodes, normalizedCode];
      await setJsonStorage(COMPANIES_STORAGE_KEY, updatedCodes);
      setRegisteredCompanies(updatedCodes);
      setSelectedLoginCompany(normalizedCode);
    }

    const nextUsers = [
      ...currentUsers,
      {
        id: `user_${Date.now()}`,
        userId: trimmedId,
        password,
        companyCode: normalizedCode,
        role: assignedRole,
        isNewCompanyCreator: !isExistingCompany && assignedRole === 'ADMIN',
        createdAt: new Date().toISOString(),
      },
    ];

    await setJsonStorage(USERS_STORAGE_KEY, nextUsers);

    const roleText = assignedRole === 'ADMIN' ? '관리자' : '현장 작업자';
    const companyNotice = !isExistingCompany
      ? `신규 회사 [${normalizedCode}]가 등록되었으며, `
      : `[${normalizedCode}] 회사의 `;

    showAlert(
      '회원가입 완료',
      `${companyNotice}${roleText} '${trimmedId}' 계정으로 자동 로그인합니다.`,
      () => moveToLayout(normalizedCode, assignedRole, trimmedId)
    );
  };

  const normalizedRegCode = normalizeCompanyCode(registerCompanyCode);
  const isRegCodeNewCompany =
    Boolean(normalizedRegCode) &&
    normalizedRegCode !== 'DEFAULT_CO' &&
    !registeredCompanies.includes(normalizedRegCode);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <Text style={styles.badge}>MULTI-TENANT SMART INSPECTION</Text>
          <Text style={styles.title}>스마트 현장 점검 플랫폼</Text>
          <Text style={styles.subtitle}>
            {isRegisterMode
              ? '관리자 가입 시 미등록 회사 코드 입력으로 새 회사를 등록할 수 있습니다.'
              : '등록된 회사 코드를 선택하고 계정으로 로그인하세요.'}
          </Text>

          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, !isRegisterMode && styles.tabBtnActive]}
              onPress={() => setIsRegisterMode(false)}
            >
              <Text style={[styles.tabText, !isRegisterMode && styles.tabTextActive]}>
                로그인
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, isRegisterMode && styles.tabBtnActive]}
              onPress={() => setIsRegisterMode(true)}
            >
              <Text style={[styles.tabText, isRegisterMode && styles.tabTextActive]}>
                회원가입
              </Text>
            </TouchableOpacity>
          </View>

          {!isRegisterMode ? (
            <>
              <Text style={styles.label}>등록된 회사 코드 선택 *</Text>
              {registeredCompanies.length === 0 ? (
                <View style={styles.emptyCompanyBox}>
                  <Text style={styles.emptyCompanyText}>
                    아직 등록된 회사가 없습니다. 회원가입 탭에서 관리자 권한으로 회사 코드와 계정을 먼저 등록해주세요.
                  </Text>
                </View>
              ) : (
                <View style={styles.companyChipWrap}>
                  {registeredCompanies.map((code) => {
                    const isSelected = selectedLoginCompany === code;
                    return (
                      <TouchableOpacity
                        key={code}
                        style={[
                          styles.companyChip,
                          isSelected && styles.companyChipActive,
                        ]}
                        onPress={() => setSelectedLoginCompany(code)}
                      >
                        <Text
                          style={[
                            styles.companyChipText,
                            isSelected && styles.companyChipTextActive,
                          ]}
                        >
                          {code}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          ) : (
            <>
              <Text style={styles.label}>계정 권한 선택 (가입 후 자동 적용) *</Text>
              <View style={styles.roleRow}>
                <TouchableOpacity
                  style={[styles.roleCard, role === 'WORKER' && styles.roleCardActive]}
                  onPress={() => setRole('WORKER')}
                >
                  <Text
                    style={[
                      styles.roleTitle,
                      role === 'WORKER' && styles.roleTitleActive,
                    ]}
                  >
                    현장 작업자
                  </Text>
                  <Text
                    style={[
                      styles.roleDesc,
                      role === 'WORKER' && styles.roleDescActive,
                    ]}
                  >
                    등록된 회사 소속 가입
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.roleCard,
                    role === 'ADMIN' && styles.roleCardAdminActive,
                  ]}
                  onPress={() => setRole('ADMIN')}
                >
                  <Text
                    style={[
                      styles.roleTitle,
                      role === 'ADMIN' && styles.roleTitleActive,
                    ]}
                  >
                    관리자
                  </Text>
                  <Text
                    style={[
                      styles.roleDesc,
                      role === 'ADMIN' && styles.roleDescActive,
                    ]}
                  >
                    신규 회사 등록 가능
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>
                회사 코드 {role === 'ADMIN' ? '(기존 코드 선택 또는 새 코드 입력)' : '(등록된 회사 선택/입력)'} *
              </Text>
              <TextInput
                style={styles.input}
                placeholder={
                  role === 'ADMIN'
                    ? '예: NEW_FACTORY_01 (새 회사 등록 가능)'
                    : '등록된 회사 코드 입력 또는 아래 선택'
                }
                placeholderTextColor="#a4b0be"
                value={registerCompanyCode}
                onChangeText={(text) => setRegisterCompanyCode(text.toUpperCase())}
                autoCapitalize="characters"
              />

              {role === 'ADMIN' && isRegCodeNewCompany && (
                <View style={styles.newCompanyBadgeBox}>
                  <Text style={styles.newCompanyBadgeText}>
                    신규 회사 등록 예정: [{normalizedRegCode}] 코드가 새로 등록됩니다.
                  </Text>
                </View>
              )}

              {registeredCompanies.length > 0 && (
                <View style={styles.companyChipWrap}>
                  {registeredCompanies.map((code) => {
                    const isSelected = normalizedRegCode === code;
                    return (
                      <TouchableOpacity
                        key={`reg_${code}`}
                        style={[
                          styles.companyChip,
                          isSelected && styles.companyChipActive,
                        ]}
                        onPress={() => setRegisterCompanyCode(code)}
                      >
                        <Text
                          style={[
                            styles.companyChipText,
                            isSelected && styles.companyChipTextActive,
                          ]}
                        >
                          {code}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          )}

          <Text style={styles.label}>아이디 *</Text>
          <TextInput
            style={styles.input}
            placeholder="아이디 입력"
            placeholderTextColor="#a4b0be"
            value={userId}
            onChangeText={setUserId}
            autoCapitalize="none"
          />

          <Text style={styles.label}>비밀번호 *</Text>
          <TextInput
            style={styles.input}
            placeholder="비밀번호 입력 (4자 이상)"
            placeholderTextColor="#a4b0be"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          {isRegisterMode && (
            <>
              <Text style={styles.label}>비밀번호 확인 *</Text>
              <TextInput
                style={styles.input}
                placeholder="비밀번호를 다시 입력하세요"
                placeholderTextColor="#a4b0be"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
              />
            </>
          )}

          <TouchableOpacity
            style={styles.submitBtn}
            onPress={isRegisterMode ? handleRegister : handleLogin}
          >
            <Text style={styles.submitBtnText}>
              {isRegisterMode ? '회원가입 및 자동 로그인' : '로그인'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#f5f6fa' },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 22,
    borderWidth: 1,
    borderColor: '#dcdde1',
    elevation: 2,
  },
  badge: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#3742fa',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  title: { fontSize: 22, fontWeight: 'bold', color: '#2f3640', marginBottom: 6 },
  subtitle: { fontSize: 13, color: '#718093', lineHeight: 19, marginBottom: 18 },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f2f6',
    borderRadius: 10,
    padding: 4,
    marginBottom: 18,
  },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#2f3640' },
  tabText: { fontSize: 14, fontWeight: 'bold', color: '#57606f' },
  tabTextActive: { color: '#ffffff' },
  label: { fontSize: 13, fontWeight: 'bold', color: '#2f3640', marginBottom: 8 },
  companyChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  companyChip: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dcdde1',
    backgroundColor: '#f8f9fa',
  },
  companyChipActive: {
    backgroundColor: '#3742fa',
    borderColor: '#3742fa',
  },
  companyChipText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2f3640',
  },
  companyChipTextActive: {
    color: '#ffffff',
  },
  emptyCompanyBox: {
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#a4b0be',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  emptyCompanyText: {
    fontSize: 12,
    color: '#57606f',
    lineHeight: 18,
  },
  newCompanyBadgeBox: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#3742fa',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: -6,
    marginBottom: 12,
  },
  newCompanyBadgeText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#3742fa',
  },
  input: {
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#2f3640',
    marginBottom: 14,
  },
  roleRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  roleCard: {
    flex: 1,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dcdde1',
    backgroundColor: '#f8f9fa',
  },
  roleCardActive: {
    backgroundColor: '#2f3640',
    borderColor: '#2f3640',
  },
  roleCardAdminActive: {
    backgroundColor: '#3742fa',
    borderColor: '#3742fa',
  },
  roleTitle: { fontSize: 14, fontWeight: 'bold', color: '#2f3640', marginBottom: 3 },
  roleTitleActive: { color: '#ffffff' },
  roleDesc: { fontSize: 11, color: '#718093' },
  roleDescActive: { color: '#f1f2f6' },
  submitBtn: {
    backgroundColor: '#3742fa',
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  submitBtnText: { color: '#ffffff', fontSize: 16, fontWeight: 'bold' },
});