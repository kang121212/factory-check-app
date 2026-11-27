import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  Alert,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  getCurrentSession,
  getCurrentInspectionDate,
  getTodayDateKey,
  normalizeDateKey,
  getCompanyLogsKey,
  getCompanyDailyInspectionKey,
  getJsonStorage,
  setJsonStorage,
} from '../utils/tenantStorage';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const formatDateParts = (dateKey) => {
  const [y, m, d] = normalizeDateKey(dateKey).split('-').map(Number);
  return { year: y, month: m, day: d };
};

const toDateKey = (year, month, day) => {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
};

const buildMonthGrid = (year, month) => {
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells = [];

  for (let i = 0; i < firstDayOfWeek; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(d);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
};

const isLogAbnormal = (log) => {
  if (!log) return false;
  if (log.resolvedAt) return false;
  if (log.status === 'ABNORMAL' || log.hasAbnormal === true) return true;
  if ((log.abnormalCount || 0) > 0) return true;
  if (Array.isArray(log.items)) {
    return log.items.some(
      (item) => item?.status === 'ABNORMAL' || item?.abnormal === true
    );
  }
  return false;
};

const formatDisplayDateTime = (isoStr) => {
  if (!isoStr) return '-';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
};

export default function HistoryScreen({ route }) {
  const todayKey = getTodayDateKey();
  const initialParts = formatDateParts(todayKey);

  const [companyCode, setCompanyCode] = useState('DEFAULT_CO');
  const [logs, setLogs] = useState([]);
  const [filterMode, setFilterMode] = useState('ALL');
  const [selectedDateFilter, setSelectedDateFilter] = useState(null);

  const [calendarVisible, setCalendarVisible] = useState(false);
  const [calYear, setCalYear] = useState(initialParts.year);
  const [calMonth, setCalMonth] = useState(initialParts.month);
  const [calPickedDate, setCalPickedDate] = useState(todayKey);

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const loadLogs = useCallback(async () => {
    try {
      const session = await getCurrentSession();
      const activeCode = route?.params?.companyCode || session.companyCode;
      const currentInspectionDate =
        route?.params?.inspectionDate || (await getCurrentInspectionDate());

      setCompanyCode(activeCode);
      setCalPickedDate(currentInspectionDate);

      if (typeof route?.params?.filterAbnormalOnly === 'boolean') {
        setFilterMode(route.params.filterAbnormalOnly ? 'ABNORMAL_ONLY' : 'ALL');
      }

      const logsKey = getCompanyLogsKey(activeCode);
      const savedLogs = (await getJsonStorage(logsKey, [])) || [];
      setLogs(Array.isArray(savedLogs) ? savedLogs : []);
    } catch (e) {
      console.error('점검 이력 불러오기 실패:', e);
    }
  }, [
    route?.params?.companyCode,
    route?.params?.inspectionDate,
    route?.params?.filterAbnormalOnly,
  ]);

  useFocusEffect(
    useCallback(() => {
      loadLogs();
    }, [loadLogs])
  );

  const openCalendar = () => {
    const baseDate = selectedDateFilter || calPickedDate || todayKey;
    const parts = formatDateParts(baseDate);
    setCalYear(parts.year);
    setCalMonth(parts.month);
    setCalPickedDate(baseDate);
    setCalendarVisible(true);
  };

  const handleShiftMonth = (delta) => {
    let nextMonth = calMonth + delta;
    let nextYear = calYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setCalYear(nextYear);
    setCalMonth(nextMonth);
  };

  const handlePickCalendarDate = (dateKey) => {
    setSelectedDateFilter(dateKey);
    setCalPickedDate(dateKey);
    setCalendarVisible(false);
  };

  const executeResolveAction = async (targetLog) => {
    try {
      const session = await getCurrentSession();
      const targetCompany = targetLog.companyCode || companyCode || session.companyCode;
      const targetPlantId = targetLog.plantId || 'plant_main';
      const targetDate = normalizeDateKey(
        targetLog.inspectionDate || (await getCurrentInspectionDate())
      );
      const resolvedAt = new Date().toISOString();
      const resolverId =
        session.userId || (session.role === 'ADMIN' ? '관리자' : '현장작업자');

      const resolvedItems = (Array.isArray(targetLog.items) ? targetLog.items : []).map(
        (item) => ({
          ...item,
          status: 'NORMAL',
          checked: true,
          abnormal: false,
        })
      );

      const logsKey = getCompanyLogsKey(targetCompany);
      const currentLogs = (await getJsonStorage(logsKey, [])) || [];

      const updatedLogs = currentLogs.map((entry) => {
        if (entry.id !== targetLog.id) return entry;
        return {
          ...entry,
          status: 'NORMAL',
          hasAbnormal: false,
          abnormalCount: 0,
          normalCount: resolvedItems.length,
          allChecked: true,
          checkedCount: resolvedItems.length,
          resolvedAt,
          resolvedBy: resolverId,
          items: resolvedItems,
        };
      });

      await setJsonStorage(logsKey, updatedLogs);
      setLogs(updatedLogs);

      if (targetLog.zoneId) {
        const dailyKey = getCompanyDailyInspectionKey(
          targetCompany,
          targetDate,
          targetPlantId
        );
        const dailyMap = (await getJsonStorage(dailyKey, {})) || {};
        const prevZoneRecord = dailyMap[targetLog.zoneId] || {};

        dailyMap[targetLog.zoneId] = {
          ...prevZoneRecord,
          zoneId: targetLog.zoneId,
          zoneName: targetLog.zoneName,
          plantId: targetPlantId,
          plantName: targetLog.plantName || prevZoneRecord.plantName || '제1공장',
          inspectionDate: targetDate,
          checklist:
            resolvedItems.length > 0 ? resolvedItems : prevZoneRecord.checklist || [],
          status: 'NORMAL',
          abnormalCount: 0,
          normalCount: resolvedItems.length,
          resolvedAt,
          lastCheckedAt: resolvedAt,
        };

        await setJsonStorage(dailyKey, dailyMap);
      }

      showAlert(
        '조치 완료',
        `'${targetLog.zoneName}' 설비 이상이 해제되고 점검완료로 변경되었습니다.`
      );
    } catch (e) {
      console.error('조치완료 처리 실패:', e);
      showAlert('오류', '조치완료 처리 중 문제가 발생했습니다.');
    }
  };

  const handleCompleteAction = (log) => {
    if (Platform.OS === 'web') {
      if (
        window.confirm(
          `'${log.zoneName}' 구간 이상 조치를 완료하고 점검완료 상태로 바꿀까요?`
        )
      ) {
        executeResolveAction(log);
      }
    } else {
      Alert.alert(
        '조치완료 처리',
        `'${log.zoneName}' 구간 이상 조치를 완료하고 점검완료 상태로 변경할까요?`,
        [
          { text: '취소', style: 'cancel' },
          { text: '조치완료', onPress: () => executeResolveAction(log) },
        ]
      );
    }
  };

  const abnormalLogsCount = logs.filter((l) => isLogAbnormal(l)).length;

  const filteredLogs = logs.filter((log) => {
    if (filterMode === 'ABNORMAL_ONLY') {
      return isLogAbnormal(log);
    }
    if (selectedDateFilter) {
      const logDate = normalizeDateKey(log.inspectionDate || log.checkedAt);
      if (logDate !== selectedDateFilter) {
        return false;
      }
    }
    return true;
  });

  const monthCells = buildMonthGrid(calYear, calMonth);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.topSummaryCard}>
        <Text style={styles.companyLabel}>회사 코드: {companyCode}</Text>
        <Text style={styles.summaryTitle}>점검 이력 로그</Text>
        <Text style={styles.summaryDesc}>
          전체 {logs.length}건 · 전 날짜 이상있음 {abnormalLogsCount}건
        </Text>
      </View>

      <View style={styles.filterTabRow}>
        <TouchableOpacity
          style={[styles.filterTab, filterMode === 'ALL' && styles.filterTabActive]}
          onPress={() => setFilterMode('ALL')}
        >
          <Text
            style={[
              styles.filterTabText,
              filterMode === 'ALL' && styles.filterTabTextActive,
            ]}
          >
            전체 이력 ({logs.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.filterTab,
            filterMode === 'ABNORMAL_ONLY' && styles.filterTabAbnormalActive,
          ]}
          onPress={() => setFilterMode('ABNORMAL_ONLY')}
        >
          <Text
            style={[
              styles.filterTabText,
              filterMode === 'ABNORMAL_ONLY' && styles.filterTabTextActive,
            ]}
          >
            이상있음 모아보기 ({abnormalLogsCount})
          </Text>
        </TouchableOpacity>
      </View>

      {filterMode === 'ALL' ? (
        <View style={styles.dateBar}>
          <TouchableOpacity style={styles.calendarSelectBtn} onPress={openCalendar}>
            <Text style={styles.calendarEmoji}>📅</Text>
            <Text style={styles.calendarSelectText}>
              {selectedDateFilter
                ? `선택일: ${selectedDateFilter}`
                : '날짜 지정 (전체 날짜)'}
            </Text>
          </TouchableOpacity>

          {selectedDateFilter && (
            <TouchableOpacity
              style={styles.allDatesBtn}
              onPress={() => setSelectedDateFilter(null)}
            >
              <Text style={styles.allDatesBtnText}>전체 날짜</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View style={styles.allPeriodNotice}>
          <Text style={styles.allPeriodNoticeText}>
            전 날짜 통틀어 현재 이상이 있는 설비 기록만 표시 중입니다.
          </Text>
        </View>
      )}

      {filteredLogs.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>표시할 점검 이력이 없습니다</Text>
          <Text style={styles.emptyDesc}>
            {filterMode === 'ABNORMAL_ONLY'
              ? '모든 날짜 기준 조치 대기 중인 이상 기록이 없습니다.'
              : selectedDateFilter
              ? `${selectedDateFilter} 날짜에 저장된 점검 이력이 없습니다.`
              : '체크리스트에서 점검 결과를 저장하면 이력이 여기에 쌓입니다.'}
          </Text>
        </View>
      ) : (
        filteredLogs.map((log) => {
          const abnormal = isLogAbnormal(log);
          const isResolved = Boolean(log.resolvedAt);
          const abnormalItemNames = (Array.isArray(log.items) ? log.items : [])
            .filter((it) => it?.status === 'ABNORMAL' || it?.abnormal === true)
            .map((it) => it.title);

          return (
            <View
              key={log.id}
              style={[
                styles.logCard,
                abnormal && styles.logCardAbnormal,
                !abnormal && isResolved && styles.logCardResolved,
              ]}
            >
              <View style={styles.logTopRow}>
                <View style={styles.logTitleWrap}>
                  <Text style={styles.logZoneTitle}>
                    {log.plantName ? `[${log.plantName}] ` : ''}
                    {log.zoneName}
                  </Text>
                  <Text style={styles.logMeta}>
                    점검일: {log.inspectionDate || '-'} · 기록시각:{' '}
                    {formatDisplayDateTime(log.checkedAt)}
                  </Text>
                  <Text style={styles.logMeta}>
                    점검자: {log.inspectorId || '현장작업자'} (
                    {log.inspectorRole === 'ADMIN' ? '관리자' : '작업자'})
                  </Text>
                </View>

                <View
                  style={[
                    styles.statusBadge,
                    abnormal
                      ? styles.badgeAbnormal
                      : isResolved
                      ? styles.badgeResolved
                      : styles.badgeNormal,
                  ]}
                >
                  <Text style={styles.statusBadgeText}>
                    {abnormal
                      ? '이상있음'
                      : isResolved
                      ? '조치완료·점검완료'
                      : '점검완료'}
                  </Text>
                </View>
              </View>

              {abnormalItemNames.length > 0 && (
                <View style={styles.abnormalReasonBox}>
                  <Text style={styles.abnormalReasonLabel}>이상 체크 항목:</Text>
                  {abnormalItemNames.map((name, idx) => (
                    <Text
                      key={`${log.id}_ab_${idx}`}
                      style={styles.abnormalReasonItem}
                    >
                      • {name}
                    </Text>
                  ))}
                </View>
              )}

              {log.memo ? (
                <Text style={styles.logMemo}>메모: {log.memo}</Text>
              ) : null}

              {isResolved && (
                <Text style={styles.resolvedInfoText}>
                  조치완료 처리: {formatDisplayDateTime(log.resolvedAt)} (
                  {log.resolvedBy || '담당자'})
                </Text>
              )}

              {abnormal && (
                <TouchableOpacity
                  style={styles.resolveBtn}
                  onPress={() => handleCompleteAction(log)}
                >
                  <Text style={styles.resolveBtnText}>조치완료 (설비 이상 해제)</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })
      )}

      <Modal
        visible={calendarVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.calendarCard}>
            <View style={styles.calHeader}>
              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={() => handleShiftMonth(-1)}
              >
                <Text style={styles.calNavText}>◀</Text>
              </TouchableOpacity>
              <Text style={styles.calTitle}>
                {calYear}년 {calMonth}월
              </Text>
              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={() => handleShiftMonth(1)}
              >
                <Text style={styles.calNavText}>▶</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.weekHeaderRow}>
              {WEEKDAYS.map((dayLabel, i) => (
                <Text
                  key={dayLabel}
                  style={[
                    styles.weekHeaderText,
                    i === 0 && { color: '#e84118' },
                    i === 6 && { color: '#3742fa' },
                  ]}
                >
                  {dayLabel}
                </Text>
              ))}
            </View>

            <View style={styles.calGrid}>
              {monthCells.map((dayNum, index) => {
                if (!dayNum) {
                  return <View key={`empty_${index}`} style={styles.calDayCell} />;
                }
                const cellDateKey = toDateKey(calYear, calMonth, dayNum);
                const isSelected = cellDateKey === selectedDateFilter;
                const isToday = cellDateKey === todayKey;

                return (
                  <TouchableOpacity
                    key={cellDateKey}
                    style={[
                      styles.calDayCell,
                      isToday && styles.calDayToday,
                      isSelected && styles.calDaySelected,
                    ]}
                    onPress={() => handlePickCalendarDate(cellDateKey)}
                  >
                    <Text
                      style={[
                        styles.calDayText,
                        isSelected && styles.calDayTextSelected,
                      ]}
                    >
                      {dayNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.calFooter}>
              <TouchableOpacity
                style={styles.allDatesModalBtn}
                onPress={() => {
                  setSelectedDateFilter(null);
                  setCalendarVisible(false);
                }}
              >
                <Text style={styles.allDatesModalText}>전체 날짜 보기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setCalendarVisible(false)}
              >
                <Text style={styles.cancelBtnText}>닫기</Text>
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
  topSummaryCard: {
    backgroundColor: '#2f3640',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  companyLabel: {
    color: '#00d2d3',
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  summaryTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  summaryDesc: { color: '#dcdde1', fontSize: 13 },
  filterTabRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  filterTab: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dcdde1',
    alignItems: 'center',
  },
  filterTabActive: {
    backgroundColor: '#2f3640',
    borderColor: '#2f3640',
  },
  filterTabAbnormalActive: {
    backgroundColor: '#e67700',
    borderColor: '#e67700',
  },
  filterTabText: { fontSize: 13, fontWeight: 'bold', color: '#2f3640' },
  filterTabTextActive: { color: '#ffffff' },
  dateBar: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  calendarSelectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  calendarEmoji: { fontSize: 16 },
  calendarSelectText: { fontSize: 14, fontWeight: 'bold', color: '#2f3640' },
  allDatesBtn: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#3742fa',
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
  },
  allDatesBtnText: { fontSize: 12, fontWeight: 'bold', color: '#3742fa' },
  allPeriodNotice: {
    backgroundColor: '#fff9db',
    borderWidth: 1,
    borderColor: '#f59f00',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  allPeriodNoticeText: { fontSize: 12, fontWeight: 'bold', color: '#7c2d12' },
  emptyBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 24,
    borderWidth: 1,
    borderColor: '#dcdde1',
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2f3640',
    marginBottom: 6,
  },
  emptyDesc: { fontSize: 13, color: '#718093', textAlign: 'center' },
  logCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#dcdde1',
  },
  logCardAbnormal: {
    backgroundColor: '#fff9db',
    borderWidth: 1.5,
    borderColor: '#f59f00',
  },
  logCardResolved: {
    backgroundColor: '#f4fbf7',
    borderColor: '#2ed573',
  },
  logTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  logTitleWrap: { flex: 1 },
  logZoneTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2f3640',
    marginBottom: 4,
  },
  logMeta: { fontSize: 12, color: '#57606f', marginBottom: 2 },
  statusBadge: {
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
  },
  badgeAbnormal: { backgroundColor: '#f59f00' },
  badgeResolved: { backgroundColor: '#27ae60' },
  badgeNormal: { backgroundColor: '#2ed573' },
  statusBadgeText: { color: '#ffffff', fontSize: 11, fontWeight: 'bold' },
  abnormalReasonBox: {
    backgroundColor: '#fff3bf',
    borderRadius: 8,
    padding: 10,
    marginTop: 4,
    marginBottom: 8,
  },
  abnormalReasonLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#7c2d12',
    marginBottom: 3,
  },
  abnormalReasonItem: { fontSize: 12, color: '#7c2d12', marginBottom: 2 },
  logMemo: { fontSize: 13, color: '#2f3640', marginTop: 4, marginBottom: 6 },
  resolvedInfoText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#27ae60',
    marginTop: 4,
  },
  resolveBtn: {
    marginTop: 10,
    backgroundColor: '#27ae60',
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
  },
  resolveBtnText: { color: '#ffffff', fontSize: 14, fontWeight: 'bold' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  calendarCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 18,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  calNavBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f1f2f6',
  },
  calNavText: { fontSize: 14, fontWeight: 'bold', color: '#2f3640' },
  calTitle: { fontSize: 17, fontWeight: 'bold', color: '#2f3640' },
  weekHeaderRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekHeaderText: {
    width: '14.285%',
    textAlign: 'center',
    fontSize: 12,
    fontWeight: 'bold',
    color: '#57606f',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 14,
  },
  calDayCell: {
    width: '14.285%',
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
    marginVertical: 2,
  },
  calDayToday: {
    borderWidth: 1,
    borderColor: '#3742fa',
  },
  calDaySelected: {
    backgroundColor: '#3742fa',
  },
  calDayText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2f3640',
  },
  calDayTextSelected: {
    color: '#ffffff',
    fontWeight: 'bold',
  },
  calFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  allDatesModalBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#eef2ff',
  },
  allDatesModalText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#3742fa',
  },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f1f2f6',
  },
  cancelBtnText: { color: '#2f3640', fontWeight: '600' },
});