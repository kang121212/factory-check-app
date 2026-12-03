import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import {
  getCurrentSession,
  getCurrentInspectionDate,
  getCompanyPlantsKey,
  getCompanyLayoutKey,
  getCompanyDailyInspectionKey,
  getCompanyWorkerIds,
  ensureCompanyPlants,
  getJsonStorage,
  setJsonStorage,
} from '../utils/tenantStorage';

export default function MainScreen({ navigation, route }) {
  const [companyCode, setCompanyCode] = useState('DEFAULT_CO');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('WORKER');
  const isAdmin = role === 'ADMIN';

  const [inspectionDate, setInspectionDate] = useState('');
  const [plants, setPlants] = useState([]);
  const [selectedPlantId, setSelectedPlantId] = useState('');
  const [companyWorkers, setCompanyWorkers] = useState([]);

  const [addModalVisible, setAddModalVisible] = useState(false);
  const [newPlantName, setNewPlantName] = useState('');
  const [newPlantWorkers, setNewPlantWorkers] = useState([]);

  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [assignTargetPlant, setAssignTargetPlant] = useState(null);
  const [assignWorkers, setAssignWorkers] = useState([]);

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const getVisiblePlants = (allPlants, activeRole, currentUserId) => {
    const list = Array.isArray(allPlants) ? allPlants : [];
    if (activeRole === 'ADMIN') return list;
    return list.filter(
      (p) => Array.isArray(p.assignedWorkers) && p.assignedWorkers.includes(currentUserId)
    );
  };

  const loadMainData = useCallback(
    async (preferredPlantId) => {
      try {
        const session = await getCurrentSession();
        const activeCode = route?.params?.companyCode || session.companyCode;
        const activeRole = route?.params?.role || session.role;
        const activeUserId = route?.params?.userId || session.userId || '';
        const activeDate = await getCurrentInspectionDate();

        setCompanyCode(activeCode);
        setRole(activeRole);
        setUserId(activeUserId);
        setInspectionDate(activeDate);

        const [allPlants, workers] = await Promise.all([
          ensureCompanyPlants(activeCode),
          getCompanyWorkerIds(activeCode),
        ]);

        setCompanyWorkers(workers);
        const visible = getVisiblePlants(allPlants, activeRole, activeUserId);
        setPlants(visible);

        if (visible.length === 0) {
          setSelectedPlantId('');
          return;
        }

        const candidate = preferredPlantId || selectedPlantId;
        const matched = visible.find((p) => p.id === candidate) || visible[0];
        setSelectedPlantId(matched.id);
      } catch (e) {
        console.error('메인 데이터 불러오기 실패:', e);
      }
    },
    [route?.params?.companyCode, route?.params?.role, route?.params?.userId, selectedPlantId]
  );

  useFocusEffect(
    useCallback(() => {
      loadMainData();
    }, [loadMainData])
  );

  const selectedPlant =
    plants.find((p) => p.id === selectedPlantId) || plants[0] || null;

  const toggleWorker = (list, workerId) => {
    if (list.includes(workerId)) {
      return list.filter((id) => id !== workerId);
    }
    return [...list, workerId];
  };

  const openAddPlantModal = async () => {
    if (!isAdmin) return;
    const workers = await getCompanyWorkerIds(companyCode);
    setCompanyWorkers(workers);
    setNewPlantName('');
    setNewPlantWorkers([]);
    setAddModalVisible(true);
  };

  const handleAddPlant = async () => {
    if (!isAdmin) return;
    const trimmed = newPlantName.trim();
    if (!trimmed) {
      showAlert('입력 확인', '공장 이름을 입력해주세요.');
      return;
    }

    const plantsKey = getCompanyPlantsKey(companyCode);
    const allPlants = await ensureCompanyPlants(companyCode);
    const created = {
      id: `plant_${Date.now()}`,
      name: trimmed,
      assignedWorkers: newPlantWorkers,
      createdAt: new Date().toISOString(),
    };

    await setJsonStorage(plantsKey, [...allPlants, created]);
    setAddModalVisible(false);
    await loadMainData(created.id);
    showAlert('등록 완료', `'${trimmed}' 공장이 추가되었습니다.`);
  };

  const executeDeletePlant = async (targetPlant) => {
    if (!isAdmin || !targetPlant) return;
    try {
      const plantsKey = getCompanyPlantsKey(companyCode);
      const allPlants = await ensureCompanyPlants(companyCode);

      if (allPlants.length <= 1) {
        showAlert('삭제 불가', '최소 1개 이상의 공장은 유지되어야 합니다.');
        return;
      }

      const remaining = allPlants.filter((p) => p.id !== targetPlant.id);
      await setJsonStorage(plantsKey, remaining);

      await AsyncStorage.removeItem(getCompanyLayoutKey(companyCode, targetPlant.id));
      if (inspectionDate) {
        await AsyncStorage.removeItem(
          getCompanyDailyInspectionKey(companyCode, inspectionDate, targetPlant.id)
        );
      }

      const nextId = remaining[0]?.id || '';
      await loadMainData(nextId);
      showAlert('삭제 완료', `'${targetPlant.name}' 공장이 삭제되었습니다.`);
    } catch (e) {
      console.error('공장 삭제 실패:', e);
      showAlert('오류', '공장 삭제 중 문제가 발생했습니다.');
    }
  };

  const handleDeletePlant = (targetPlant) => {
    if (!isAdmin || !targetPlant) return;
    if (plants.length <= 1) {
      showAlert('삭제 불가', '최소 1개 이상의 공장은 유지되어야 합니다.');
      return;
    }

    const msg = `'${targetPlant.name}' 공장을 삭제할까요?\n해당 공장의 도면과 핀 설정도 함께 삭제됩니다.`;
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        executeDeletePlant(targetPlant);
      }
    } else {
      Alert.alert('공장 삭제 확인', msg, [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: () => executeDeletePlant(targetPlant),
        },
      ]);
    }
  };

  const openAssignModal = async (plant) => {
    if (!isAdmin || !plant) return;
    const workers = await getCompanyWorkerIds(companyCode);
    setCompanyWorkers(workers);
    setAssignTargetPlant(plant);
    setAssignWorkers(Array.isArray(plant.assignedWorkers) ? plant.assignedWorkers : []);
    setAssignModalVisible(true);
  };

  const handleSaveWorkers = async () => {
    if (!isAdmin || !assignTargetPlant) return;
    const plantsKey = getCompanyPlantsKey(companyCode);
    const allPlants = await ensureCompanyPlants(companyCode);

    const updated = allPlants.map((p) =>
      p.id === assignTargetPlant.id ? { ...p, assignedWorkers: assignWorkers } : p
    );

    await setJsonStorage(plantsKey, updated);
    setAssignModalVisible(false);
    setAssignTargetPlant(null);
    await loadMainData(assignTargetPlant.id);
    showAlert('저장 완료', `'${assignTargetPlant.name}' 담당 작업자가 지정되었습니다.`);
  };

  const goLayoutScreen = () => {
    if (!selectedPlant) {
      showAlert('공장 선택 필요', '진행할 공장을 먼저 선택하거나 추가해주세요.');
      return;
    }
    navigation.navigate('Layout', {
      companyCode,
      role,
      userId,
      plantId: selectedPlant.id,
      plantName: selectedPlant.name,
      inspectionDate,
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.heroCard}>
        <Text style={styles.heroSub}>접속 회사 · {companyCode}</Text>
        <Text style={styles.heroTitle}>
          {userId || '사용자'} ({isAdmin ? '관리자' : '현장 작업자'})
        </Text>
        <Text style={styles.heroDate}>기준 점검일: {inspectionDate || '-'}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardTitle}>
            {isAdmin ? '공장 목록 및 담당 작업자 관리' : '배정된 담당 공장'}
          </Text>
          {isAdmin && (
            <TouchableOpacity style={styles.addBtn} onPress={openAddPlantModal}>
              <Text style={styles.addBtnText}>+ 공장 추가</Text>
            </TouchableOpacity>
          )}
        </View>

        {plants.length === 0 ? (
          <Text style={styles.emptyText}>
            {isAdmin
              ? '등록된 공장이 없습니다. [+ 공장 추가] 버튼을 눌러 공장을 생성하세요.'
              : '현재 계정에 배정된 공장이 없습니다. 관리자에게 담당 공장 지정을 요청하세요.'}
          </Text>
        ) : (
          plants.map((plant) => {
            const active = plant.id === selectedPlant?.id;
            const assignedList = Array.isArray(plant.assignedWorkers)
              ? plant.assignedWorkers
              : [];

            return (
              <View
                key={plant.id}
                style={[styles.plantItem, active && styles.plantItemActive]}
              >
                <TouchableOpacity
                  style={styles.plantSelectArea}
                  onPress={() => setSelectedPlantId(plant.id)}
                >
                  <Text style={styles.plantName}>
                    {active ? '● ' : '○ '}
                    {plant.name}
                  </Text>
                  <Text style={styles.plantWorkersText}>
                    담당 작업자: {assignedList.length > 0 ? assignedList.join(', ') : '미지정'}
                  </Text>
                </TouchableOpacity>

                {isAdmin && (
                  <View style={styles.plantBtnRow}>
                    <TouchableOpacity
                      style={styles.assignBtn}
                      onPress={() => openAssignModal(plant)}
                    >
                      <Text style={styles.assignBtnText}>담당 작업자 지정</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={() => handleDeletePlant(plant)}
                    >
                      <Text style={styles.deleteBtnText}>삭제</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      <TouchableOpacity style={styles.primaryActionBtn} onPress={goLayoutScreen}>
        <Text style={styles.primaryActionText}>
          {selectedPlant
            ? `${selectedPlant.name} 도면 및 점검 순서 열기`
            : '도면 및 점검 순서 열기'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryActionBtn}
        onPress={() =>
          navigation.navigate('History', {
            companyCode,
            plantId: selectedPlant?.id,
            plantName: selectedPlant?.name,
            inspectionDate,
          })
        }
      >
        <Text style={styles.secondaryActionText}>점검 이력 로그 보기</Text>
      </TouchableOpacity>

      <Modal
        visible={addModalVisible && isAdmin}
        transparent
        animationType="fade"
        onRequestClose={() => setAddModalVisible(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>새 공장 추가</Text>
            <TextInput
              style={styles.input}
              placeholder="공장 이름 (예: 제2공장)"
              placeholderTextColor="#a4b0be"
              value={newPlantName}
              onChangeText={setNewPlantName}
              autoFocus
            />

            <Text style={styles.label}>담당 작업자 선택</Text>
            <View style={styles.chipWrap}>
              {companyWorkers.length === 0 ? (
                <Text style={styles.emptyText}>등록된 작업자 계정이 없습니다.</Text>
              ) : (
                companyWorkers.map((wId) => {
                  const checked = newPlantWorkers.includes(wId);
                  return (
                    <TouchableOpacity
                      key={`add_${wId}`}
                      style={[styles.chip, checked && styles.chipActive]}
                      onPress={() => setNewPlantWorkers((prev) => toggleWorker(prev, wId))}
                    >
                      <Text style={[styles.chipText, checked && styles.chipTextActive]}>
                        {checked ? '✓ ' : ''}
                        {wId}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setAddModalVisible(false)}
              >
                <Text style={styles.cancelText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmBtn} onPress={handleAddPlant}>
                <Text style={styles.confirmText}>추가</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={assignModalVisible && isAdmin}
        transparent
        animationType="fade"
        onRequestClose={() => setAssignModalVisible(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {assignTargetPlant ? `${assignTargetPlant.name} 담당 작업자 지정` : '담당 작업자 지정'}
            </Text>

            <View style={styles.chipWrap}>
              {companyWorkers.length === 0 ? (
                <Text style={styles.emptyText}>
                  [{companyCode}] 회사에 등록된 작업자 계정이 없습니다.
                </Text>
              ) : (
                companyWorkers.map((wId) => {
                  const checked = assignWorkers.includes(wId);
                  return (
                    <TouchableOpacity
                      key={`assign_${wId}`}
                      style={[styles.chip, checked && styles.chipActive]}
                      onPress={() => setAssignWorkers((prev) => toggleWorker(prev, wId))}
                    >
                      <Text style={[styles.chipText, checked && styles.chipTextActive]}>
                        {checked ? '✓ ' : ''}
                        {wId}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setAssignModalVisible(false)}
              >
                <Text style={styles.cancelText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmBtn} onPress={handleSaveWorkers}>
                <Text style={styles.confirmText}>저장</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#f5f6fa', flexGrow: 1 },
  heroCard: {
    backgroundColor: '#1e272e',
    borderRadius: 14,
    padding: 18,
    marginBottom: 14,
    borderLeftWidth: 6,
    borderLeftColor: '#00d2d3',
  },
  heroSub: { color: '#00d2d3', fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
  heroTitle: { color: '#ffffff', fontSize: 22, fontWeight: 'bold', marginBottom: 4 },
  heroDate: { color: '#dcdde1', fontSize: 12 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#dcdde1',
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardTitle: { fontSize: 15, fontWeight: 'bold', color: '#2f3640' },
  addBtn: {
    backgroundColor: '#3742fa',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  addBtnText: { color: '#ffffff', fontSize: 12, fontWeight: 'bold' },
  emptyText: { fontSize: 13, color: '#718093', lineHeight: 19 },
  plantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dcdde1',
    backgroundColor: '#f8f9fa',
    marginBottom: 8,
    gap: 8,
    flexWrap: 'wrap',
  },
  plantItemActive: { borderColor: '#2f3640', backgroundColor: '#eef2ff' },
  plantSelectArea: { flex: 1 },
  plantName: { fontSize: 15, fontWeight: 'bold', color: '#2f3640', marginBottom: 2 },
  plantWorkersText: { fontSize: 12, color: '#57606f' },
  plantBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  assignBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#3742fa',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 7,
  },
  assignBtnText: { fontSize: 12, fontWeight: 'bold', color: '#3742fa' },
  deleteBtn: {
    backgroundColor: '#fff5f5',
    borderWidth: 1,
    borderColor: '#ff4757',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 7,
  },
  deleteBtnText: { fontSize: 12, fontWeight: 'bold', color: '#e84118' },
  primaryActionBtn: {
    backgroundColor: '#3742fa',
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 10,
  },
  primaryActionText: { color: '#ffffff', fontSize: 15, fontWeight: 'bold' },
  secondaryActionBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dcdde1',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryActionText: { color: '#2f3640', fontSize: 14, fontWeight: 'bold' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: '#ffffff', borderRadius: 12, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2f3640', marginBottom: 12 },
  label: { fontSize: 13, fontWeight: 'bold', color: '#2f3640', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    color: '#2f3640',
    marginBottom: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dcdde1',
    backgroundColor: '#f8f9fa',
  },
  chipActive: { backgroundColor: '#27ae60', borderColor: '#27ae60' },
  chipText: { fontSize: 13, fontWeight: 'bold', color: '#2f3640' },
  chipTextActive: { color: '#ffffff' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f1f2f6',
  },
  cancelText: { color: '#2f3640', fontWeight: '600' },
  confirmBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#3742fa',
  },
  confirmText: { color: '#ffffff', fontWeight: 'bold' },
});