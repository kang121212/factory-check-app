import React, { useState, useCallback, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Pressable,
  Image,
  Modal,
  TextInput,
  Alert,
  Platform,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import {
  getCurrentSession,
  getCurrentInspectionDate,
  setCurrentInspectionDate,
  normalizeDateKey,
  getTodayDateKey,
  getCompanyLayoutKey,
  getCompanyDailyInspectionKey,
  getJsonStorage,
  setJsonStorage,
} from '../utils/tenantStorage';

const DEFAULT_CHECKLIST = [
  { id: 'c1', title: '이상 소음 및 진동 확인', status: null, checked: false, abnormal: false },
  { id: 'c2', title: '온도·압력 게이지 정상 범위 확인', status: null, checked: false, abnormal: false },
  { id: 'c3', title: '안전커버 및 비상정지 장치 상태 확인', status: null, checked: false, abnormal: false },
];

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

const clampOrderNumber = (rawValue, minOrder, maxOrder, fallbackOrder) => {
  const parsed = parseInt(String(rawValue || '').replace(/[^0-9]/g, ''), 10);
  if (Number.isNaN(parsed)) return fallbackOrder;
  return Math.min(maxOrder, Math.max(minOrder, parsed));
};

export default function LayoutScreen({ navigation, route }) {
  const [companyCode, setCompanyCode] = useState('DEFAULT_CO');
  const [role, setRole] = useState('WORKER');
  const isAdmin = role === 'ADMIN';

  const todayKey = getTodayDateKey();
  const [inspectionDate, setInspectionDate] = useState(todayKey);

  const [calendarVisible, setCalendarVisible] = useState(false);
  const initialParts = formatDateParts(todayKey);
  const [calYear, setCalYear] = useState(initialParts.year);
  const [calMonth, setCalMonth] = useState(initialParts.month);
  const [selectedCalDate, setSelectedCalDate] = useState(todayKey);

  const [imageUri, setImageUri] = useState(null);
  const [zones, setZones] = useState([]);
  const [isEditMode, setIsEditMode] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const mapRef = useRef(null);

  // 새 핀 추가 모달 상태
  const [modalVisible, setModalVisible] = useState(false);
  const [pendingCoord, setPendingCoord] = useState(null);
  const [zoneNameInput, setZoneNameInput] = useState('');
  const [newOrderInput, setNewOrderInput] = useState('1');

  // 기존 핀 수정 모달 상태
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingZoneId, setEditingZoneId] = useState(null);
  const [editNameInput, setEditNameInput] = useState('');
  const [editOrderInput, setEditOrderInput] = useState('1');

  const showAlert = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const mergeZonesWithDailyData = (baseZones, dailyMap) => {
    return (Array.isArray(baseZones) ? baseZones : []).map((z) => {
      const record = dailyMap?.[z.id];
      if (!record) {
        return {
          ...z,
          status: null,
          memo: '',
          abnormalCount: 0,
        };
      }
      const checklist =
        Array.isArray(record.checklist) && record.checklist.length > 0
          ? record.checklist
          : z.checklist || [];
      const abnormalCount = checklist.filter(
        (item) => item?.status === 'ABNORMAL' || item?.abnormal === true
      ).length;

      return {
        ...z,
        checklist,
        memo: record.memo || '',
        status: abnormalCount > 0 ? 'ABNORMAL' : record.status || null,
        abnormalCount,
        lastCheckedAt: record.lastCheckedAt || null,
      };
    });
  };

  const loadLayoutData = useCallback(
    async (overrideDate) => {
      try {
        const session = await getCurrentSession();
        const activeCode = route?.params?.companyCode || session.companyCode;
        const activeRole = route?.params?.role || session.role;
        const activeDate = overrideDate
          ? await setCurrentInspectionDate(overrideDate)
          : await getCurrentInspectionDate();

        setCompanyCode(activeCode);
        setRole(activeRole);
        setInspectionDate(activeDate);

        const parts = formatDateParts(activeDate);
        setCalYear(parts.year);
        setCalMonth(parts.month);
        setSelectedCalDate(activeDate);

        if (activeRole !== 'ADMIN') {
          setIsEditMode(false);
        }

        const layoutKey = getCompanyLayoutKey(activeCode);
        const dailyKey = getCompanyDailyInspectionKey(activeCode, activeDate);

        const [parsedLayout, dailyMap] = await Promise.all([
          getJsonStorage(layoutKey, null),
          getJsonStorage(dailyKey, {}),
        ]);

        if (parsedLayout) {
          setImageUri(parsedLayout.imageUri || null);
          setZones(mergeZonesWithDailyData(parsedLayout.zones || [], dailyMap || {}));
        } else {
          setImageUri(null);
          setZones([]);
        }
      } catch (e) {
        console.error('레이아웃 불러오기 실패:', e);
      }
    },
    [route?.params?.companyCode, route?.params?.role]
  );

  useFocusEffect(
    useCallback(() => {
      loadLayoutData();
    }, [loadLayoutData])
  );

  const openCalendarModal = () => {
    const parts = formatDateParts(inspectionDate);
    setCalYear(parts.year);
    setCalMonth(parts.month);
    setSelectedCalDate(inspectionDate);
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

  const handleSelectCalendarDate = async (targetDateKey) => {
    setSelectedCalDate(targetDateKey);
    const normalized = await setCurrentInspectionDate(targetDateKey);
    setCalendarVisible(false);
    await loadLayoutData(normalized);
  };

  const executeResetDailyInspection = async () => {
    if (!isAdmin) {
      showAlert('권한 없음', '점검 상태 초기화는 관리자만 가능합니다.');
      return;
    }
    try {
      const dailyKey = getCompanyDailyInspectionKey(companyCode, inspectionDate);
      await setJsonStorage(dailyKey, {});
      setZones((prev) =>
        prev.map((z) => ({
          ...z,
          status: null,
          memo: '',
          abnormalCount: 0,
          lastCheckedAt: null,
        }))
      );
      showAlert(
        '초기화 완료',
        `${inspectionDate} 점검 상태가 모두 미점검으로 초기화되었습니다.`
      );
    } catch (e) {
      console.error('일일 점검 초기화 실패:', e);
      showAlert('오류', '점검 상태 초기화 중 문제가 발생했습니다.');
    }
  };

  const handleResetDailyInspection = () => {
    if (!isAdmin) {
      showAlert('권한 없음', '점검 상태 초기화는 관리자만 가능합니다.');
      return;
    }
    const msg = `${inspectionDate} 날짜의 모든 구간 점검 상태를 미점검으로 초기화할까요?`;
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) {
        executeResetDailyInspection();
      }
    } else {
      Alert.alert('점검 상태 초기화', msg, [
        { text: '취소', style: 'cancel' },
        { text: '초기화', style: 'destructive', onPress: executeResetDailyInspection },
      ]);
    }
  };

  const saveLayoutStructure = async (nextImageUri, nextZones, targetCode = companyCode) => {
    if (!isAdmin) {
      showAlert('권한 없음', '도면 및 핀 수정은 관리자만 가능합니다.');
      return;
    }
    try {
      const layoutKey = getCompanyLayoutKey(targetCode);
      const cleanZones = nextZones.map(
        ({ status, memo, abnormalCount, lastCheckedAt, ...rest }) => rest
      );
      await setJsonStorage(layoutKey, {
        imageUri: nextImageUri,
        zones: cleanZones,
      });
    } catch (e) {
      console.error('레이아웃 저장 실패:', e);
      showAlert('오류', '레이아웃 저장 중 문제가 발생했습니다.');
    }
  };

  const pickLayoutImage = async () => {
    if (!isAdmin) {
      showAlert('권한 없음', '도면 이미지는 관리자만 등록/변경할 수 있습니다.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      const asset = result.assets[0];
      const mimeType = asset.mimeType || 'image/jpeg';
      const persistentUri = asset.base64
        ? `data:${mimeType};base64,${asset.base64}`
        : asset.uri;

      setImageUri(persistentUri);
      await saveLayoutStructure(persistentUri, zones, companyCode);
      showAlert('등록 완료', '도면 이미지가 저장되었습니다.');
    }
  };

  const handleMapPress = (event) => {
    if (!isAdmin || !isEditMode || !imageUri) return;

    const native = event?.nativeEvent || {};
    const fallbackWidth = canvasSize.width || 300;
    const fallbackHeight = canvasSize.height || 300;

    const applyPercent = (relX, relY, boxWidth, boxHeight) => {
      const w = boxWidth > 0 ? boxWidth : fallbackWidth;
      const h = boxHeight > 0 ? boxHeight : fallbackHeight;

      const safeX = typeof relX === 'number' && !Number.isNaN(relX) ? relX : w * 0.5;
      const safeY = typeof relY === 'number' && !Number.isNaN(relY) ? relY : h * 0.5;

      const xPercent = Math.min(98, Math.max(2, (safeX / w) * 100));
      const yPercent = Math.min(98, Math.max(2, (safeY / h) * 100));

      setPendingCoord({
        xPercent: Number(xPercent.toFixed(1)),
        yPercent: Number(yPercent.toFixed(1)),
      });
      setZoneNameInput('');
      setNewOrderInput(String(zones.length + 1));
      setModalVisible(true);
    };

    if (Platform.OS === 'web' && mapRef.current?.getBoundingClientRect) {
      const rect = mapRef.current.getBoundingClientRect();
      const clientX =
        typeof native.clientX === 'number'
          ? native.clientX
          : typeof native.pageX === 'number'
          ? native.pageX - window.scrollX
          : rect.left + rect.width * 0.5;
      const clientY =
        typeof native.clientY === 'number'
          ? native.clientY
          : typeof native.pageY === 'number'
          ? native.pageY - window.scrollY
          : rect.top + rect.height * 0.5;

      applyPercent(clientX - rect.left, clientY - rect.top, rect.width, rect.height);
      return;
    }

    if (
      mapRef.current?.measureInWindow &&
      typeof native.pageX === 'number' &&
      typeof native.pageY === 'number'
    ) {
      mapRef.current.measureInWindow((fx, fy, fw, fh) => {
        applyPercent(native.pageX - fx, native.pageY - fy, fw, fh);
      });
      return;
    }

    const x = typeof native.locationX === 'number' ? native.locationX : native.offsetX;
    const y = typeof native.locationY === 'number' ? native.locationY : native.offsetY;
    applyPercent(x, y, fallbackWidth, fallbackHeight);
  };

  const handleConfirmAddZone = async () => {
    if (!isAdmin || !isEditMode) {
      showAlert('편집 모드 필요', '핀 추가는 관리자 편집 모드에서만 가능합니다.');
      return;
    }
    if (!zoneNameInput.trim()) {
      showAlert('알림', '점검할 설비 또는 구간 이름을 입력해주세요.');
      return;
    }
    if (!pendingCoord) return;

    const maxOrder = zones.length + 1;
    const targetOrder = clampOrderNumber(newOrderInput, 1, maxOrder, maxOrder);
    const insertIndex = targetOrder - 1;

    const newZone = {
      id: `zone_${Date.now()}`,
      name: zoneNameInput.trim(),
      xPercent: pendingCoord.xPercent,
      yPercent: pendingCoord.yPercent,
      checklist: DEFAULT_CHECKLIST.map((item) => ({ ...item })),
      memo: '',
      status: null,
      abnormalCount: 0,
      lastCheckedAt: null,
    };

    const updatedZones = [...zones];
    updatedZones.splice(insertIndex, 0, newZone);

    setZones(updatedZones);
    await saveLayoutStructure(imageUri, updatedZones, companyCode);

    setModalVisible(false);
    setPendingCoord(null);
    setZoneNameInput('');
    setNewOrderInput('1');
  };

  const openEditZoneModal = (zone, index) => {
    if (!isAdmin || !isEditMode) return;
    setEditingZoneId(zone.id);
    setEditNameInput(zone.name);
    setEditOrderInput(String(index + 1));
    setEditModalVisible(true);
  };

  const handleConfirmEditZone = async () => {
    if (!isAdmin || !isEditMode || !editingZoneId) return;
    const trimmedName = editNameInput.trim();
    if (!trimmedName) {
      showAlert('알림', '구간 이름을 입력해주세요.');
      return;
    }

    const currentIndex = zones.findIndex((z) => z.id === editingZoneId);
    if (currentIndex < 0) return;

    const targetOrder = clampOrderNumber(
      editOrderInput,
      1,
      zones.length,
      currentIndex + 1
    );
    const targetIndex = targetOrder - 1;

    const working = [...zones];
    const targetZone = { ...working[currentIndex], name: trimmedName };
    working.splice(currentIndex, 1);
    working.splice(targetIndex, 0, targetZone);

    setZones(working);
    await saveLayoutStructure(imageUri, working, companyCode);

    setEditModalVisible(false);
    setEditingZoneId(null);
  };

  const handleDeleteZone = async (zone) => {
    if (!isAdmin || !isEditMode) return;
    const filtered = zones.filter((z) => z.id !== zone.id);
    setZones(filtered);
    await saveLayoutStructure(imageUri, filtered, companyCode);
  };

  const openChecklist = (zone) => {
    navigation.navigate('Checklist', {
      zoneId: zone.id,
      zoneName: zone.name,
      checklist: zone.checklist,
      memo: zone.memo || '',
      companyCode,
      role,
      inspectionDate,
      onSaved: () => loadLayoutData(inspectionDate),
    });
  };

  const handlePinPress = async (zone, index) => {
    if (isAdmin && isEditMode) {
      if (Platform.OS === 'web') {
        openEditZoneModal(zone, index);
      } else {
        Alert.alert(
          `#${index + 1} ${zone.name}`,
          '원하는 관리자 작업을 선택하세요.',
          [
            { text: '이름·순서 수정', onPress: () => openEditZoneModal(zone, index) },
            {
              text: '핀 삭제',
              style: 'destructive',
              onPress: () => handleDeleteZone(zone),
            },
            { text: '취소', style: 'cancel' },
          ]
        );
      }
    } else {
      openChecklist(zone);
    }
  };

  const isZoneAbnormal = (zone) =>
    zone.status === 'ABNORMAL' || (zone.abnormalCount || 0) > 0;

  const isZoneStepDone = (zone) =>
    zone.status === 'NORMAL' || zone.status === 'ABNORMAL' || isZoneAbnormal(zone);

  const nextTargetIndex = zones.findIndex((z) => !isZoneStepDone(z));
  const nextTargetZone = nextTargetIndex >= 0 ? zones[nextTargetIndex] : null;
  const completedCount = zones.filter((z) => isZoneStepDone(z)).length;
  const abnormalZonesCount = zones.filter((z) => isZoneAbnormal(z)).length;

  const getPinColor = (zone, isNextTarget) => {
    if (isAdmin && isEditMode) return '#e84118';
    if (isZoneAbnormal(zone)) return '#f59f00';
    if (zone.status === 'NORMAL') return '#2ed573';
    if (isNextTarget) return '#ff4757';
    return '#0097e6';
  };

  const monthCells = buildMonthGrid(calYear, calMonth);
  const newOrderValue = clampOrderNumber(
    newOrderInput,
    1,
    zones.length + 1,
    zones.length + 1
  );
  const editOrderValue = clampOrderNumber(
    editOrderInput,
    1,
    Math.max(1, zones.length),
    1
  );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* 화면 맨 위 회사 이름 강조 배너 */}
      <View style={styles.companyHeroBanner}>
        <Text style={styles.companyHeroTag}>현재 접속 회사</Text>
        <Text style={styles.companyHeroName}>{companyCode}</Text>
      </View>

      <View style={styles.topDateBar}>
        <View>
          <Text style={styles.topDateLabel}>점검 일자</Text>
          <Text style={styles.topDateText}>{inspectionDate}</Text>
        </View>
        <TouchableOpacity style={styles.calendarBtn} onPress={openCalendarModal}>
          <Text style={styles.calendarEmoji}>📅</Text>
          <Text style={styles.calendarBtnText}>달력 선택</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.subtitle}>
        권한: <Text style={styles.roleHighlight}>{isAdmin ? '관리자' : '현장 작업자'}</Text>
        {zones.length > 0 &&
          ` · 진행 ${completedCount}/${zones.length} · 이상 ${abnormalZonesCount}곳`}
      </Text>

      <View style={styles.historyNavRow}>
        <TouchableOpacity
          style={styles.historyBtn}
          onPress={() =>
            navigation.navigate('History', {
              companyCode,
              inspectionDate,
              filterAbnormalOnly: false,
            })
          }
        >
          <Text style={styles.historyBtnText}>점검 이력 보기</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.abnormalFilterBtn}
          onPress={() =>
            navigation.navigate('History', {
              companyCode,
              inspectionDate,
              filterAbnormalOnly: true,
            })
          }
        >
          <Text style={styles.abnormalFilterBtnText}>
            이상있음 모아보기 ({abnormalZonesCount})
          </Text>
        </TouchableOpacity>
      </View>

      {zones.length > 0 && !(isAdmin && isEditMode) && (
        <View style={[styles.nextBanner, !nextTargetZone && styles.nextBannerDone]}>
          <View style={styles.nextBannerTextWrap}>
            <Text style={styles.nextBannerLabel}>
              {nextTargetZone ? '다음 점검 순서' : '전체 공정 점검 완료'}
            </Text>
            <Text style={styles.nextBannerValue}>
              {nextTargetZone
                ? `#${nextTargetIndex + 1} ${nextTargetZone.name} 핀을 먼저 점검하세요`
                : `${inspectionDate} 모든 점검 순서가 완료되었습니다.`}
            </Text>
          </View>
          {nextTargetZone && (
            <TouchableOpacity
              style={styles.nextActionBtn}
              onPress={() => openChecklist(nextTargetZone)}
            >
              <Text style={styles.nextActionBtnText}>바로 점검</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {isAdmin && (
        <>
          <View style={styles.toolbar}>
            <TouchableOpacity style={styles.uploadBtn} onPress={pickLayoutImage}>
              <Text style={styles.btnText}>
                {imageUri ? '도면 이미지 변경' : '+ 도면 이미지 등록'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modeBtn,
                { backgroundColor: isEditMode ? '#e84118' : '#2f3640' },
              ]}
              onPress={() => setIsEditMode(!isEditMode)}
            >
              <Text style={styles.btnText}>
                {isEditMode ? '점검 모드로 전환' : '편집 모드로 전환'}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.resetDayBtn}
            onPress={handleResetDailyInspection}
          >
            <Text style={styles.resetDayBtnText}>
              {inspectionDate} 점검 상태 미점검으로 초기화
            </Text>
          </TouchableOpacity>
        </>
      )}

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#ff4757' }]} />
          <Text style={styles.legendText}>다음 순서</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#0097e6' }]} />
          <Text style={styles.legendText}>대기</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#f59f00' }]} />
          <Text style={styles.legendText}>이상있음</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#2ed573' }]} />
          <Text style={styles.legendText}>정상완료</Text>
        </View>
      </View>

      {imageUri ? (
        <View
          ref={mapRef}
          style={styles.mapWrapper}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width > 0 && height > 0) {
              setCanvasSize({ width, height });
            }
          }}
        >
          <Pressable style={styles.mapTouchable} onPress={handleMapPress}>
            <Image
              source={{ uri: imageUri }}
              style={styles.mapImage}
              resizeMode="stretch"
            />
          </Pressable>

          {zones.map((zone, idx) => {
            const isNextTarget = !(isAdmin && isEditMode) && idx === nextTargetIndex;

            return (
              <TouchableOpacity
                key={zone.id}
                style={[
                  styles.pinMarker,
                  isNextTarget && styles.pinMarkerNext,
                  {
                    left: `${zone.xPercent}%`,
                    top: `${zone.yPercent}%`,
                    backgroundColor: getPinColor(zone, isNextTarget),
                  },
                ]}
                onPress={() => handlePinPress(zone, idx)}
              >
                {isNextTarget && (
                  <View style={styles.nextBadge}>
                    <Text style={styles.nextBadgeText}>NEXT</Text>
                  </View>
                )}
                <Text style={[styles.pinText, isNextTarget && styles.pinTextNext]}>
                  {idx + 1}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>등록된 공장 도면이 없습니다</Text>
          <Text style={styles.emptyDesc}>
            {isAdmin
              ? '상단에서 도면 이미지를 등록해주세요.'
              : '관리자가 도면을 등록한 뒤 점검을 진행할 수 있습니다.'}
          </Text>
        </View>
      )}

      <View style={styles.zoneListBox}>
        <Text style={styles.sectionTitle}>점검 순서 목록 ({zones.length}곳)</Text>
        {zones.length === 0 ? (
          <Text style={styles.emptyListText}>등록된 점검 구간이 없습니다.</Text>
        ) : (
          zones.map((zone, idx) => {
            const abnormal = isZoneAbnormal(zone);
            const done = !abnormal && zone.status === 'NORMAL';
            const isNextTarget = !(isAdmin && isEditMode) && idx === nextTargetIndex;
            const showEditControls = isAdmin && isEditMode;

            const statusLabel = abnormal
              ? `이상있음 (${zone.abnormalCount || 1}건)`
              : done
              ? '정상 완료'
              : isNextTarget
              ? '다음 점검 순서'
              : '미점검';

            return (
              <View
                key={zone.id}
                style={[
                  styles.zoneItem,
                  abnormal && styles.zoneItemAbnormal,
                  !abnormal && isNextTarget && styles.zoneItemNext,
                ]}
              >
                <TouchableOpacity
                  style={[styles.zoneMainPress, !showEditControls && { marginBottom: 0 }]}
                  onPress={() =>
                    showEditControls ? openEditZoneModal(zone, idx) : openChecklist(zone)
                  }
                >
                  <View style={styles.zoneRowTop}>
                    <Text
                      style={[
                        styles.zoneItemTitle,
                        abnormal && styles.zoneItemTitleAbnormal,
                      ]}
                    >
                      #{idx + 1} {zone.name}
                    </Text>
                    <Text
                      style={[
                        styles.zoneStatusText,
                        abnormal && styles.zoneStatusAbnormal,
                        !abnormal && done && styles.zoneStatusDone,
                        !abnormal && isNextTarget && styles.zoneStatusNext,
                      ]}
                    >
                      {statusLabel}
                    </Text>
                  </View>
                  <Text style={styles.zoneItemSub}>
                    위치: ({zone.xPercent}%, {zone.yPercent}%) · 항목{' '}
                    {(zone.checklist || []).length}개 ·{' '}
                    {showEditControls ? '핀 정보 수정하기 →' : '체크리스트 열기 →'}
                  </Text>
                </TouchableOpacity>

                {showEditControls && (
                  <View style={styles.adminItemActions}>
                    <TouchableOpacity
                      style={styles.editOrderBtn}
                      onPress={() => openEditZoneModal(zone, idx)}
                    >
                      <Text style={styles.editOrderBtnText}>순서·이름 수정</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.removePinBtn}
                      onPress={() => handleDeleteZone(zone)}
                    >
                      <Text style={styles.removePinBtnText}>삭제</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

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
                const isSelected = cellDateKey === selectedCalDate;
                const isToday = cellDateKey === todayKey;

                return (
                  <TouchableOpacity
                    key={cellDateKey}
                    style={[
                      styles.calDayCell,
                      isToday && styles.calDayToday,
                      isSelected && styles.calDaySelected,
                    ]}
                    onPress={() => handleSelectCalendarDate(cellDateKey)}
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
                style={styles.todayJumpBtn}
                onPress={() => handleSelectCalendarDate(todayKey)}
              >
                <Text style={styles.todayJumpText}>오늘 ({todayKey})</Text>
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

      <Modal
        visible={modalVisible && isAdmin && isEditMode}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>새 점검 구간 등록</Text>
            {pendingCoord && (
              <Text style={styles.modalCoord}>
                좌표: X {pendingCoord.xPercent}% / Y {pendingCoord.yPercent}%
              </Text>
            )}

            <Text style={styles.fieldLabel}>구간/설비 이름</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="예: 1호 유압프레스, A라인 모터"
              placeholderTextColor="#a4b0be"
              value={zoneNameInput}
              onChangeText={setZoneNameInput}
              autoFocus
            />

            <Text style={styles.fieldLabel}>
              점검 순서 (1 ~ {zones.length + 1} · 기존 번호는 뒤로 밀림)
            </Text>
            <View style={styles.orderStepperRow}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() =>
                  setNewOrderInput(
                    String(clampOrderNumber(newOrderValue - 1, 1, zones.length + 1, 1))
                  )
                }
              >
                <Text style={styles.stepBtnText}>-</Text>
              </TouchableOpacity>
              <TextInput
                style={styles.orderInput}
                keyboardType="number-pad"
                value={newOrderInput}
                onChangeText={setNewOrderInput}
              />
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() =>
                  setNewOrderInput(
                    String(
                      clampOrderNumber(
                        newOrderValue + 1,
                        1,
                        zones.length + 1,
                        zones.length + 1
                      )
                    )
                  )
                }
              >
                <Text style={styles.stepBtnText}>+</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.orderHint}>
              {newOrderValue}번으로 지정하면 기존 {newOrderValue}번 이상 구간이 한 칸씩 밀립니다.
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.cancelBtnText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmBtn}
                onPress={handleConfirmAddZone}
              >
                <Text style={styles.btnText}>{newOrderValue}번 핀 추가</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={editModalVisible && isAdmin && isEditMode}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>점검 구간 순서 및 이름 수정</Text>
            <Text style={styles.modalCoord}>
              순서를 바꾸면 전체 점검 순서 번호가 즉시 재정렬됩니다.
            </Text>

            <Text style={styles.fieldLabel}>구간/설비 이름</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="구간 이름 입력"
              placeholderTextColor="#a4b0be"
              value={editNameInput}
              onChangeText={setEditNameInput}
            />

            <Text style={styles.fieldLabel}>
              변경할 점검 순서 (1 ~ {Math.max(1, zones.length)})
            </Text>
            <View style={styles.orderStepperRow}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() =>
                  setEditOrderInput(
                    String(
                      clampOrderNumber(
                        editOrderValue - 1,
                        1,
                        Math.max(1, zones.length),
                        1
                      )
                    )
                  )
                }
              >
                <Text style={styles.stepBtnText}>-</Text>
              </TouchableOpacity>
              <TextInput
                style={styles.orderInput}
                keyboardType="number-pad"
                value={editOrderInput}
                onChangeText={setEditOrderInput}
              />
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() =>
                  setEditOrderInput(
                    String(
                      clampOrderNumber(
                        editOrderValue + 1,
                        1,
                        Math.max(1, zones.length),
                        Math.max(1, zones.length)
                      )
                    )
                  )
                }
              >
                <Text style={styles.stepBtnText}>+</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setEditModalVisible(false)}
              >
                <Text style={styles.cancelBtnText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmBtn}
                onPress={handleConfirmEditZone}
              >
                <Text style={styles.btnText}>수정 저장</Text>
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
  companyHeroBanner: {
    backgroundColor: '#1e272e',
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 14,
    marginBottom: 10,
    borderLeftWidth: 6,
    borderLeftColor: '#00d2d3',
  },
  companyHeroTag: {
    color: '#00d2d3',
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 4,
    letterSpacing: 0.4,
  },
  companyHeroName: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  topDateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#2f3640',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    marginBottom: 10,
  },
  topDateLabel: { color: '#dcdde1', fontSize: 11, fontWeight: 'bold', marginBottom: 2 },
  topDateText: { color: '#ffffff', fontSize: 18, fontWeight: 'bold' },
  calendarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#3742fa',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  calendarEmoji: { fontSize: 15 },
  calendarBtnText: { color: '#ffffff', fontSize: 13, fontWeight: 'bold' },
  subtitle: { fontSize: 13, color: '#718093', marginBottom: 10 },
  roleHighlight: { fontWeight: 'bold', color: '#2f3640' },
  historyNavRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  historyBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dcdde1',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  historyBtnText: { color: '#2f3640', fontSize: 13, fontWeight: 'bold' },
  abnormalFilterBtn: {
    flex: 1,
    backgroundColor: '#fff3bf',
    borderWidth: 1,
    borderColor: '#f59f00',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  abnormalFilterBtnText: { color: '#7c2d12', fontSize: 13, fontWeight: 'bold' },
  nextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff5f5',
    borderColor: '#ff4757',
    borderWidth: 1.5,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  nextBannerDone: {
    backgroundColor: '#e8f8f5',
    borderColor: '#2ed573',
  },
  nextBannerTextWrap: { flex: 1 },
  nextBannerLabel: { fontSize: 11, fontWeight: 'bold', color: '#ff4757', marginBottom: 2 },
  nextBannerValue: { fontSize: 13, fontWeight: 'bold', color: '#2f3640' },
  nextActionBtn: {
    backgroundColor: '#ff4757',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  nextActionBtnText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
  toolbar: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  uploadBtn: {
    flex: 1,
    backgroundColor: '#3742fa',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  resetDayBtn: {
    backgroundColor: '#fff5f5',
    borderWidth: 1,
    borderColor: '#ff4757',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  resetDayBtnText: { color: '#e84118', fontSize: 13, fontWeight: 'bold' },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
    backgroundColor: '#fff',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dcdde1',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 12, height: 12, borderRadius: 6 },
  legendText: { fontSize: 12, color: '#2f3640', fontWeight: '600' },
  mapWrapper: {
    width: '100%',
    height: 320,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dcdde1',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 18,
  },
  mapTouchable: { width: '100%', height: '100%' },
  mapImage: { width: '100%', height: '100%' },
  pinMarker: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    marginLeft: -14,
    marginTop: -14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
    elevation: 4,
    zIndex: 2,
  },
  pinMarkerNext: {
    width: 34,
    height: 34,
    borderRadius: 17,
    marginLeft: -17,
    marginTop: -17,
    borderWidth: 3,
    borderColor: '#1e272e',
    elevation: 8,
    zIndex: 5,
  },
  nextBadge: {
    position: 'absolute',
    top: -15,
    backgroundColor: '#1e272e',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  nextBadgeText: {
    color: '#fff',
    fontSize: 8,
    fontWeight: 'bold',
    letterSpacing: 0.3,
  },
  pinText: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  pinTextNext: { fontSize: 14 },
  emptyBox: {
    height: 220,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#a4b0be',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    padding: 16,
  },
  emptyTitle: { fontSize: 16, fontWeight: 'bold', color: '#2f3640', marginBottom: 6 },
  emptyDesc: { fontSize: 13, color: '#718093', textAlign: 'center' },
  zoneListBox: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dcdde1',
  },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', color: '#2f3640', marginBottom: 10 },
  emptyListText: { fontSize: 13, color: '#718093' },
  zoneItem: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f2f6',
  },
  zoneItemAbnormal: {
    backgroundColor: '#fff3bf',
    borderWidth: 1.5,
    borderColor: '#f59f00',
    borderBottomColor: '#f59f00',
    marginVertical: 4,
  },
  zoneItemNext: {
    backgroundColor: '#fff5f5',
    borderWidth: 1,
    borderColor: '#ff4757',
    marginVertical: 4,
  },
  zoneMainPress: { marginBottom: 6 },
  zoneRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  zoneItemTitle: { fontSize: 15, fontWeight: 'bold', color: '#2f3640' },
  zoneItemTitleAbnormal: { color: '#7c2d12' },
  zoneStatusText: { fontSize: 12, fontWeight: 'bold', color: '#0097e6' },
  zoneStatusAbnormal: { color: '#d9480f' },
  zoneStatusDone: { color: '#27ae60' },
  zoneStatusNext: { color: '#ff4757' },
  zoneItemSub: { fontSize: 12, color: '#718093', marginTop: 2 },
  adminItemActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  editOrderBtn: {
    backgroundColor: '#eef2ff',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#3742fa',
  },
  editOrderBtnText: { color: '#3742fa', fontSize: 12, fontWeight: 'bold' },
  removePinBtn: {
    backgroundColor: '#fff5f5',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#ff4757',
  },
  removePinBtnText: { color: '#e84118', fontSize: 12, fontWeight: 'bold' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: '#fff', borderRadius: 12, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#2f3640', marginBottom: 4 },
  modalCoord: { fontSize: 12, color: '#718093', marginBottom: 14 },
  fieldLabel: { fontSize: 13, fontWeight: 'bold', color: '#2f3640', marginBottom: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    marginBottom: 14,
    color: '#2f3640',
  },
  orderStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  stepBtn: {
    width: 42,
    height: 42,
    borderRadius: 8,
    backgroundColor: '#f1f2f6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#dcdde1',
  },
  stepBtnText: { fontSize: 18, fontWeight: 'bold', color: '#2f3640' },
  orderInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#dcdde1',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
    color: '#2f3640',
  },
  orderHint: { fontSize: 11, color: '#718093', marginBottom: 16 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f1f2f6',
  },
  cancelBtnText: { color: '#2f3640', fontWeight: '600' },
  confirmBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#3742fa',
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
  todayJumpBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#eef2ff',
  },
  todayJumpText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#3742fa',
  },
});