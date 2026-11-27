import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Platform,
} from 'react-native';
import {
  getCurrentSession,
  getCurrentInspectionDate,
  normalizeDateKey,
  getCompanyDailyInspectionKey,
  getCompanyLogsKey,
  getJsonStorage,
  setJsonStorage,
} from '../utils/tenantStorage';

export default function ChecklistScreen({ navigation, route }) {
  const params = route?.params || {};
  const zoneId = params.zoneId;
  const zoneName = params.zoneName || '점검 구간';
  const plantId = params.plantId || 'plant_main';
  const plantName = params.plantName || '제1공장';

  const initialItems = Array.isArray(params.checklist) ? params.checklist : [];
  const [items, setItems] = useState(
    initialItems.map((it) => ({
      ...it,
      status:
        it?.status === 'NORMAL' || it?.status === 'ABNORMAL'
          ? it.status
          : it?.abnormal
          ? 'ABNORMAL'
          : it?.checked
          ? 'NORMAL'
          : null,
    }))
  );
  const [memo, setMemo] = useState(params.memo || '');

  const showAlert = (title, message, onOk) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
      if (onOk) onOk();
    } else {
      Alert.alert(title, message, [{ text: '확인', onPress: onOk }]);
    }
  };

  const handleSelectItemStatus = (itemId, nextStatus) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? {
              ...item,
              status: nextStatus,
              checked: nextStatus !== null,
              abnormal: nextStatus === 'ABNORMAL',
            }
          : item
      )
    );
  };

  const handleSave = async () => {
    const uncheckedItems = items.filter(
      (it) => it.status !== 'NORMAL' && it.status !== 'ABNORMAL'
    );
    if (uncheckedItems.length > 0) {
      showAlert(
        '미완료 항목',
        `아직 선택되지 않은 점검 항목이 ${uncheckedItems.length}개 있습니다. 각 항목의 정상/이상을 선택해주세요.`
      );
      return;
    }

    try {
      const session = await getCurrentSession();
      const activeCompany = params.companyCode || session.companyCode;
      const activeRole = params.role || session.role;
      const activeUserId =
        params.userId ||
        session.userId ||
        (activeRole === 'ADMIN' ? '관리자' : '현장작업자');
      const activeDate = normalizeDateKey(
        params.inspectionDate || (await getCurrentInspectionDate())
      );
      const nowIso = new Date().toISOString();

      const abnormalItems = items.filter((it) => it.status === 'ABNORMAL');
      const normalItems = items.filter((it) => it.status === 'NORMAL');
      const hasAbnormal = abnormalItems.length > 0;
      const overallStatus = hasAbnormal ? 'ABNORMAL' : 'NORMAL';

      const dailyKey = getCompanyDailyInspectionKey(
        activeCompany,
        activeDate,
        plantId
      );
      const dailyMap = (await getJsonStorage(dailyKey, {})) || {};

      dailyMap[zoneId] = {
        ...(dailyMap[zoneId] || {}),
        zoneId,
        zoneName,
        plantId,
        plantName,
        inspectionDate: activeDate,
        checklist: items,
        memo: memo.trim(),
        status: overallStatus,
        abnormalCount: abnormalItems.length,
        normalCount: normalItems.length,
        lastCheckedAt: nowIso,
      };

      await setJsonStorage(dailyKey, dailyMap);

      const logsKey = getCompanyLogsKey(activeCompany);
      const currentLogs = (await getJsonStorage(logsKey, [])) || [];

      const newLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        companyCode: activeCompany,
        plantId,
        plantName,
        zoneId,
        zoneName,
        inspectionDate: activeDate,
        checkedAt: nowIso,
        inspectorId: activeUserId,
        inspectorRole: activeRole,
        status: overallStatus,
        hasAbnormal,
        abnormalCount: abnormalItems.length,
        normalCount: normalItems.length,
        memo: memo.trim(),
        resolvedAt: null,
        resolvedBy: null,
        items,
      };

      const nextLogs = [newLogEntry, ...(Array.isArray(currentLogs) ? currentLogs : [])];
      await setJsonStorage(logsKey, nextLogs);

      if (typeof params.onSaved === 'function') {
        params.onSaved();
      }

      showAlert(
        '저장 완료',
        `[${plantName}] '${zoneName}' 점검 결과가 저장되었습니다.`,
        () => navigation.goBack()
      );
    } catch (e) {
      console.error('체크리스트 저장 실패:', e);
      showAlert('오류', '점검 결과 저장 중 문제가 발생했습니다.');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerCard}>
        <Text style={styles.plantBadge}>{plantName}</Text>
        <Text style={styles.zoneTitle}>{zoneName}</Text>
        <Text style={styles.zoneSub}>
          점검일: {params.inspectionDate || '-'} · 항목 {items.length}개
        </Text>
      </View>

      {items.map((item, idx) => {
        const isNormal = item.status === 'NORMAL';
        const isAbnormal = item.status === 'ABNORMAL';

        return (
          <View
            key={item.id || `item_${idx}`}
            style={[
              styles.itemCard,
              isAbnormal && styles.itemCardAbnormal,
              isNormal && styles.itemCardNormal,
            ]}
          >
            <Text style={styles.itemTitle}>
              {idx + 1}. {item.title}
            </Text>

            <View style={styles.choiceRow}>
              <TouchableOpacity
                style={[styles.choiceBtn, isNormal && styles.choiceNormalActive]}
                onPress={() => handleSelectItemStatus(item.id, 'NORMAL')}
              >
                <Text
                  style={[
                    styles.choiceText,
                    isNormal && styles.choiceTextActive,
                  ]}
                >
                  정상
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.choiceBtn,
                  isAbnormal && styles.choiceAbnormalActive,
                ]}
                onPress={() => handleSelectItemStatus(item.id, 'ABNORMAL')}
              >
                <Text
                  style={[
                    styles.choiceText,
                    isAbnormal && styles.choiceTextActive,
                  ]}
                >
                  이상있음
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}

      <View style={styles.memoCard}>
        <Text style={styles.memoLabel}>특이사항 및 조치 메모</Text>
        <TextInput
          style={styles.memoInput}
          placeholder="이상 징후나 현장 특이사항을 입력하세요."
          placeholderTextColor="#a4b0be"
          value={memo}
          onChangeText={setMemo}
          multiline
          numberOfLines={3}
        />
      </View>

      <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
        <Text style={styles.saveBtnText}>점검 결과 저장</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#f5f6fa', flexGrow: 1 },
  headerCard: {
    backgroundColor: '#2f3640',
    padding: 16,
    borderRadius: 12,
    marginBottom: 14,
  },
  plantBadge: {
    color: '#00d2d3',
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  zoneTitle: { color: '#ffffff', fontSize: 20, fontWeight: 'bold', marginBottom: 4 },
  zoneSub: { color: '#dcdde1', fontSize: 12 },
  itemCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#dcdde1',
  },
  itemCardNormal: {
    borderColor: '#2ed573',
    backgroundColor: '#f4fbf7',
  },
  itemCardAbnormal: {
    borderColor: '#f59f00',
    backgroundColor: '#fff9db',
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#2f3640',
    marginBottom: 10,
  },
  choiceRow: { flexDirection: 'row', gap: 10 },
  choiceBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dcdde1',
    backgroundColor: '#f8f9fa',
    alignItems: 'center',
  },
  choiceNormalActive: {
    backgroundColor: '#27ae60',
    borderColor: '#27ae60',
  },
  choiceAbnormalActive: {
    backgroundColor: '#e67700',
    borderColor: '#e67700',
  },
  choiceText: { fontSize: 14, fontWeight: 'bold', color: '#2f3640' },
  choiceTextActive: { color: '#ffffff' },
  memoCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#dcdde1',
    marginTop: 4,
    marginBottom: 16,
  },
  memoLabel: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2f3640',
    marginBottom: 8,
  },
  memoInput: {
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#2f3640',
    minHeight: 80,
    textAlignVertical: 'top',
  },
  saveBtn: {
    backgroundColor: '#3742fa',
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveBtnText: { color: '#ffffff', fontSize: 16, fontWeight: 'bold' },
});