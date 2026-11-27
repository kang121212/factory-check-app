import AsyncStorage from '@react-native-async-storage/async-storage';

export const USERS_STORAGE_KEY = '@factory_platform_users_v1';
export const COMPANIES_STORAGE_KEY = '@factory_platform_companies_v1';

export const getTodayDateKey = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const normalizeDateKey = (rawDate) => {
  if (!rawDate || typeof rawDate !== 'string') return getTodayDateKey();
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return getTodayDateKey();
};

export const normalizeCompanyCode = (rawCode) => {
  const cleaned = String(rawCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  return cleaned || 'DEFAULT_CO';
};

export const normalizeRole = (rawRole) => {
  return String(rawRole || '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'WORKER';
};

export const getJsonStorage = async (key, fallbackValue = null) => {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallbackValue;
    return JSON.parse(raw);
  } catch (e) {
    console.error(`스토리지 읽기 실패 (${key}):`, e);
    return fallbackValue;
  }
};

export const setJsonStorage = async (key, value) => {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`스토리지 쓰기 실패 (${key}):`, e);
  }
};

export const getCurrentSession = async () => {
  const saved = await getJsonStorage('@factory_platform_session_v1', null);
  return {
    companyCode: normalizeCompanyCode(saved?.companyCode),
    userId: saved?.userId || '',
    role: normalizeRole(saved?.role),
  };
};

export const setCurrentSession = async ({ companyCode, userId = '', role = 'WORKER' }) => {
  const session = {
    companyCode: normalizeCompanyCode(companyCode),
    userId: String(userId || '').trim(),
    role: normalizeRole(role),
  };
  await setJsonStorage('@factory_platform_session_v1', session);
  return session;
};

export const clearCurrentSession = async () => {
  await AsyncStorage.removeItem('@factory_platform_session_v1');
};

export const getCurrentInspectionDate = async () => {
  const saved = await getJsonStorage('@factory_platform_inspection_date_v1', null);
  return normalizeDateKey(saved || getTodayDateKey());
};

export const setCurrentInspectionDate = async (dateStr) => {
  const normalized = normalizeDateKey(dateStr);
  await setJsonStorage('@factory_platform_inspection_date_v1', normalized);
  return normalized;
};

export const getCompanyPlantsKey = (companyCode) => {
  return `@factory_platform_${normalizeCompanyCode(companyCode)}_plants_v1`;
};

export const getCompanyLayoutKey = (companyCode, plantId = 'plant_main') => {
  const safePlant = String(plantId || 'plant_main').replace(/[^A-Za-z0-9_-]/g, '_');
  return `@factory_platform_${normalizeCompanyCode(companyCode)}_plant_${safePlant}_layout_v1`;
};

export const getCompanyDailyInspectionKey = (
  companyCode,
  dateKey,
  plantId = 'plant_main'
) => {
  const safePlant = String(plantId || 'plant_main').replace(/[^A-Za-z0-9_-]/g, '_');
  return `@factory_platform_${normalizeCompanyCode(
    companyCode
  )}_plant_${safePlant}_${normalizeDateKey(dateKey)}_v1`;
};

export const getCompanyLogsKey = (companyCode) => {
  return `@factory_platform_${normalizeCompanyCode(companyCode)}_logs_v1`;
};

export const ensureCompanyPlants = async (companyCode) => {
  const normCode = normalizeCompanyCode(companyCode);
  const plantsKey = getCompanyPlantsKey(normCode);
  const existingPlants = await getJsonStorage(plantsKey, null);

  if (Array.isArray(existingPlants) && existingPlants.length > 0) {
    return existingPlants;
  }

  const legacyLayout = await getJsonStorage(`@factory_platform_${normCode}_layout_v1`, null);
  const defaultPlant = {
    id: 'plant_main',
    name: '제1공장',
    assignedWorkers: [],
    createdAt: new Date().toISOString(),
  };

  if (legacyLayout && (legacyLayout.imageUri || (legacyLayout.zones || []).length > 0)) {
    await setJsonStorage(getCompanyLayoutKey(normCode, defaultPlant.id), legacyLayout);
  }

  const initialPlants = [defaultPlant];
  await setJsonStorage(plantsKey, initialPlants);
  return initialPlants;
};

export const getCompanyWorkerIds = async (companyCode) => {
  const normCode = normalizeCompanyCode(companyCode);
  const users = (await getJsonStorage(USERS_STORAGE_KEY, [])) || [];
  const workerSet = new Set();

  (Array.isArray(users) ? users : []).forEach((u) => {
    if (
      normalizeCompanyCode(u?.companyCode) === normCode &&
      normalizeRole(u?.role) === 'WORKER' &&
      u?.userId
    ) {
      workerSet.add(String(u.userId).trim());
    }
  });

  return Array.from(workerSet);
};