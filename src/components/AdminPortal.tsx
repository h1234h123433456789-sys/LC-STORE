import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Package, 
  ShoppingBag, 
  Plus, 
  Trash2, 
  Edit3, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Phone, 
  MapPin, 
  Banknote, 
  ArrowRight, 
  Lock, 
  KeyRound, 
  Sparkles, 
  AlertCircle, 
  Printer, 
  Check, 
  Sliders, 
  Eye, 
  EyeOff,
  Upload,
  Image as ImageIcon,
  Loader2,
  X,
  FileText,
  Layers,
  ShieldCheck,
  Users,
  UserCheck,
  UserX,
  Ban,
  Search,
  ShieldAlert,
  RotateCcw,
  AlertTriangle,
  Mail,
  Tag,
  Settings,
  FolderPlus,
  Bell,
  BellRing,
  UserPlus,
  UserMinus,
  Key,
  Smartphone,
  MessageCircle,
  Truck,
  Minus,
  ChevronDown,
  ChevronUp,
  History,
  Calendar
} from 'lucide-react';
import { Product, CartItem, Order, OrderAuditLog, OrderAuditAction, ProfitSettlement, ProfitSettlementOrderSummary, ProfitSettlementProductSummary, ProductList, AdminStaffMember, AdminAuthSession, FreeShippingConfig, ProductVariantOption, getProductVariants, getTotalProductStock, isProductInStock, getOutOfStockVariants } from '../types';
import { formatPrice, formatDateTime, toIQD, getOrderProductsSubtotalIQD } from '../utils/formatters';
import { compressImageFile, estimateDataUrlBytes, getOptimizedImageUrl, prepareHighQualityImageDataUrl, uploadImageToImageKit } from '../utils/imageCompressor';
import { ProductListsManager } from './ProductListsManager';
import { NotificationCenterModal } from './NotificationCenterModal';
import { onAuthStateChanged } from 'firebase/auth';
import { 
  auth,
  STORE_OWNER_ADMIN_EMAIL,
  signInWithGooglePopup,
  subscribeToUsers, 
  setUserBlockedStatus, 
  deleteUserAccountFromFirestore,
  UserAccountData,
  subscribeToAdminPin,
  saveAdminPinToFirestore,
  getAdminPinFromFirestore,
  subscribeToAdminStaff,
  saveAdminStaffToFirestore,
  getAdminStaffFromFirestore,
  fetchOrderAuditLogsPage,
  fetchProfitSettlementsFromServer,
  isQuotaExceededInSession,
  bumpCatalogMetaVersion
} from '../lib/firebase';
import {
  requestNotificationPermission,
  sendDeviceNotification,
  registerAdminDeviceForBackgroundPush,
  getBackgroundPushStatus,
  unregisterAdminDeviceBackgroundPush,
  testBackgroundPushOnServer
} from '../lib/notifications';
import {
  checkAdminLockout,
  recordFailedAdminPinAttempt,
  resetAdminLockout,
  LockoutStatus,
  hashPin,
  verifyPin,
  isSafeImageUrl,
  normalizeImageUrl,
  getImageUrlHint,
  sanitizeInput
} from '../utils/security';

const normalizeDigitsOnly = (val: string): string => {
  const western = val
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  return western.replace(/[^\d]/g, '');
};

interface AdminPortalProps {
  products: Product[];
  orders: Order[];
  productLists: ProductList[];
  allCategories?: string[];
  currency?: 'USD' | 'IQD';
  onAddProduct: (product: Product, targetListIds?: string[]) => void;
  onUpdateProduct: (
    product: Product,
    targetListIds?: string[],
    options?: { skipBumpMeta?: boolean; silent?: boolean }
  ) => Promise<void> | void;
  onDeleteProduct: (productId: string) => void;
  onAddList: (list: ProductList) => void;
  onUpdateList: (list: ProductList) => void;
  onDeleteList: (listId: string) => void;
  onReorderLists?: (reorderedLists: ProductList[]) => void;
  onAddCategories?: (cats: string[]) => void;
  onDeleteCategory?: (cat: string) => void;
  onRenameCategory?: (oldCat: string, newCat: string) => void;
  onUpdateOrderStatus: (orderId: string, newStatus: 'pending' | 'approved' | 'rejected' | 'returned' | 'delivered', note?: string) => void;
  onRestoreReturnedOrderStock?: (orderId: string, forceRestore?: boolean) => void;
  onUpdateOrderPricing?: (orderId: string, updatedItems: CartItem[]) => Promise<void> | void;
  onUpdateDeliveredItemCost?: (params: {
    orderIds: string[];
    matchId?: string;
    matchName?: string;
    costPriceIQD: number;
  }) => Promise<void> | void;
  onDeleteOrder: (orderId: string) => void;
  onClearDeliveredProfits?: (settlement?: ProfitSettlement, orderIds?: string[]) => Promise<number> | Promise<void> | void;
  freeShippingConfig?: FreeShippingConfig;
  onUpdateFreeShippingConfig?: (config: FreeShippingConfig) => void;
  onRefreshData?: () => Promise<void>;
  adminSession?: AdminAuthSession | null;
  onAdminLogin?: (session: AdminAuthSession) => void;
  onClearAdminSession?: () => void;
  onLockAdmin?: () => void;
  onAdminAuthChanged?: (isAuthenticated: boolean) => void;
  onExitAdmin: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  products,
  orders,
  productLists,
  allCategories = [],
  currency = 'IQD',
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onAddList,
  onUpdateList,
  onDeleteList,
  onReorderLists,
  onAddCategories,
  onDeleteCategory,
  onRenameCategory,
  onUpdateOrderStatus,
  onRestoreReturnedOrderStock,
  onUpdateOrderPricing,
  onUpdateDeliveredItemCost,
  onDeleteOrder,
  onClearDeliveredProfits,
  freeShippingConfig = { enabled: true, minOrderAmountIQD: 50000 },
  onUpdateFreeShippingConfig,
  onRefreshData,
  adminSession,
  onAdminLogin,
  onClearAdminSession,
  onLockAdmin,
  onAdminAuthChanged,
  onExitAdmin
}) => {
  // Scrub any legacy insecure admin/PII keys from browser storage
  useEffect(() => {
    try {
      localStorage.removeItem('lc_admin_active_session');
      localStorage.removeItem('lc_admin_pin');
      localStorage.removeItem('lc_admin_staff');
      localStorage.removeItem('lc_registered_users');
      sessionStorage.removeItem('lc_admin_auth');
    } catch {
      // ignore
    }
  }, []);

  // Multi-Staff and Admin Authentication State (persisted via encrypted parent session until explicitly locked)
  const [adminPinHash, setAdminPinHash] = useState<string>('');
  const [staffMembers, setStaffMembers] = useState<AdminStaffMember[]>([]);
  const [currentStaffSession, setCurrentStaffSession] = useState<{ id: string; name: string; role?: string } | null>(
    () => adminSession?.staff ?? null
  );
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(
    () => adminSession?.bearerToken ?? null
  );
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(adminSession));

  // Sync if encrypted adminSession finishes hydrating right after mount
  useEffect(() => {
    if (adminSession && !isAuthenticated) {
      setCurrentStaffSession(adminSession.staff);
      setAdminBearerToken(adminSession.bearerToken ?? null);
      setIsAuthenticated(true);
    }
  }, [adminSession, isAuthenticated]);

  // Cloud & Server Passcode Status
  const [cloudHasPin, setCloudHasPin] = useState<boolean>(false);
  const [cloudChecked, setCloudChecked] = useState<boolean>(false);
  const [serverAuthStatus, setServerAuthStatus] = useState<{
    loaded: boolean;
    configured: boolean;
    envConfigured: boolean;
    canClaim: boolean;
  }>({ loaded: false, configured: false, envConfigured: false, canClaim: false });
  const [claimConfirmPin, setClaimConfirmPin] = useState('');

  // Login form state (Name + PIN / Passcode)
  const [adminNameInput, setAdminNameInput] = useState('المدير العام');
  const [pinInput, setPinInput] = useState('');
  const [showLoginPin, setShowLoginPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Staff Management Modals State
  const [isAddStaffModalOpen, setIsAddStaffModalOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffConfirmPin, setNewStaffConfirmPin] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<'admin' | 'manager'>('manager');
  const [staffToDelete, setStaffToDelete] = useState<AdminStaffMember | null>(null);
  const [isStaffActionLoading, setIsStaffActionLoading] = useState(false);

  // Self PIN change modal state (Requires Old PIN -> New PIN)
  const [isSelfChangePinOpen, setIsSelfChangePinOpen] = useState(false);
  const [selfOldPin, setSelfOldPin] = useState('');
  const [selfNewPin, setSelfNewPin] = useState('');
  const [selfConfirmPin, setSelfConfirmPin] = useState('');
  const [selfPinError, setSelfPinError] = useState<string | null>(null);
  const [showSelfPins, setShowSelfPins] = useState(false);

  // Admin Direct PIN Reset modal state (For Main Admin to reset other staff members' PINs)
  const [adminResetMember, setAdminResetMember] = useState<AdminStaffMember | null>(null);
  const [adminNewPinInput, setAdminNewPinInput] = useState('');
  const [adminConfirmPinInput, setAdminConfirmPinInput] = useState('');
  const [adminResetPinError, setAdminResetPinError] = useState<string | null>(null);

  // Active View Tab (orders | delivered | profitHistory | products | outofstock | add | lists | accounts | staff | audit)
  const [activeTab, setActiveTab] = useState<'orders' | 'delivered' | 'profitHistory' | 'products' | 'outofstock' | 'add' | 'lists' | 'accounts' | 'staff' | 'audit'>('orders');
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'returned' | 'delivered'>('all');
  const [orderSearchTerm, setOrderSearchTerm] = useState('');
  const [deliveredSearchTerm, setDeliveredSearchTerm] = useState('');
  const [deliveredSortOrder, setDeliveredSortOrder] = useState<'newest' | 'oldest' | 'highest-price'>('newest');
  const [showMissingCostList, setShowMissingCostList] = useState(false);
  const [quickCostDrafts, setQuickCostDrafts] = useState<Record<string, string>>({});
  const [savingQuickCostKey, setSavingQuickCostKey] = useState<string | null>(null);
  const [isClearProfitsModalOpen, setIsClearProfitsModalOpen] = useState(false);
  const [isClearingProfits, setIsClearingProfits] = useState(false);
  const [clearProfitsNote, setClearProfitsNote] = useState('');
  const [profitSettlements, setProfitSettlements] = useState<ProfitSettlement[]>(() => {
    try {
      const raw = localStorage.getItem('lc_profit_settlements');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isLoadingProfitHistory, setIsLoadingProfitHistory] = useState(false);
  const [hasLoadedProfitHistory, setHasLoadedProfitHistory] = useState(false);
  const [expandedSettlementIds, setExpandedSettlementIds] = useState<Record<string, boolean>>({});
  const [expandedSettlementTab, setExpandedSettlementTab] = useState<Record<string, 'products' | 'orders'>>({});
  const [bgPushState, setBgPushState] = useState<{
    checked: boolean;
    supported: boolean;
    serverConfigured: boolean;
    subscribed: boolean;
  }>({ checked: false, supported: true, serverConfigured: false, subscribed: false });
  const [bgPushBusy, setBgPushBusy] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    getBackgroundPushStatus()
      .then((status) => {
        if (!active) return;
        setBgPushState({
          checked: true,
          supported: status.supported,
          serverConfigured: status.serverConfigured,
          subscribed: status.subscribed,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const loadProfitSettlements = async (force = false) => {
    if (isLoadingProfitHistory && !force) return;
    setIsLoadingProfitHistory(true);
    try {
      const remote = await fetchProfitSettlementsFromServer();
      setProfitSettlements(remote);
      setHasLoadedProfitHistory(true);
      try {
        localStorage.setItem('lc_profit_settlements', JSON.stringify(remote.slice(0, 100)));
      } catch {
        // ignore storage errors
      }
    } catch (e) {
      console.warn('Failed to load profit settlements:', e);
    } finally {
      setIsLoadingProfitHistory(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || activeTab !== 'profitHistory' || hasLoadedProfitHistory) return;
    loadProfitSettlements(false);
  }, [isAuthenticated, activeTab, hasLoadedProfitHistory]);

  const handleEnableBackgroundPush = async () => {
    setBgPushBusy(true);
    try {
      const result = await registerAdminDeviceForBackgroundPush(currentStaffSession?.name || 'المدير العام');
      showToast(result.message);
      const updated = await getBackgroundPushStatus();
      setBgPushState({
        checked: true,
        supported: updated.supported,
        serverConfigured: updated.serverConfigured,
        subscribed: updated.subscribed,
      });
    } finally {
      setBgPushBusy(false);
    }
  };

  const handleDisableBackgroundPush = async () => {
    setBgPushBusy(true);
    try {
      const result = await unregisterAdminDeviceBackgroundPush();
      showToast(result.message);
      setBgPushState((prev) => ({ ...prev, subscribed: false }));
    } finally {
      setBgPushBusy(false);
    }
  };

  const handleTestBackgroundPush = async () => {
    setBgPushBusy(true);
    try {
      const result = await testBackgroundPushOnServer();
      showToast(result.message);
    } finally {
      setBgPushBusy(false);
    }
  };

  // On-demand, zero-cache Staff & Manager Order Audit Logs State (loaded ONLY when audit tab opens)
  const [auditLogs, setAuditLogs] = useState<OrderAuditLog[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditLogsLoadingMore, setAuditLogsLoadingMore] = useState(false);
  const [auditLogsHasMore, setAuditLogsHasMore] = useState(false);
  const [auditLogsCursorMs, setAuditLogsCursorMs] = useState<number | null>(null);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | OrderAuditAction>('all');
  const [auditActorFilter, setAuditActorFilter] = useState<string>('all');
  const [auditSearchTerm, setAuditSearchTerm] = useState('');

  // Registered Customer Accounts State (kept strictly in React memory while authenticated — never in localStorage)
  const [registeredUsers, setRegisteredUsers] = useState<UserAccountData[]>([]);
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [adminVisibleProductsCount, setAdminVisibleProductsCount] = useState<number>(24);
  const [outOfStockSearchTerm, setOutOfStockSearchTerm] = useState('');
  const [outOfStockFilter, setOutOfStockFilter] = useState<'all' | 'full' | 'partial'>('all');
  const [restockCustomQty, setRestockCustomQty] = useState<Record<string, string>>({});
  const [userFilterTab, setUserFilterTab] = useState<'all' | 'active' | 'blocked'>('all');
  const [blockingUser, setBlockingUser] = useState<UserAccountData | null>(null);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [isBlockingAction, setIsBlockingAction] = useState(false);
  const [userToDelete, setUserToDelete] = useState<UserAccountData | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  // ImageKit CDN status & existing-product migration state
  const [imageKitStatus, setImageKitStatus] = useState<'checking' | 'ready' | 'not_configured' | 'error'>('checking');
  const [imageKitDiag, setImageKitDiag] = useState<string>('');
  const imageKitConfigured = imageKitStatus === 'ready';
  const [isMigratingImages, setIsMigratingImages] = useState<boolean>(false);
  const [migrationProgress, setMigrationProgress] = useState<{ done: number; total: number } | null>(null);

  const checkImageKitStatus = async (isCancelled?: () => boolean) => {
    if (!isCancelled?.()) {
      setImageKitStatus('checking');
      setImageKitDiag('');
    }
    try {
      const res = await fetch('/api/imagekit/status', {
        cache: 'no-store',
        credentials: 'include',
        headers: { Accept: 'application/json' }
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const shortHost = typeof window !== 'undefined' ? window.location.hostname : '';
      if (!res.ok) {
        if (!isCancelled?.()) {
          setImageKitStatus('error');
          setImageKitDiag(`HTTP ${res.status}${shortHost ? ` • ${shortHost}` : ''}`);
        }
        return;
      }
      const rawText = await res.text();
      if (!contentType.includes('application/json') && !rawText.trim().startsWith('{')) {
        if (!isCancelled?.()) {
          setImageKitStatus('error');
          const shortType = contentType.split(';')[0] || 'غير معروف';
          setImageKitDiag(`HTTP ${res.status} • ${shortType}${shortHost ? ` • ${shortHost}` : ''}`);
        }
        return;
      }
      const data = JSON.parse(rawText);
      if (!isCancelled?.()) {
        setImageKitStatus(data?.configured === true ? 'ready' : 'not_configured');
        setImageKitDiag('');
      }
    } catch {
      if (!isCancelled?.()) {
        setImageKitStatus('error');
        setImageKitDiag('انقطع الاتصال بالخادم');
      }
    }
  };

  useEffect(() => {
    let active = true;
    checkImageKitStatus(() => !active);
    return () => {
      active = false;
    };
  }, []);

  const [firebaseAuthEmail, setFirebaseAuthEmail] = useState<string | null>(() => auth.currentUser?.email || null);
  const [isConnectingGoogleOwner, setIsConnectingGoogleOwner] = useState<boolean>(false);
  const isOwnerGoogleConnected =
    Boolean(firebaseAuthEmail) &&
    firebaseAuthEmail!.trim().toLowerCase() === STORE_OWNER_ADMIN_EMAIL.toLowerCase();

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseAuthEmail(fbUser?.email || null);
    });
    return () => unsub();
  }, []);

  const handleConnectOwnerGoogle = async (): Promise<string | null> => {
    if (isConnectingGoogleOwner) return null;
    setIsConnectingGoogleOwner(true);
    try {
      const fbUser = await signInWithGooglePopup();
      const email = (fbUser.email || '').trim().toLowerCase();
      setFirebaseAuthEmail(fbUser.email || null);
      if (email !== STORE_OWNER_ADMIN_EMAIL.toLowerCase()) {
        showToast(`الحساب المختار (${fbUser.email || 'غير معروف'}) ليس حساب المالك. يرجى اختيار: ${STORE_OWNER_ADMIN_EMAIL}`);
        return null;
      }
      const token = await fbUser.getIdToken(true);
      showToast('تم ربط حساب جوجل للمالك بنجاح! يمكنك الآن نقل الصور إلى ImageKit.');
      return token;
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('تم إلغاء تسجيل الدخول بحساب جوجل.');
      } else if (code === 'auth/popup-blocked') {
        showToast('المتصفح منع نافذة تسجيل الدخول — اسمح بالنوافذ المنبثقة ثم حاول مجدداً.');
      } else if (code === 'auth/unauthorized-domain') {
        showToast(`يجب إضافة الدومين ${window.location.hostname} في إعدادات Firebase Auth (Authorized domains).`);
      } else {
        showToast('تعذر ربط حساب جوجل للمالك، حاول مرة أخرى.');
      }
      return null;
    } finally {
      setIsConnectingGoogleOwner(false);
    }
  };

  const getImageKitAuthToken = async (forceRefresh = false): Promise<string | null> => {
    if (adminBearerToken) return adminBearerToken;
    try {
      const user = auth.currentUser;
      if (user) {
        const email = (user.email || '').trim().toLowerCase();
        if (email === STORE_OWNER_ADMIN_EMAIL.toLowerCase()) {
          return await user.getIdToken(forceRefresh);
        }
      }
    } catch {
      // ignore token refresh failure
    }
    return null;
  };

  const processAndUploadProductImage = async (
    file: File,
    labelHint?: string
  ): Promise<{ src: string; uploadedToImageKit: boolean; bytes: number; fallbackReason?: string }> => {
    const authToken = imageKitConfigured ? await getImageKitAuthToken() : null;
    if (imageKitConfigured && authToken) {
      try {
        const crispDataUrl = await prepareHighQualityImageDataUrl(file, 1200, 0.86);
        const uploaded = await uploadImageToImageKit({
          dataUrl: crispDataUrl,
          bearerToken: authToken,
          fileName: labelHint || file.name || `lc-${Date.now()}`,
          folder: '/lc-store/products'
        });
        return {
          src: uploaded.url,
          uploadedToImageKit: true,
          bytes: uploaded.size || estimateDataUrlBytes(crispDataUrl)
        };
      } catch (err: any) {
        const fallback = await compressImageFile(file);
        return {
          src: fallback,
          uploadedToImageKit: false,
          bytes: estimateDataUrlBytes(fallback),
          fallbackReason: err?.message || 'تعذر الرفع إلى ImageKit'
        };
      }
    }
    const fallback = await compressImageFile(file);
    return {
      src: fallback,
      uploadedToImageKit: false,
      bytes: estimateDataUrlBytes(fallback),
      fallbackReason: imageKitConfigured && !authToken
        ? 'سجّل الدخول بحساب جوجل للمالك أو كلمة مرور المدير العام لتفعيل الرفع السحابي إلى ImageKit'
        : undefined
    };
  };

  const productsWithEmbeddedImages = (products || []).filter((p) => {
    if (!p) return false;
    if (typeof p.image === 'string' && p.image.startsWith('data:image/')) return true;
    if (Array.isArray(p.images) && p.images.some((img) => typeof img === 'string' && img.startsWith('data:image/'))) return true;
    if (Array.isArray(p.variantOptions) && p.variantOptions.some((v) => typeof v?.image === 'string' && v.image.startsWith('data:image/'))) return true;
    return false;
  });

  const handleMigrateExistingImagesToImageKit = async () => {
    if (isMigratingImages) return;
    if (!imageKitConfigured) {
      showToast('إعدادات ImageKit غير مفعّلة على الخادم بعد.');
      return;
    }
    let authToken = await getImageKitAuthToken(true);
    if (!authToken) {
      // Auto-launch Google sign-in right here so Vercel admins don't get stuck hunting for a login button
      authToken = await handleConnectOwnerGoogle();
      if (!authToken) {
        return;
      }
    }
    if (productsWithEmbeddedImages.length === 0) {
      showToast('كل صور المنتجات مرفوعة بروابط خفيفة مسبقاً ✅');
      return;
    }

    setIsMigratingImages(true);
    setMigrationProgress({ done: 0, total: productsWithEmbeddedImages.length });
    const uploadedCache = new Map<string, string>();
    let migratedProducts = 0;
    let failedCount = 0;

    try {
      for (const prod of productsWithEmbeddedImages) {
        if (isQuotaExceededInSession()) {
          showToast(
            migratedProducts > 0
              ? `تم نقل وحفظ ${migratedProducts} منتج قبل انتهاء حصة قاعدة البيانات اليومية — أكمل الباقي غداً`
              : 'انتهت حصة قاعدة البيانات اليومية — جرّب بعد التجدد التلقائي'
          );
          break;
        }
        let changed = false;
        const convertSrc = async (src?: string): Promise<string | undefined> => {
          if (!src || !src.startsWith('data:image/')) return src;
          if (uploadedCache.has(src)) {
            changed = true;
            return uploadedCache.get(src)!;
          }
          const result = await uploadImageToImageKit({
            dataUrl: src,
            bearerToken: authToken,
            fileName: prod.id,
            folder: '/lc-store/products'
          });
          uploadedCache.set(src, result.url);
          changed = true;
          return result.url;
        };

        try {
          const nextImage = (await convertSrc(prod.image)) || prod.image;
          const nextImages = Array.isArray(prod.images)
            ? (await Promise.all(prod.images.map((im) => convertSrc(im)))).filter((im): im is string => Boolean(im))
            : undefined;
          const nextVariants = Array.isArray(prod.variantOptions)
            ? await Promise.all(
                prod.variantOptions.map(async (v) => ({
                  ...v,
                  ...(v.image ? { image: await convertSrc(v.image) } : {})
                }))
              )
            : undefined;

          if (changed) {
            await onUpdateProduct(
              {
                ...prod,
                image: nextImage,
                ...(nextImages ? { images: nextImages } : {}),
                ...(nextVariants ? { variantOptions: nextVariants } : {})
              },
              undefined,
              { skipBumpMeta: true, silent: true }
            );
            migratedProducts += 1;
          }
        } catch (err: any) {
          console.warn('Migration failed for product', prod.id, err);
          const msg = typeof err?.message === 'string' && err.message ? err.message : '';
          failedCount += 1;
          // Abort immediately if the very first product fails with an auth/config error so user isn't stuck waiting through 215 items
          if (migratedProducts === 0 && failedCount === 1 && msg) {
            showToast(msg);
            return;
          }
        } finally {
          setMigrationProgress((prev) =>
            prev ? { done: prev.done + 1, total: prev.total } : null
          );
        }
      }

      if (migratedProducts > 0 && !isQuotaExceededInSession()) {
        await bumpCatalogMetaVersion();
      }

      if (!isQuotaExceededInSession()) {
        if (failedCount > 0) {
          showToast(`تم نقل ${migratedProducts} منتج إلى ImageKit (${failedCount} تعذر نقله)`);
        } else {
          showToast(`تم نقل جميع صور ${migratedProducts} منتج إلى ImageKit بنجاح 🎉`);
        }
      }
    } finally {
      setIsMigratingImages(false);
      setMigrationProgress(null);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleManualRefresh = async () => {
    if (isManualRefreshing) return;
    setIsManualRefreshing(true);
    try {
      if (onRefreshData) {
        await onRefreshData();
      }
      showToast('تمت مزامنة كافة المنتجات والطلبات بنجاح 🔄');
    } catch {
      showToast('تعذر الاتصال بالخادم، يرجى المحاولة مجدداً');
    } finally {
      setIsManualRefreshing(false);
    }
  };

  // Notify parent App when verified admin authentication changes
  useEffect(() => {
    onAdminAuthChanged?.(isAuthenticated);
  }, [isAuthenticated, onAdminAuthChanged]);

  const currentStaffSessionRef = useRef(currentStaffSession);
  useEffect(() => {
    currentStaffSessionRef.current = currentStaffSession;
  }, [currentStaffSession]);

  // Check Server Passcode status & existing Firestore Admin PIN on mount (only when login screen is needed)
  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((data) => {
        setServerAuthStatus({
          loaded: true,
          configured: Boolean(data?.configured),
          envConfigured: Boolean(data?.envConfigured),
          canClaim: Boolean(data?.canClaim),
        });
      })
      .catch(() => {
        setServerAuthStatus({ loaded: true, configured: false, envConfigured: false, canClaim: true });
      });

    if (isAuthenticated) {
      setCloudHasPin(true);
      setCloudChecked(true);
      return;
    }

    Promise.all([
      getAdminPinFromFirestore().catch(() => null),
      getAdminStaffFromFirestore().catch(() => null),
    ]).then(([cloudPin, cloudStaff]) => {
      if (cloudPin && cloudPin.trim()) {
        setAdminPinHash(cloudPin.trim());
      }
      if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
        setStaffMembers(cloudStaff);
      }
      const hasAnyCloud = Boolean((cloudPin && cloudPin.trim()) || (Array.isArray(cloudStaff) && cloudStaff.length > 0));
      setCloudHasPin(hasAnyCloud);
      setCloudChecked(true);
    }).catch(() => {
      setCloudChecked(true);
    });
  }, [isAuthenticated]);

  // Subscribe to Admin PIN & Staff once authenticated (avoid duplicate reads or re-subscribing)
  useEffect(() => {
    if (!isAuthenticated) return;

    const unsubPin = subscribeToAdminPin((cloudPinHash) => {
      if (cloudPinHash && cloudPinHash.trim()) {
        setAdminPinHash(cloudPinHash.trim());
      }
    });

    const unsubStaff = subscribeToAdminStaff((remoteStaff) => {
      if (Array.isArray(remoteStaff) && remoteStaff.length > 0) {
        setStaffMembers(remoteStaff);
        const activeStaff = currentStaffSessionRef.current;
        if (activeStaff) {
          const exists = remoteStaff.some(
            (s) =>
              s.id === activeStaff.id ||
              s.name.trim().toLowerCase() === activeStaff.name.trim().toLowerCase()
          );
          if (!exists) {
            setIsAuthenticated(false);
            setAdminBearerToken(null);
            setCurrentStaffSession(null);
            onClearAdminSession?.();
          }
        }
      }
    });

    const handleQuotaExceededEvent = () => {
      try {
        unsubPin();
        unsubStaff();
      } catch (e) {
        console.warn('Error unsubscribing AdminPortal on quota exceeded:', e);
      }
    };
    window.addEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);

    return () => {
      unsubPin();
      unsubStaff();
      window.removeEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);
    };
  }, [isAuthenticated, onClearAdminSession]);

  // Subscribe to customer accounts ONLY while the Accounts tab is open (saves read units)
  useEffect(() => {
    if (!isAuthenticated || activeTab !== 'accounts') return;

    const unsubUsers = subscribeToUsers((users) => {
      setRegisteredUsers(users);
    });

    const handleQuotaExceededEvent = () => {
      try {
        unsubUsers();
      } catch {
        // ignore
      }
    };
    window.addEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);

    return () => {
      unsubUsers();
      window.removeEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);
    };
  }, [isAuthenticated, activeTab]);

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editCategoryInput, setEditCategoryInput] = useState<string>('');
  const [editPriceInput, setEditPriceInput] = useState<string>('25000');
  const [editCostPriceInput, setEditCostPriceInput] = useState<string>('');
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [editImageUrlInput, setEditImageUrlInput] = useState('');
  const [editImageError, setEditImageError] = useState<string | null>(null);
  const [editCompressionNote, setEditCompressionNote] = useState<string | null>(null);
  const [isEditCompressing, setIsEditCompressing] = useState(false);

  // New Product Form State (Price in Iraqi Dinars IQD stored as string while typing)
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newPriceInput, setNewPriceInput] = useState<string>('25000');
  const [newCostPriceInput, setNewCostPriceInput] = useState<string>('');
  const [newDesc, setNewDesc] = useState('');
  const [newIsFeaturedInStrip, setNewIsFeaturedInStrip] = useState(false);
  const [newImages, setNewImages] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [addCompressionNote, setAddCompressionNote] = useState<string | null>(null);
  const [brokenImageUrls, setBrokenImageUrls] = useState<Record<string, boolean>>({});
  const [formSuccess, setFormSuccess] = useState(false);
  const [selectedListIdsForNewProd, setSelectedListIdsForNewProd] = useState<string[]>([]);
  const [quickListNameInput, setQuickListNameInput] = useState('');
  const [isAddingQuickList, setIsAddingQuickList] = useState(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);

  // Product Inventory / Stock Count State
  const [newStockCount, setNewStockCount] = useState<number>(10);

  // Custom Product Options / Variants State (e.g., Colors, Models, Types with per-option stock & image)
  const [newCustomOptionLabel, setNewCustomOptionLabel] = useState<string>('اللون / النوع المطلوب');
  const [newVariantOptions, setNewVariantOptions] = useState<ProductVariantOption[]>([]);
  const [newOptionInput, setNewOptionInput] = useState<string>('');
  const [newOptionStockInput, setNewOptionStockInput] = useState<number>(10);
  const [editOptionInput, setEditOptionInput] = useState<string>('');
  const [editOptionStockInput, setEditOptionStockInput] = useState<number>(10);

  const handleAddNewOptionItems = (rawInput: string) => {
    const parts = rawInput
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const defaultStock = Math.max(0, Math.floor(Number(newOptionStockInput) || 0));
    setNewVariantOptions((prev) => {
      const next = [...prev];
      parts.forEach((p) => {
        if (!next.some((item) => item.name === p)) {
          next.push({
            name: p,
            stockCount: defaultStock,
            image: newImages[0] || undefined
          });
        }
      });
      return next;
    });
    setNewOptionInput('');
  };

  const handleUploadNewVariantImage = async (optName: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressing(true);
    try {
      const processed = await processAndUploadProductImage(file, `var-${optName}`);
      setNewImages((prev) => (prev.includes(processed.src) ? prev : [...prev, processed.src]));
      setNewVariantOptions((prev) =>
        prev.map((v) => (v.name === optName ? { ...v, image: processed.src } : v))
      );
      if (processed.uploadedToImageKit) {
        showToast('تم رفع صورة الخيار إلى ImageKit بجودة عالية ✅');
      }
    } catch {
      setImageError('تعذر معالجة صورة الخيار، يرجى المحاولة بصورة أخرى.');
    } finally {
      setIsCompressing(false);
      e.target.value = '';
    }
  };

  const handleAddEditOptionItems = (rawInput: string) => {
    if (!editingProduct) return;
    const parts = rawInput
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const defaultStock = Math.max(0, Math.floor(Number(editOptionStockInput) || 0));
    const currentVariants = getProductVariants(editingProduct);
    const nextVariants = [...currentVariants];
    const currentImages =
      editingProduct.images && editingProduct.images.length > 0
        ? editingProduct.images
        : [editingProduct.image].filter(Boolean);

    parts.forEach((p) => {
      if (!nextVariants.some((v) => v.name === p)) {
        nextVariants.push({
          name: p,
          stockCount: defaultStock,
          image: currentImages[0] || undefined
        });
      }
    });
    const totalVariantStock = nextVariants.reduce((sum, v) => sum + Math.max(0, v.stockCount), 0);
    setEditingProduct({
      ...editingProduct,
      variantOptions: nextVariants,
      customOptions: nextVariants.map((v) => v.name),
      customOptionLabel: editingProduct.customOptionLabel?.trim() || 'اللون / النوع المطلوب',
      stockCount: totalVariantStock,
      inStock: totalVariantStock > 0
    });
    setEditOptionInput('');
  };

  const handleUploadEditVariantImage = async (optName: string, e: React.ChangeEvent<HTMLInputElement>) => {
    if (!editingProduct) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setIsEditCompressing(true);
    try {
      const processed = await processAndUploadProductImage(file, `${editingProduct.id}-${optName}`);
      const existingImgs =
        editingProduct.images && editingProduct.images.length > 0
          ? editingProduct.images
          : [editingProduct.image].filter(Boolean);
      const updatedImgs = existingImgs.includes(processed.src) ? existingImgs : [...existingImgs, processed.src];
      const currentVariants = getProductVariants(editingProduct).map((v) =>
        v.name === optName ? { ...v, image: processed.src } : v
      );
      setEditingProduct({
        ...editingProduct,
        image: updatedImgs[0] || editingProduct.image,
        images: updatedImgs,
        variantOptions: currentVariants,
        customOptions: currentVariants.map((v) => v.name)
      });
      if (processed.uploadedToImageKit) {
        showToast('تم رفع صورة الخيار إلى ImageKit بجودة عالية ✅');
      }
    } catch {
      alert('تعذر رفع صورة الخيار');
    } finally {
      setIsEditCompressing(false);
      e.target.value = '';
    }
  };

  const handleCreateQuickList = () => {
    const trimmed = quickListNameInput.trim();
    if (!trimmed) return;
    const newList: ProductList = {
      id: `list-${Date.now()}`,
      name: trimmed,
      productIds: [],
      createdAt: new Date().toISOString()
    };
    onAddList(newList);
    setSelectedListIdsForNewProd((prev) => [...prev, newList.id]);
    setQuickListNameInput('');
    setIsAddingQuickList(false);
    showToast(`تم إنشاء قائمة "${newList.name}" وتحديدها للمنتج بنجاح`);
  };

  // Waybill / Invoice Print Modal State
  const [waybillOrder, setWaybillOrder] = useState<Order | null>(null);

  // Order Rejection Confirmation Modal State
  const [orderToReject, setOrderToReject] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('الزبون لم يستلم الطلب عند وصول المندوب');
  const [customRejectReason, setCustomRejectReason] = useState('');
  const [isRejectingOrder, setIsRejectingOrder] = useState(false);

  // Per-order-item price adjustment drafts: keyed by `${orderId}::${itemIdx}`
  const [orderItemPriceDrafts, setOrderItemPriceDrafts] = useState<Record<string, string>>({});
  const [savingOrderPriceId, setSavingOrderPriceId] = useState<string | null>(null);

  const getOrderItemEffectiveUnitPrice = (ord: Order, idx: number, item: CartItem): number => {
    const key = `${ord.id}::${idx}`;
    if (Object.prototype.hasOwnProperty.call(orderItemPriceDrafts, key)) {
      const cleaned = normalizeDigitsOnly(orderItemPriceDrafts[key] || '');
      if (!cleaned) return 0;
      const parsed = Number(cleaned);
      return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
    }
    return Math.max(0, Math.round(toIQD(item?.product?.priceUSD ?? 0)));
  };

  const hasUnsavedOrderPriceChanges = (ord: Order): boolean => {
    return (ord.items || []).some((item, idx) => {
      const key = `${ord.id}::${idx}`;
      if (!Object.prototype.hasOwnProperty.call(orderItemPriceDrafts, key)) return false;
      const savedPrice = Math.max(0, Math.round(toIQD(item?.product?.priceUSD ?? 0)));
      const effectivePrice = getOrderItemEffectiveUnitPrice(ord, idx, item);
      return effectivePrice !== savedPrice;
    });
  };

  const setOrderItemDraftPrice = (orderId: string, idx: number, rawDigits: string) => {
    const key = `${orderId}::${idx}`;
    setOrderItemPriceDrafts((prev) => ({
      ...prev,
      [key]: normalizeDigitsOnly(rawDigits)
    }));
  };

  const stepOrderItemDraftPrice = (ord: Order, idx: number, item: CartItem, deltaIQD: number) => {
    const current = getOrderItemEffectiveUnitPrice(ord, idx, item);
    const next = Math.max(0, current + deltaIQD);
    setOrderItemDraftPrice(ord.id, idx, String(next));
  };

  const clearOrderPriceDrafts = (orderId: string) => {
    setOrderItemPriceDrafts((prev) => {
      const next: Record<string, string> = {};
      Object.keys(prev).forEach((k) => {
        if (!k.startsWith(`${orderId}::`)) {
          next[k] = prev[k];
        }
      });
      return next;
    });
  };

  const buildOrderWithEffectivePrices = (ord: Order): Order => {
    const updatedItems: CartItem[] = (ord.items || []).map((item, idx) => {
      const effectivePrice = getOrderItemEffectiveUnitPrice(ord, idx, item);
      return {
        ...item,
        product: {
          ...item.product,
          priceUSD: effectivePrice,
          priceIQD: effectivePrice
        }
      };
    });
    const newSubtotal = updatedItems.reduce(
      (sum, it) => sum + Math.max(0, Math.round(Number(it?.product?.priceUSD ?? 0))) * (it?.quantity || 1),
      0
    );
    const minAmountIQD = freeShippingConfig?.minOrderAmountIQD || 50000;
    const nextIsFreeShipping = Boolean(
      freeShippingConfig?.enabled ? (minAmountIQD > 0 && newSubtotal >= minAmountIQD) : ord.isFreeShipping
    );
    const nextShippingUSD = nextIsFreeShipping ? 0 : 5000;
    return {
      ...ord,
      items: updatedItems,
      subtotalUSD: newSubtotal,
      shippingUSD: nextShippingUSD,
      totalUSD: newSubtotal,
      isFreeShipping: nextIsFreeShipping
    };
  };

  const handleSaveOrderPriceAdjustments = async (ord: Order) => {
    if (!onUpdateOrderPricing) return;
    setSavingOrderPriceId(ord.id);
    try {
      const updated = buildOrderWithEffectivePrices(ord);
      await onUpdateOrderPricing(ord.id, updated.items);
      clearOrderPriceDrafts(ord.id);
    } finally {
      setSavingOrderPriceId(null);
    }
  };

  const handleApproveOrderWithPriceSync = async (ord: Order) => {
    if (onUpdateOrderPricing && hasUnsavedOrderPriceChanges(ord)) {
      await handleSaveOrderPriceAdjustments(ord);
    }
    onUpdateOrderStatus(ord.id, 'approved');
  };

  // PIN Change State & Visual Toggles
  const [newPinCode, setNewPinCode] = useState('');
  const [confirmPinCode, setConfirmPinCode] = useState('');
  const [showCurrentPin, setShowCurrentPin] = useState(false);
  const [showNewPin, setShowNewPin] = useState(false);
  const [pinChangeSuccess, setPinChangeSuccess] = useState(false);
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null);
  const [testPinInput, setTestPinInput] = useState('');
  const [testPinResult, setTestPinResult] = useState<'success' | 'fail' | null>(null);

  // Handle Login with Brute-Force Shield
  const [lockoutStatus, setLockoutStatus] = useState<LockoutStatus>(() => checkAdminLockout());

  useEffect(() => {
    const timer = setInterval(() => {
      setLockoutStatus(checkAdminLockout());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSavingPin, setIsSavingPin] = useState(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);

    const enteredName = sanitizeInput(adminNameInput.trim(), 80);
    const enteredPin = pinInput.trim();

    if (!enteredName) {
      setPinError('يرجى إدخال اسمك المسجل كمدير أو موظف');
      return;
    }
    if (!enteredPin) {
      setPinError('يرجى إدخال الرمز السري للدخول');
      return;
    }

    setIsLoggingIn(true);

    try {
      const isInitialSetup =
        serverAuthStatus.loaded &&
        !serverAuthStatus.configured &&
        serverAuthStatus.canClaim &&
        cloudChecked &&
        !cloudHasPin;

      // First-run inline passcode setup when neither server nor cloud has an admin passcode yet
      if (isInitialSetup) {
        if (enteredPin.length < 6) {
          setPinError('يجب أن يتكون رمز الحماية الأساسي الجديد من 6 خانات على الأقل.');
          setIsLoggingIn(false);
          return;
        }
        if (enteredPin !== claimConfirmPin.trim()) {
          setPinError('رمز الحماية وتأكيده غير متطابقين.');
          setIsLoggingIn(false);
          return;
        }

        const claimRes = await fetch('/api/admin/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: enteredName, passcode: enteredPin })
        });
        const claimData = await claimRes.json();
        if (!claimRes.ok || !claimData?.token) {
          setPinError(claimData?.error || 'تعذر حفظ رمز الحماية الأساسي للخادم.');
          setIsLoggingIn(false);
          return;
        }

        setServerAuthStatus({ loaded: true, configured: true, envConfigured: false, canClaim: false });
        setAdminBearerToken(claimData.token);
        const hashedPin = await hashPin(enteredPin, 'admin-master');
        setAdminPinHash(hashedPin);
        setCloudHasPin(true);
        const masterMember: AdminStaffMember = {
          id: 'admin-master',
          name: enteredName,
          pinHash: hashedPin,
          role: 'admin',
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString()
        };
        setStaffMembers([masterMember]);
        saveAdminPinToFirestore(hashedPin).catch(console.warn);
        saveAdminStaffToFirestore([masterMember]).catch(console.warn);

        resetAdminLockout();
        setLockoutStatus({ isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: 5 });
        const initialStaffSession = { id: 'admin-master', name: enteredName, role: 'admin' };
        setCurrentStaffSession(initialStaffSession);
        setIsAuthenticated(true);
        onAdminLogin?.({
          staff: initialStaffSession,
          bearerToken: claimData.token,
          unlockedAt: new Date().toISOString()
        });
        setPinInput('');
        setClaimConfirmPin('');
        requestNotificationPermission().catch(console.warn);
        showToast(`أهلاً بك يا ${enteredName}! تم تأمين لوحة التحكم بنجاح.`);
        setIsLoggingIn(false);
        return;
      }

      // Standard login: verify against Server Passcode and/or Firestore hashed Staff/Master PIN
      let serverToken: string | null = null;
      let loginData: any = null;
      if (serverAuthStatus.configured) {
        try {
          const loginRes = await fetch('/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: enteredName, passcode: enteredPin })
          });
          loginData = await loginRes.json();
          if (loginRes.ok && loginData?.token) {
            serverToken = loginData.token;
          }
        } catch {
          // Continue to cloud staff/PIN check
        }
      }

      let latestStaff = staffMembers;
      try {
        const cloudStaff = await getAdminStaffFromFirestore();
        if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
          latestStaff = cloudStaff;
          setStaffMembers(cloudStaff);
        }
      } catch {
        // non-fatal
      }

      let matchedMember: AdminStaffMember | undefined;
      for (const m of latestStaff) {
        if (m.name.trim().toLowerCase() === enteredName.toLowerCase()) {
          const storedHash = (m.pinHash || m.pin || '').trim();
          if (storedHash && (await verifyPin(enteredPin, storedHash, m.id))) {
            matchedMember = m;
            break;
          }
        }
      }

      // Check Firestore master PIN hash/value if staff entry wasn't matched directly
      if (!matchedMember) {
        const cloudHash = (await getAdminPinFromFirestore().catch(() => null)) || adminPinHash;
        if (cloudHash && (await verifyPin(enteredPin, cloudHash, 'admin-master'))) {
          matchedMember = latestStaff.find((s) => s.id === 'admin-master') || {
            id: 'admin-master',
            name: enteredName,
            pinHash: cloudHash.startsWith('pin_v2:') ? cloudHash : await hashPin(enteredPin, 'admin-master'),
            role: 'admin',
            createdAt: new Date().toISOString()
          };
        }
      }

      // If server passcode succeeded for Owner even if staff list wasn't seeded yet
      if (!matchedMember && serverToken) {
        matchedMember = {
          id: 'admin-master',
          name: enteredName,
          pinHash: await hashPin(enteredPin, 'admin-master'),
          role: 'admin',
          createdAt: new Date().toISOString()
        };
      }

      if (matchedMember) {
        resetAdminLockout();
        setLockoutStatus({ isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: 5 });

        // Sync server token if server is unclaimed and PIN satisfies length
        if (!serverToken && serverAuthStatus.canClaim && enteredPin.length >= 6) {
          try {
            const claimRes = await fetch('/api/admin/claim', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: enteredName, passcode: enteredPin })
            });
            const claimData = await claimRes.json();
            if (claimRes.ok && claimData?.token) {
              serverToken = claimData.token;
              setServerAuthStatus({ loaded: true, configured: true, envConfigured: false, canClaim: false });
            }
          } catch {
            // non-fatal
          }
        }

        if (serverToken) setAdminBearerToken(serverToken);

        const sessionData = {
          id: matchedMember.id,
          name: matchedMember.name,
          role: matchedMember.role || 'manager'
        };
        setCurrentStaffSession(sessionData);

        const upgradedHash =
          matchedMember.pinHash && matchedMember.pinHash.startsWith('pin_v2:')
            ? matchedMember.pinHash
            : await hashPin(enteredPin, matchedMember.id);

        const existsInStaff = latestStaff.some((m) => m.id === matchedMember!.id);
        const updatedStaff = existsInStaff
          ? latestStaff.map((m) =>
              m.id === matchedMember!.id
                ? { ...m, pinHash: upgradedHash, pin: undefined, lastLoginAt: new Date().toISOString() }
                : m
            )
          : [
              ...latestStaff,
              { ...matchedMember, pinHash: upgradedHash, lastLoginAt: new Date().toISOString() }
            ];
        setStaffMembers(updatedStaff);
        saveAdminStaffToFirestore(updatedStaff).catch(console.warn);

        setIsAuthenticated(true);
        onAdminLogin?.({
          staff: sessionData,
          bearerToken: serverToken || null,
          unlockedAt: new Date().toISOString()
        });
        setPinInput('');
        requestNotificationPermission().catch(console.warn);
        showToast(`أهلاً بك يا ${matchedMember.name}! تم فتح لوحة التحكم بنجاح.`);
        setIsLoggingIn(false);
        return;
      }

      const lockRes = recordFailedAdminPinAttempt();
      setLockoutStatus(lockRes);
      setPinError(
        loginData?.locked
          ? loginData.error
          : 'اسم الموظف أو الرمز السري غير صحيح! يرجى التأكد والمحاولة مجدداً.'
      );
    } catch {
      const lockRes = recordFailedAdminPinAttempt();
      setLockoutStatus(lockRes);
      setPinError('تعذر التحقق من البيانات، يرجى المحاولة مرة أخرى.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const loadAuditLogsInitial = async () => {
    if (auditLogsLoading) return;
    setAuditLogsLoading(true);
    setAuditLogsError(null);
    try {
      const res = await fetchOrderAuditLogsPage({ pageSize: 25, cursorMs: null });
      if (res.failed) {
        setAuditLogsError('تعذر تحميل سجل حركات الموظفين حالياً، يرجى المحاولة لاحقاً.');
      } else {
        setAuditLogs(res.logs);
        setAuditLogsHasMore(res.hasMore);
        setAuditLogsCursorMs(res.nextCursorMs);
      }
    } catch {
      setAuditLogsError('تعذر الاتصال بالخادم لتحميل السجل.');
    } finally {
      setAuditLogsLoading(false);
    }
  };

  const loadMoreAuditLogs = async () => {
    if (auditLogsLoadingMore || !auditLogsHasMore || !auditLogsCursorMs) return;
    setAuditLogsLoadingMore(true);
    setAuditLogsError(null);
    try {
      const res = await fetchOrderAuditLogsPage({ pageSize: 25, cursorMs: auditLogsCursorMs });
      if (res.failed) {
        setAuditLogsError('تعذر تحميل المزيد من السجلات.');
      } else {
        setAuditLogs((prev) => {
          const seen = new Set(prev.map((l) => l.id));
          const appended = res.logs.filter((l) => !seen.has(l.id));
          return [...prev, ...appended];
        });
        setAuditLogsHasMore(res.hasMore);
        setAuditLogsCursorMs(res.nextCursorMs);
      }
    } catch {
      setAuditLogsError('تعذر الاتصال بالخادم.');
    } finally {
      setAuditLogsLoadingMore(false);
    }
  };

  const handleLogoutAdmin = () => {
    setIsAuthenticated(false);
    setAdminBearerToken(null);
    setCurrentStaffSession(null);
    setRegisteredUsers([]);
    setAuditLogs([]);
    setAuditLogsCursorMs(null);
    setAuditLogsHasMore(false);
    onAdminAuthChanged?.(false);
    if (onLockAdmin) {
      onLockAdmin();
    } else {
      onClearAdminSession?.();
      onExitAdmin();
    }
  };

  // Add New Staff Member
  const handleAddNewStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = sanitizeInput(newStaffName.trim(), 80);
    if (!trimmedName) {
      alert('يرجى إدخال اسم الموظف');
      return;
    }
    if (newStaffPin.length < 4) {
      alert('الرمز السري يجب أن يتكون من 4 أرقام أو حروف على الأقل');
      return;
    }
    if (newStaffPin !== newStaffConfirmPin) {
      alert('الرمز السري وتأكيده غير متطابقين');
      return;
    }

    if (staffMembers.some((s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      alert('يوجد موظف مسجل بهذا الاسم مسبقاً! يرجى اختيار اسم مختلف.');
      return;
    }

    setIsStaffActionLoading(true);
    const staffId = `staff-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const hashedStaffPin = await hashPin(newStaffPin.trim(), staffId);
    const newMember: AdminStaffMember = {
      id: staffId,
      name: trimmedName,
      pinHash: hashedStaffPin,
      role: newStaffRole,
      createdAt: new Date().toISOString()
    };

    const updated = [...staffMembers, newMember];
    setStaffMembers(updated);

    try {
      await saveAdminStaffToFirestore(updated);
      showToast(`تمت إضافة الموظف (${trimmedName}) بنجاح برمز مشفر!`);
      setIsAddStaffModalOpen(false);
      setNewStaffName('');
      setNewStaffPin('');
      setNewStaffConfirmPin('');
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء حفظ بيانات الموظف سحابياً');
    } finally {
      setIsStaffActionLoading(false);
    }
  };

  // Helper: Is the current logged in account the Main Admin
  const isMainAdmin = Boolean(
    currentStaffSession &&
    (currentStaffSession.role === 'admin' ||
     currentStaffSession.id === 'admin-master' ||
     currentStaffSession.name.trim().toLowerCase() === 'المدير العام')
  );

  // Employee Self PIN Change (Requires Old PIN verified with PBKDF2)
  const handleSelfChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfPinError(null);

    if (!currentStaffSession) {
      setSelfPinError('الجلسة الحالية غير متوفرة، يرجى إعادة الدخول');
      return;
    }

    const currentMember = staffMembers.find(
      (s) => s.id === currentStaffSession.id || s.name.trim().toLowerCase() === currentStaffSession.name.trim().toLowerCase()
    );

    const storedHash = currentMember ? (currentMember.pinHash || currentMember.pin || '') : adminPinHash;
    const oldMatches = storedHash
      ? await verifyPin(selfOldPin.trim(), storedHash, currentMember?.id || 'admin-master')
      : false;

    if (!oldMatches) {
      setSelfPinError('الرمز السري القديم الذي أدخلته غير صحيح!');
      return;
    }

    if (selfNewPin.trim().length < 6) {
      setSelfPinError('الرمز السري الجديد يجب أن يتكون من 6 خانات على الأقل');
      return;
    }

    if (selfNewPin.trim() !== selfConfirmPin.trim()) {
      setSelfPinError('الرمز السري الجديد وتأكيده غير متطابقين!');
      return;
    }

    setIsStaffActionLoading(true);
    try {
      const targetId = currentMember?.id || currentStaffSession.id;
      const newHash = await hashPin(selfNewPin.trim(), targetId);

      const updated = staffMembers.map((s) => {
        if (s.id === currentStaffSession.id || s.name.trim().toLowerCase() === currentStaffSession.name.trim().toLowerCase()) {
          return { ...s, pinHash: newHash, pin: undefined };
        }
        return s;
      });

      setStaffMembers(updated);

      if (isMainAdmin) {
        const masterHash = await hashPin(selfNewPin.trim(), 'admin-master');
        setAdminPinHash(masterHash);
        await saveAdminPinToFirestore(masterHash);
        if (adminBearerToken) {
          await fetch('/api/admin/change-passcode', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminBearerToken}`
            },
            body: JSON.stringify({
              currentPasscode: selfOldPin.trim(),
              newPasscode: selfNewPin.trim()
            })
          }).catch(() => {});
        }
      }

      await saveAdminStaffToFirestore(updated);
      showToast('تم تغيير وتشفير الرمز السري لحسابك بنجاح 🔑');
      setIsSelfChangePinOpen(false);
      setSelfOldPin('');
      setSelfNewPin('');
      setSelfConfirmPin('');
    } catch (err) {
      console.error(err);
      setSelfPinError('حدث خطأ أثناء حفظ الرمز سحابياً');
    } finally {
      setIsStaffActionLoading(false);
    }
  };

  // Main Admin Direct PIN Reset for other staff
  const handleAdminResetStaffPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminResetPinError(null);

    if (!isMainAdmin) {
      alert('هذه الصلاحية محصورة بالمدير العام فقط!');
      return;
    }

    if (!adminResetMember) return;

    if (adminNewPinInput.trim().length < 4) {
      setAdminResetPinError('الرمز السري الجديد يجب أن يتكون من 4 أرقام على الأقل');
      return;
    }

    if (adminNewPinInput.trim() !== adminConfirmPinInput.trim()) {
      setAdminResetPinError('الرمز السري الجديد وتأكيده غير متطابقين!');
      return;
    }

    setIsStaffActionLoading(true);
    try {
      const targetId = adminResetMember.id;
      const targetName = adminResetMember.name;
      const hashedNewPin = await hashPin(adminNewPinInput.trim(), targetId);

      const updated = staffMembers.map((s) => {
        if (s.id === targetId) {
          return { ...s, pinHash: hashedNewPin, pin: undefined };
        }
        return s;
      });

      setStaffMembers(updated);

      if (targetId === 'admin-master' || targetName.trim().toLowerCase() === 'المدير العام') {
        const masterHash = await hashPin(adminNewPinInput.trim(), 'admin-master');
        setAdminPinHash(masterHash);
        await saveAdminPinToFirestore(masterHash);
      }

      await saveAdminStaffToFirestore(updated);
      showToast(`تم تغيير وتشفير الرمز السري للموظف (${targetName}) بنجاح 🔑`);
      setAdminResetMember(null);
      setAdminNewPinInput('');
      setAdminConfirmPinInput('');
    } catch (err) {
      console.error(err);
      setAdminResetPinError('حدث خطأ أثناء تعديل الرمز سحابياً');
    } finally {
      setIsStaffActionLoading(false);
    }
  };

  // Delete Staff Member with Confirmation (Only Main Admin can delete)
  const handleConfirmDeleteStaff = async () => {
    if (!staffToDelete) return;
    if (!isMainAdmin) {
      alert('صلاحية حذف حسابات الموظفين محصورة بالمدير العام فقط!');
      setStaffToDelete(null);
      return;
    }
    if (staffMembers.length <= 1) {
      alert('لا يمكن حذف الموظف الأخير في المتجر! يجب أن يبقى حساب إدارة واحد على الأقل.');
      setStaffToDelete(null);
      return;
    }

    setIsStaffActionLoading(true);
    const deletedId = staffToDelete.id;
    const deletedName = staffToDelete.name;

    const updated = staffMembers.filter((s) => s.id !== deletedId);
    setStaffMembers(updated);

    try {
      await saveAdminStaffToFirestore(updated);
      showToast(`تم حذف حساب الموظف (${deletedName}) بنجاح.`);

      if (
        currentStaffSession &&
        (currentStaffSession.id === deletedId ||
          currentStaffSession.name.trim().toLowerCase() === deletedName.trim().toLowerCase())
      ) {
        setIsAuthenticated(false);
        setAdminBearerToken(null);
        setCurrentStaffSession(null);
        onClearAdminSession?.();
      }
      setStaffToDelete(null);
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء حذف الموظف سحابياً');
    } finally {
      setIsStaffActionLoading(false);
    }
  };

  // Multi-image upload (ImageKit high-quality CDN when configured, compact local WebP fallback)
  const handleMultipleFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsCompressing(true);
    setImageError(null);
    setAddCompressionNote(null);
    try {
      const uploadedList: string[] = [];
      let totalOrigBytes = 0;
      let totalFinalBytes = 0;
      let ikCount = 0;
      let firstFallbackReason: string | undefined;
      for (let i = 0; i < files.length; i++) {
        totalOrigBytes += files[i].size || 0;
        const processed = await processAndUploadProductImage(files[i], files[i].name);
        if (processed.uploadedToImageKit) ikCount += 1;
        else if (!firstFallbackReason && processed.fallbackReason) firstFallbackReason = processed.fallbackReason;
        totalFinalBytes += processed.bytes;
        uploadedList.push(processed.src);
      }
      setNewImages((prev) => [...prev, ...uploadedList]);
      const compKB = Math.max(1, Math.round(totalFinalBytes / 1024));
      if (ikCount === uploadedList.length) {
        setAddCompressionNote(
          `تم رفع ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} إلى ImageKit بجودة عالية جداً (تم حفظ رابط خفيف فقط بقاعدة البيانات ✨)`
        );
      } else {
        const origKB = Math.max(compKB, Math.round(totalOrigBytes / 1024));
        const savedPct = origKB > compKB ? Math.round(((origKB - compKB) / origKB) * 100) : 0;
        setAddCompressionNote(
          savedPct > 10
            ? `تم ضغط ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} من الاستوديو إلى ${compKB} KB فقط (توفير ${savedPct}% من المساحة)`
            : `تم رفع ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} بحجم ${compKB} KB`
        );
        if (firstFallbackReason) {
          setImageError(firstFallbackReason);
        }
      }
    } catch {
      setImageError('حدث خطأ أثناء معالجة الصور، يرجى المحاولة بصورة أصغر أو بصيغة JPG/PNG.');
    } finally {
      setIsCompressing(false);
      e.target.value = '';
    }
  };

  const tryFallbackImageUrl = (url: string): string | null => {
    const driveMatch = url.match(/^https:\/\/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch?.[1]) {
      return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w1600`;
    }
    if (url.startsWith('http://')) {
      return 'https://' + url.slice('http://'.length);
    }
    return null;
  };

  const formatBrokenImageError = (url: string): string => {
    const hint = getImageUrlHint(url);
    if (hint) return hint;
    try {
      const parsed = new URL(url);
      const shortPath = parsed.pathname.length > 24 ? parsed.pathname.slice(0, 24) + '...' : parsed.pathname;
      return `تعذر تحميل الصورة من (${parsed.hostname}${shortPath}) — تأكد أن الرابط يعرض صورة مباشرة (.jpg / .png / .webp) وليس صفحة موقع أو رابطاً مقيداً.`;
    } catch {
      return 'تعذر عرض الصورة من هذا الرابط — تأكد أنه رابط صورة مباشر (.jpg / .png / .webp) وليس رابط صفحة موقع.';
    }
  };

  const handleAddImageUrl = () => {
    const normalized = normalizeImageUrl(imageUrlInput);
    if (!normalized) return;
    if (!isSafeImageUrl(normalized)) {
      setImageError('رابط الصورة غير صالح! يرجى لصق رابط صحيح يبدأ بـ https:// أو رفع الصورة من الجهاز.');
      return;
    }
    const hint = getImageUrlHint(normalized);
    setImageError(hint);
    setBrokenImageUrls((prev) => {
      if (!prev[normalized]) return prev;
      const next = { ...prev };
      delete next[normalized];
      return next;
    });
    setNewImages((prev) => (prev.includes(normalized) ? prev : [...prev, normalized]));
    setImageUrlInput('');
  };

  const handleRemoveImage = (indexToRemove: number) => {
    const removedUrl = newImages[indexToRemove];
    setNewImages((prev) => prev.filter((_, i) => i !== indexToRemove));
    if (removedUrl) {
      setNewVariantOptions((prev) =>
        prev.map((opt) => (opt.image === removedUrl ? { ...opt, image: undefined } : opt))
      );
    }
  };

  const handleSetMainImage = (indexToMain: number) => {
    if (indexToMain <= 0 || indexToMain >= newImages.length) return;
    setNewImages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(indexToMain, 1);
      return [item, ...copy];
    });
  };

  const handleSendOrderWhatsApp = (ord: Order) => {
    const toEnglishDigits = (value: string) =>
      value
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776));

    const formatNumEN = (amount: number) =>
      Math.max(0, Math.round(Number(amount) || 0)).toLocaleString('en-US');

    const phone = toEnglishDigits(ord.customer?.phone || '');
    let cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '964' + cleanPhone.substring(1);
    } else if (!cleanPhone.startsWith('964')) {
      cleanPhone = '964' + cleanPhone;
    }

    const subtotalNum = (ord.items || []).reduce((sum, it) => {
      return sum + toIQD(it.product?.priceUSD) * Math.max(1, Number(it.quantity) || 1);
    }, 0);

    const minAmount = freeShippingConfig?.minOrderAmountIQD || 50000;
    const qualifiesForFreeShipping =
      ord.isFreeShipping === true ||
      ord.shippingUSD === 0 ||
      (ord.isFreeShipping === undefined &&
        Boolean(freeShippingConfig?.enabled && subtotalNum >= minAmount));

    const deliveryFee = qualifiesForFreeShipping ? 0 : 5000;
    const grandTotal = subtotalNum + deliveryFee;
    const deliveryLine = qualifiesForFreeShipping
      ? 'التوصيل: مجاني'
      : `التوصيل: ${formatNumEN(deliveryFee)} د.ع`;

    const customerName = (ord.customer?.name || 'عزيزنا الزبون').trim();
    const orderNum = toEnglishDigits(String(ord.orderNumber || '').replace(/^#+/, '').trim());
    const city = toEnglishDigits((ord.customer?.city || '').trim());
    const address = toEnglishDigits((ord.customer?.address || '').trim());
    const cleanAddress =
      city && address
        ? address.startsWith(city)
          ? address
          : `${city} - ${address}`
        : address || city || 'العراق';

    const message = [
      `مرحباً ${customerName} 👋`,
      'شكراً لطلبك من متجر LC',
      `رقم الطلب: ${orderNum}`,
      `📍 العنوان: ${cleanAddress}`,
      '',
      `سعر المنتجات: ${formatNumEN(subtotalNum)} د.ع`,
      deliveryLine,
      `المجموع الكلي: ${formatNumEN(grandTotal)} د.ع`,
      '',
      'الدفع عند الاستلام.',
      'يرجى تثبيت الطلب للبدء بالتجهيز ⚜️'
    ].join('\n');

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    window.open(waUrl, '_blank');
  };

  const openEditProductModal = (p: Product) => {
    setEditingProduct({
      ...p,
      variantOptions: getProductVariants(p)
    });
    setEditCategoryInput(p.categoryLabel || '');
    const resolvedIQD = toIQD(p.priceUSD);
    setEditPriceInput(resolvedIQD > 0 ? String(resolvedIQD) : '25000');
    setEditCostPriceInput(
      typeof p.costPriceIQD === 'number' && p.costPriceIQD > 0 ? String(Math.round(p.costPriceIQD)) : ''
    );
    setEditOptionInput('');
    setEditImageUrlInput('');
    setEditImageError(null);
    setEditCompressionNote(null);
  };

  // Add Product Submit
  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const categoryText = newCategory.trim() || 'معروضات عامة';
    const parsedPrice = Math.round(Number(newPriceInput) || 0);
    const finalPriceIQD = parsedPrice > 0 ? Math.max(250, parsedPrice) : 25000;
    const parsedCostPrice = Math.round(Number(newCostPriceInput) || 0);

    // Include any pending text typed in newOptionInput if admin didn't press '+'
    const pendingParts = newOptionInput
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultOptStock = Math.max(0, Math.floor(Number(newOptionStockInput) || 0));
    const mergedVariants: ProductVariantOption[] = [...newVariantOptions];
    pendingParts.forEach((part) => {
      if (!mergedVariants.some((v) => v.name === part)) {
        mergedVariants.push({
          name: part,
          stockCount: defaultOptStock,
          image: newImages[0] || undefined
        });
      }
    });

    // Auto-include any pending pasted URL even if admin forgot to press "إضافة"
    const galleryImages = [...newImages];
    if (imageUrlInput.trim()) {
      const pendingUrl = normalizeImageUrl(imageUrlInput);
      if (isSafeImageUrl(pendingUrl) && !galleryImages.includes(pendingUrl)) {
        galleryImages.push(pendingUrl);
      }
    }
    mergedVariants.forEach((v) => {
      if (v.image && !galleryImages.includes(v.image)) {
        galleryImages.push(v.image);
      }
    });

    const primaryImage =
      galleryImages[0] ||
      mergedVariants.find((v) => v.image)?.image ||
      '/icon.svg';

    const effectiveStockCount =
      mergedVariants.length > 0
        ? mergedVariants.reduce((sum, v) => sum + Math.max(0, Math.floor(Number(v.stockCount) || 0)), 0)
        : Math.max(0, Math.floor(Number(newStockCount) || 0));

    const prod: Product = {
      id: `lc-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: newName.trim(),
      category: categoryText.toLowerCase().replace(/\s+/g, '-'),
      categoryLabel: categoryText,
      priceUSD: finalPriceIQD,
      priceIQD: finalPriceIQD,
      ...(parsedCostPrice > 0 ? { costPriceIQD: parsedCostPrice } : {}),
      image: primaryImage,
      images: galleryImages.length > 0 ? galleryImages : [primaryImage],
      shortDesc: newDesc.trim() || newName.trim(),
      description: newDesc.trim() || 'منتج أصلي معروض في متجر LC متاح للتسليم الفوري مع الدفع كاش عند الاستلام.',
      specs: {
        material: 'خامات أصلية فاخرة',
        warranty: 'جديد أصلي 100% بتغليف المصنع'
      },
      variantOptions: mergedVariants.map((v) => ({
        name: v.name,
        stockCount: Math.max(0, Math.floor(Number(v.stockCount) || 0)),
        ...(v.image ? { image: v.image } : {})
      })),
      customOptions: mergedVariants.map((v) => v.name),
      customOptionLabel: mergedVariants.length > 0 ? (newCustomOptionLabel.trim() || 'اللون / النوع المطلوب') : '',
      inStock: effectiveStockCount > 0,
      stockCount: effectiveStockCount,
      rating: 5.0,
      reviewsCount: 1,
      isFeatured: true,
      isFeaturedInStrip: newIsFeaturedInStrip
    };

    onAddProduct(prod, selectedListIdsForNewProd);
    if (onAddCategories && categoryText && categoryText !== 'معروضات عامة') {
      onAddCategories([categoryText]);
    }
    setFormSuccess(true);
    setTimeout(() => setFormSuccess(false), 2000);

    // Reset Form
    setNewName('');
    setNewCategory('');
    setNewPriceInput('25000');
    setNewCostPriceInput('');
    setNewStockCount(10);
    setNewCustomOptionLabel('اللون / النوع المطلوب');
    setNewVariantOptions([]);
    setNewOptionInput('');
    setNewOptionStockInput(10);
    setNewDesc('');
    setNewIsFeaturedInStrip(false);
    setNewImages([]);
    setImageUrlInput('');
    setAddCompressionNote(null);
    setImageError(null);
    setSelectedListIdsForNewProd([]);
    setActiveTab('products');
  };

  // Save Edit Product
  const handleSaveEditProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const baseImages = editingProduct.images && editingProduct.images.length > 0
      ? [...editingProduct.images]
      : [editingProduct.image].filter((img) => Boolean(img && img !== '/icon.svg' && img !== '/icon-light.svg'));

    // Auto-include any pending pasted URL in Edit modal even if admin forgot to click "إضافة"
    if (editImageUrlInput.trim()) {
      const pendingEditUrl = normalizeImageUrl(editImageUrlInput);
      if (isSafeImageUrl(pendingEditUrl) && !baseImages.includes(pendingEditUrl)) {
        baseImages.push(pendingEditUrl);
      }
    }

    const pendingEditParts = editOptionInput
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultEditOptStock = Math.max(0, Math.floor(Number(editOptionStockInput) || 0));
    const currentVariants = [...getProductVariants(editingProduct)];
    pendingEditParts.forEach((part) => {
      if (!currentVariants.some((v) => v.name === part)) {
        currentVariants.push({
          name: part,
          stockCount: defaultEditOptStock,
          image: baseImages[0] || undefined
        });
      }
    });

    currentVariants.forEach((v) => {
      if (v.image && !baseImages.includes(v.image)) {
        baseImages.push(v.image);
      }
    });

    const effectiveEditStock =
      currentVariants.length > 0
        ? currentVariants.reduce((sum, v) => sum + Math.max(0, Math.floor(Number(v.stockCount) || 0)), 0)
        : Math.max(0, Math.floor(Number(editingProduct.stockCount !== undefined ? editingProduct.stockCount : 10)));

    const parsedEditPrice = Math.round(Number(editPriceInput) || 0);
    const finalEditPriceIQD =
      parsedEditPrice > 0 ? Math.max(250, parsedEditPrice) : toIQD(editingProduct.priceUSD) || 25000;
    const parsedEditCostPrice = Math.round(Number(editCostPriceInput) || 0);
    const categoryText = sanitizeInput(editCategoryInput.trim(), 100) || 'معروضات عامة';

    const updatedProd: Product = {
      ...editingProduct,
      category: categoryText.toLowerCase().replace(/\s+/g, '-'),
      categoryLabel: categoryText,
      priceUSD: finalEditPriceIQD,
      priceIQD: finalEditPriceIQD,
      ...(parsedEditCostPrice > 0 ? { costPriceIQD: parsedEditCostPrice } : {}),
      image: baseImages[0] || editingProduct.image || '/icon.svg',
      images: baseImages.length > 0 ? baseImages : [editingProduct.image || '/icon.svg'],
      variantOptions: currentVariants.map((v) => ({
        name: v.name,
        stockCount: Math.max(0, Math.floor(Number(v.stockCount) || 0)),
        ...(v.image ? { image: v.image } : {})
      })),
      customOptions: currentVariants.map((v) => v.name),
      customOptionLabel: currentVariants.length > 0
        ? (editingProduct.customOptionLabel?.trim() || 'اللون / النوع المطلوب')
        : '',
      stockCount: effectiveEditStock,
      inStock: effectiveEditStock > 0
    };
    if (parsedEditCostPrice <= 0) {
      delete updatedProd.costPriceIQD;
    }
    delete updatedProd.sizes;

    if (onAddCategories && categoryText && categoryText !== 'معروضات عامة') {
      onAddCategories([categoryText]);
    }
    onUpdateProduct(updatedProd);
    setEditOptionInput('');
    setEditCategoryInput('');
    setEditCostPriceInput('');
    setEditImageUrlInput('');
    setEditImageError(null);
    setEditingProduct(null);
  };

  // Edit Product: add files from Gallery (ImageKit high-quality CDN when configured, compact local WebP fallback)
  const handleEditFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!editingProduct) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsEditCompressing(true);
    setEditImageError(null);
    setEditCompressionNote(null);
    try {
      const uploadedList: string[] = [];
      let totalOrigBytes = 0;
      let totalFinalBytes = 0;
      let ikCount = 0;
      let firstFallbackReason: string | undefined;
      for (let i = 0; i < files.length; i++) {
        totalOrigBytes += files[i].size || 0;
        const processed = await processAndUploadProductImage(files[i], `${editingProduct.id}-${i}`);
        if (processed.uploadedToImageKit) ikCount += 1;
        else if (!firstFallbackReason && processed.fallbackReason) firstFallbackReason = processed.fallbackReason;
        totalFinalBytes += processed.bytes;
        uploadedList.push(processed.src);
      }
      const existing = editingProduct.images && editingProduct.images.length > 0 
        ? editingProduct.images.filter((img) => img && img !== '/icon.svg' && img !== '/icon-light.svg')
        : (editingProduct.image && editingProduct.image !== '/icon.svg' && editingProduct.image !== '/icon-light.svg' ? [editingProduct.image] : []);
      const combined = [...existing, ...uploadedList];
      setEditingProduct({
        ...editingProduct,
        image: combined[0] || uploadedList[0] || editingProduct.image,
        images: combined
      });
      const compKB = Math.max(1, Math.round(totalFinalBytes / 1024));
      if (ikCount === uploadedList.length) {
        setEditCompressionNote(
          `تم رفع ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} إلى ImageKit بجودة عالية جداً (بدون ضغط على قاعدة البيانات ✨)`
        );
      } else {
        const origKB = Math.max(compKB, Math.round(totalOrigBytes / 1024));
        const savedPct = origKB > compKB ? Math.round(((origKB - compKB) / origKB) * 100) : 0;
        setEditCompressionNote(
          savedPct > 10
            ? `تم ضغط ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} من الاستوديو إلى ${compKB} KB فقط (توفير ${savedPct}% من المساحة)`
            : `تم رفع ${uploadedList.length} ${uploadedList.length === 1 ? 'صورة' : 'صور'} بحجم ${compKB} KB`
        );
        if (firstFallbackReason) {
          setEditImageError(firstFallbackReason);
        }
      }
    } catch (err) {
      console.error('Error uploading edit images:', err);
      setEditImageError('تعذر رفع إحدى الصور — يرجى اختيار صورة بصيغة JPG أو PNG أو WebP.');
    } finally {
      setIsEditCompressing(false);
      e.target.value = '';
    }
  };

  const handleAddEditImageUrl = () => {
    if (!editingProduct || !editImageUrlInput.trim()) return;
    const normalized = normalizeImageUrl(editImageUrlInput);
    if (!normalized || !isSafeImageUrl(normalized)) {
      setEditImageError('رابط الصورة غير صالح! يرجى لصق رابط صحيح يبدأ بـ https:// أو رفع الصورة مباشرة.');
      return;
    }
    setEditImageError(getImageUrlHint(normalized));
    setBrokenImageUrls((prev) => {
      if (!prev[normalized]) return prev;
      const next = { ...prev };
      delete next[normalized];
      return next;
    });
    const existing = editingProduct.images && editingProduct.images.length > 0 
      ? editingProduct.images.filter((img) => img && img !== '/icon.svg' && img !== '/icon-light.svg')
      : (editingProduct.image && editingProduct.image !== '/icon.svg' && editingProduct.image !== '/icon-light.svg' ? [editingProduct.image] : []);
    const combined = existing.includes(normalized) ? existing : [...existing, normalized];
    setEditingProduct({
      ...editingProduct,
      image: combined[0] || normalized,
      images: combined
    });
    setEditImageUrlInput('');
  };

  const handleRemoveEditImage = (indexToRemove: number) => {
    if (!editingProduct) return;
    const existing = editingProduct.images && editingProduct.images.length > 0 
      ? editingProduct.images 
      : (editingProduct.image && editingProduct.image !== '/icon.svg' && editingProduct.image !== '/icon-light.svg' ? [editingProduct.image] : []);
    const removedUrl = existing[indexToRemove];
    const filtered = existing.filter((_, i) => i !== indexToRemove);
    const fallbackImage = filtered[0] || '';
    
    // Also clean up any variantOption that was linked to the removed image
    const updatedVariants = (editingProduct.variantOptions || []).map((v) => {
      if (v.image === removedUrl) {
        return { ...v, image: undefined };
      }
      return v;
    });

    setEditingProduct({
      ...editingProduct,
      image: fallbackImage,
      images: filtered,
      variantOptions: updatedVariants
    });
  };

  const handleSetEditMainImage = (indexToMain: number) => {
    if (!editingProduct) return;
    const existing = (editingProduct.images && editingProduct.images.length > 0)
      ? [...editingProduct.images]
      : (editingProduct.image && editingProduct.image !== '/icon.svg' && editingProduct.image !== '/icon-light.svg' ? [editingProduct.image] : []);
    if (indexToMain <= 0 || indexToMain >= existing.length) return;
    const [item] = existing.splice(indexToMain, 1);
    const reordered = [item, ...existing];
    setEditingProduct({
      ...editingProduct,
      image: reordered[0],
      images: reordered
    });
  };

  // Legacy dead PIN state removed; PIN updates happen securely through handleSelfChangePin and handleAdminResetStaffPin.

  // Metrics
  const pendingOrders = (orders || []).filter((o) => o && o.status === 'pending');
  const approvedOrders = (orders || []).filter((o) => o && o.status === 'approved');
  const deliveredOrders = (orders || []).filter((o) => o && o.status === 'delivered');
  const rejectedOrders = (orders || []).filter((o) => o && o.status === 'rejected');
  const returnedOrders = (orders || []).filter((o) => o && o.status === 'returned');
  const pendingCashUSD = (orders || [])
    .filter((o) => o && (o.status === 'pending' || o.status === 'approved'))
    .reduce((sum, o) => sum + getOrderProductsSubtotalIQD(o), 0);

  // Store Inventory Partitioning: Active In-Stock vs Fully Depleted vs Partially Depleted (some colors/options = 0)
  const inStockProducts = (products || []).filter((p) => Boolean(p) && isProductInStock(p));
  const outOfStockProducts = (products || []).filter((p) => Boolean(p) && !isProductInStock(p));
  const partialOutOfStockProducts = inStockProducts.filter((p) => getOutOfStockVariants(p).length > 0);
  const totalOutOfStockAlerts = outOfStockProducts.length + partialOutOfStockProducts.length;

  // Delivered Orders & Profit Metrics (products subtotal ONLY — never includes shipping)
  const getCatalogMatchForItem = (it: CartItem): Product | undefined => {
    const itemId = it?.product?.id;
    if (!itemId) return undefined;
    return (products || []).find((p) => p && p.id === itemId);
  };

  const getOrderItemUnitCost = (it: CartItem): number => {
    const catalogMatch = getCatalogMatchForItem(it);
    if (typeof catalogMatch?.costPriceIQD === 'number' && catalogMatch.costPriceIQD > 0) {
      return Math.round(catalogMatch.costPriceIQD);
    }
    if (typeof it?.product?.costPriceIQD === 'number' && it.product.costPriceIQD > 0) {
      return Math.round(it.product.costPriceIQD);
    }
    return 0;
  };

  const getOrderFinancials = (ord: Order) => {
    const items = ord?.items || [];
    let costTotal = 0;
    let missingCostItems = 0;
    let itemsWithCost = 0;
    items.forEach((it) => {
      const qty = Math.max(1, Number(it?.quantity) || 1);
      const unitCost = getOrderItemUnitCost(it);
      if (unitCost > 0) {
        costTotal += unitCost * qty;
        itemsWithCost += qty;
      } else {
        missingCostItems += qty;
      }
    });
    const revenueTotal = getOrderProductsSubtotalIQD(ord);
    const netProfit = revenueTotal - costTotal;
    return {
      revenueTotal,
      costTotal,
      netProfit,
      missingCostItems,
      hasAnyCost: itemsWithCost > 0
    };
  };

  const deliveredOrdersList = (orders || []).filter((o) => o && o.status === 'delivered');
  const totalDeliveredRevenueIQD = deliveredOrdersList.reduce((sum, o) => sum + getOrderProductsSubtotalIQD(o), 0);
  const totalDeliveredCostIQD = deliveredOrdersList.reduce((sum, o) => sum + getOrderFinancials(o).costTotal, 0);
  const totalDeliveredNetProfitIQD = totalDeliveredRevenueIQD - totalDeliveredCostIQD;
  const totalDeliveredMissingCostItems = deliveredOrdersList.reduce(
    (sum, o) => sum + getOrderFinancials(o).missingCostItems,
    0
  );

  // Build grouped list of sold items in delivered orders that have no cost price set
  const missingCostEntries = (() => {
    const map = new Map<
      string,
      {
        key: string;
        productId: string;
        productName: string;
        image: string;
        totalQty: number;
        unitSellPriceIQD: number;
        orderIds: string[];
        orderNumbers: string[];
        catalogProduct?: Product;
      }
    >();

    deliveredOrdersList.forEach((ord) => {
      (ord.items || []).forEach((it) => {
        const unitCost = getOrderItemUnitCost(it);
        if (unitCost > 0) return;

        const qty = Math.max(1, Number(it?.quantity) || 1);
        const productId = (it?.product?.id || '').trim();
        const productName = (it?.product?.name || 'منتج غير معروف').trim();
        const key = productId ? `id:${productId}` : `name:${productName.toLowerCase()}`;
        const catalogProduct = getCatalogMatchForItem(it);
        const image = it?.selectedOptionImage || catalogProduct?.image || it?.product?.image || '/icon.svg';
        const unitSellPriceIQD = toIQD(it?.product?.priceUSD ?? 0);

        const existing = map.get(key);
        if (existing) {
          existing.totalQty += qty;
          if (!existing.orderIds.includes(ord.id)) existing.orderIds.push(ord.id);
          if (ord.orderNumber && !existing.orderNumbers.includes(ord.orderNumber)) {
            existing.orderNumbers.push(ord.orderNumber);
          }
          if (!existing.catalogProduct && catalogProduct) {
            existing.catalogProduct = catalogProduct;
          }
        } else {
          map.set(key, {
            key,
            productId,
            productName,
            image,
            totalQty: qty,
            unitSellPriceIQD,
            orderIds: [ord.id],
            orderNumbers: ord.orderNumber ? [ord.orderNumber] : [],
            catalogProduct
          });
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  })();

  const handleSaveQuickMissingCost = async (entry: (typeof missingCostEntries)[number]) => {
    const rawDraft = (quickCostDrafts[entry.key] || '').trim();
    const parsedCost = Math.round(Number(rawDraft) || 0);
    if (parsedCost <= 0) {
      showToast('يرجى إدخال سعر شراء صحيح أكبر من صفر');
      return;
    }

    setSavingQuickCostKey(entry.key);
    try {
      if (entry.catalogProduct) {
        await onUpdateProduct(
          { ...entry.catalogProduct, costPriceIQD: parsedCost },
          undefined,
          { silent: false }
        );
      } else if (onUpdateDeliveredItemCost) {
        await onUpdateDeliveredItemCost({
          orderIds: entry.orderIds,
          matchId: entry.productId || undefined,
          matchName: entry.productName,
          costPriceIQD: parsedCost
        });
      }
      setQuickCostDrafts((prev) => {
        const next = { ...prev };
        delete next[entry.key];
        return next;
      });
    } finally {
      setSavingQuickCostKey(null);
    }
  };
  const totalInventoryCostIQD = inStockProducts.reduce((sum, p) => {
    const unitCost = typeof p.costPriceIQD === 'number' && p.costPriceIQD > 0 ? Math.round(p.costPriceIQD) : 0;
    if (unitCost <= 0) return sum;
    return sum + unitCost * getTotalProductStock(p);
  }, 0);
  const totalDeliveredProfitIQD = totalDeliveredNetProfitIQD;
  const totalDeliveredItemsCount = deliveredOrdersList.reduce(
    (sum, o) => sum + (o.items?.reduce((s, it) => s + (it?.quantity || 1), 0) || 0),
    0
  );
  const avgDeliveredOrderIQD = deliveredOrdersList.length > 0 
    ? Math.round(totalDeliveredRevenueIQD / deliveredOrdersList.length) 
    : 0;

  // Filtered delivered orders
  const filteredDeliveredOrders = deliveredOrdersList
    .filter((o) => {
      if (!deliveredSearchTerm.trim()) return true;
      const q = deliveredSearchTerm.trim().toLowerCase();
      const matchNum = o.orderNumber?.toLowerCase().includes(q);
      const matchName = o.customer?.name?.toLowerCase().includes(q);
      const matchPhone = o.customer?.phone?.includes(q);
      const matchCity = o.customer?.city?.toLowerCase().includes(q);
      const matchAddress = o.customer?.address?.toLowerCase().includes(q);
      const matchProduct = (o.items || []).some((it) => it?.product?.name?.toLowerCase().includes(q));
      return matchNum || matchName || matchPhone || matchCity || matchAddress || matchProduct;
    })
    .sort((a, b) => {
      if (deliveredSortOrder === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (deliveredSortOrder === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (deliveredSortOrder === 'highest-price') {
        return getOrderFinancials(b).netProfit - getOrderFinancials(a).netProfit;
      }
      return 0;
    });

  // User Accounts Metrics
  const blockedUsersList = registeredUsers.filter((u) => u.isBlocked);
  const activeUsersList = registeredUsers.filter((u) => !u.isBlocked);

  // Filtered orders with search
  const filteredOrders = (orders || []).filter((o) => {
    if (!o) return false;
    if (orderFilter !== 'all' && o.status !== orderFilter) return false;
    
    if (orderSearchTerm.trim()) {
      const q = orderSearchTerm.trim().toLowerCase();
      const matchNum = o.orderNumber?.toLowerCase().includes(q);
      const matchName = o.customer?.name?.toLowerCase().includes(q);
      const matchPhone = o.customer?.phone?.includes(q);
      const matchCity = o.customer?.city?.toLowerCase().includes(q);
      const matchAddress = o.customer?.address?.toLowerCase().includes(q);
      if (!matchNum && !matchName && !matchPhone && !matchCity && !matchAddress) {
        return false;
      }
    }
    return true;
  });

  // Filtered customer accounts
  const filteredUsers = registeredUsers.filter((u) => {
    if (userFilterTab === 'active' && u.isBlocked) return false;
    if (userFilterTab === 'blocked' && !u.isBlocked) return false;

    if (userSearchTerm.trim()) {
      const q = userSearchTerm.trim().toLowerCase();
      const matchName = u.name?.toLowerCase().includes(q);
      const matchEmail = u.email?.toLowerCase().includes(q);
      const matchPhone = u.phone?.includes(q);
      if (!matchName && !matchEmail && !matchPhone) return false;
    }
    return true;
  });

  // Handle block/unblock actions
  const handleConfirmBlock = async () => {
    if (!blockingUser) return;
    setIsBlockingAction(true);
    try {
      await setUserBlockedStatus(
        blockingUser.id, 
        true, 
        blockReasonInput.trim() || 'تم الحظر بواسطة إدارة المتجر'
      );
      showToast(`تم حظر حساب (${blockingUser.name}) بنجاح.`);
      setBlockingUser(null);
      setBlockReasonInput('');
    } catch (e) {
      alert('حدث خطأ أثناء حظر الحساب');
    } finally {
      setIsBlockingAction(false);
    }
  };

  const handleUnblockUser = async (user: UserAccountData) => {
    try {
      await setUserBlockedStatus(user.id, false);
      showToast(`تم إلغاء حظر حساب (${user.name}) بنجاح.`);
    } catch (e) {
      alert('حدث خطأ أثناء فك الحظر');
    }
  };

  // If not logged in, render the direct Name + PIN/Passcode Admin Login Screen
  if (!isAuthenticated) {
    const isClaimMode =
      serverAuthStatus.loaded &&
      !serverAuthStatus.configured &&
      serverAuthStatus.canClaim &&
      cloudChecked &&
      !cloudHasPin;

    return (
      <div className="min-h-screen bg-[#09090B] text-neutral-100 flex flex-col items-center justify-center p-4 selection:bg-[#D4AF37]/25 selection:text-neutral-100">
        <div className="w-full max-w-md bg-[#121218] border border-[#D4AF37]/45 rounded-3xl shadow-xl p-6 sm:p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-[#1C1A13] border-2 border-[#D4AF37] flex items-center justify-center mx-auto text-[#D4AF37] shadow-[0_6px_25px_rgba(212,175,55,0.2)]">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1C1A13] border border-[#D4AF37]/45 text-[#E8C96D] text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>دخول محمي بالتشفير لمتجر LC</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-neutral-100">لوحة إدارة متجر LC</h2>
            <p className="text-xs text-neutral-400 leading-relaxed max-w-sm mx-auto">
              أدخل اسم المدير أو الموظف والرمز السري للدخول إلى إدارة المنتجات والطلبات.
            </p>
          </div>

          {lockoutStatus.isLocked ? (
            <div className="p-4 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-300 text-right space-y-2">
              <div className="flex items-center gap-2 font-bold text-red-400">
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                <span>تم إغلاق لوحة التحكم أمنياً!</span>
              </div>
              <p className="text-[11px] text-red-300">
                تم رصد عدة محاولات خاطئة متتالية. لحماية المتجر وقاعدة البيانات، تم حظر الدخول مؤقتاً.
              </p>
              <div className="bg-[#121218] p-2 rounded-lg text-center font-mono font-bold text-[#E8C96D] border border-red-500/40">
                الوقت المتبقي لفتح القفل: {lockoutStatus.remainingMinutes} دقيقة ({lockoutStatus.remainingSeconds} ثانية)
              </div>
            </div>
          ) : (
            pinError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-300 font-bold text-right animate-ios-slide-up">
                {pinError}
              </div>
            )
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4 text-right">
            {isClaimMode && (
              <div className="p-3 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/45 text-[11px] text-[#E8C96D] leading-relaxed">
                <strong>إعداد الحماية لأول مرة:</strong> أنشئ رمز حماية خاصاً بك (6 خانات على الأقل) لتأمين لوحة التحكم والخادم.
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                اسم المدير أو الموظف <span className="text-[#D4AF37]">*</span>
              </label>
              <div className="relative">
                <Users className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  disabled={lockoutStatus.isLocked}
                  placeholder="مثال: المدير العام"
                  value={adminNameInput}
                  onChange={(e) => setAdminNameInput(e.target.value)}
                  className="w-full pr-10 pl-3.5 py-3 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 text-xs outline-none transition-colors"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 text-xs text-neutral-400">
                <span className="text-[10px] text-neutral-400 font-mono">
                  المحاولات المتبقية: <strong className="text-[#E8C96D]">{lockoutStatus.attemptsLeft}</strong>
                </span>
                <label className="font-semibold text-neutral-300">
                  {isClaimMode ? 'تعيين رمز الحماية الجديد (6+ خانات)' : 'الرمز السري للدخول'} <span className="text-[#D4AF37]">*</span>
                </label>
              </div>
              <div className="relative">
                <Key className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showLoginPin ? 'text' : 'password'}
                  required
                  disabled={lockoutStatus.isLocked}
                  placeholder="••••••••"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  className="w-full pr-10 pl-10 py-3 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 text-xs outline-none font-mono transition-colors text-right"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPin(!showLoginPin)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-[#E8C96D] p-1"
                >
                  {showLoginPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isClaimMode && (
              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                  تأكيد رمز الحماية الجديد <span className="text-[#D4AF37]">*</span>
                </label>
                <div className="relative">
                  <Key className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showLoginPin ? 'text' : 'password'}
                    required
                    disabled={lockoutStatus.isLocked}
                    placeholder="أعد كتابة الرمز للتأكيد"
                    value={claimConfirmPin}
                    onChange={(e) => setClaimConfirmPin(e.target.value)}
                    className="w-full pr-10 pl-3.5 py-3 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 text-xs outline-none font-mono transition-colors text-right"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoggingIn || lockoutStatus.isLocked}
              className="w-full py-3.5 text-xs font-bold text-black gold-gradient-bg rounded-xl hover:brightness-110 shadow-lg transition-all disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
            >
              {isLoggingIn && <Loader2 className="w-4 h-4 animate-spin text-black" />}
              <span>
                {isLoggingIn
                  ? 'جاري التحقق المشفر...'
                  : isClaimMode
                  ? 'تثبيت رمز الحماية والدخول'
                  : 'تسجيل الدخول الآمن للوحة التحكم'}
              </span>
            </button>
          </form>

          <div className="pt-2 border-t border-[#D4AF37]/20">
            <button
              onClick={onExitAdmin}
              className="text-xs text-neutral-400 hover:text-[#E8C96D] transition-colors flex items-center justify-center gap-1.5 mx-auto cursor-pointer font-semibold"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة لمتجر الزبائن المباشر</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-neutral-100 flex flex-col font-sans">
      
      {/* Top Admin Header */}
      <header className="sticky top-0 z-40 bg-[#0A0A0E]/98 border-b border-[#D4AF37]/35 px-4 sm:px-8 py-3.5 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl font-brand font-extrabold gold-gradient-text">LC</span>
            <div className="h-4 w-[1px] bg-[#D4AF37]/30 hidden sm:block" />
            <div className="hidden sm:flex items-center gap-2">
              <span className="text-xs font-bold text-neutral-100">لوحة التحكم الكاملة</span>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#1C1A13] border border-[#D4AF37]/45 text-[#E8C96D] font-bold flex items-center gap-1">
                <span>👤</span>
                <span>{currentStaffSession?.name || 'المدير العام'}</span>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isManualRefreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-[#E8C96D] rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
            title="تحديث البيانات والطلبات"
          >
            <RotateCcw className={`w-3.5 h-3.5 text-[#D4AF37] ${isManualRefreshing ? 'animate-spin' : ''}`} />
            <span>{isManualRefreshing ? 'جاري التحديث...' : 'تحديث الطلبات'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setIsNotificationModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#E8C96D] bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/40 hover:border-[#D4AF37] rounded-lg transition-all cursor-pointer active:scale-95"
            title="إعدادات وتنبيهات إشعارات الطلبات"
          >
            <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="hidden sm:inline">إشعارات الطلبات</span>
          </button>

          <button
            type="button"
            onClick={onExitAdmin}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#E8C96D] bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/40 hover:border-[#D4AF37] rounded-lg transition-all cursor-pointer active:scale-95"
            title="معاينة المتجر كما يراه الزبون"
          >
            <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="hidden sm:inline">معاينة متجر الزبائن</span>
          </button>

          <button
            type="button"
            onClick={handleLogoutAdmin}
            className="px-3 py-1.5 text-xs text-neutral-400 hover:text-red-600 font-semibold transition-colors cursor-pointer active:scale-95"
          >
            قفل اللوحة
          </button>
        </div>
      </header>

      {/* Main Admin Area */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6 text-right">
        
        {/* KPI Stats Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#121218] border border-[#D4AF37]/35 p-4 rounded-xl flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[11px] text-neutral-400 font-semibold block mb-1">طلبات بانتظار موافقتك</span>
              <span className="text-2xl font-bold text-amber-600 font-mono">{pendingOrders.length}</span>
            </div>
            <div className="w-10 h-10 rounded-lg bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-600">
              <Clock className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#121218] border border-[#D4AF37]/35 p-4 rounded-xl flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[11px] text-neutral-400 font-semibold block mb-1">طلبات تمت الموافقة عليها</span>
              <span className="text-2xl font-bold text-emerald-600 font-mono">{approvedOrders.length}</span>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#121218] border border-[#D4AF37]/35 p-4 rounded-xl flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[11px] text-neutral-400 font-semibold block mb-1">كاش مطلوب استلامه من الزبائن</span>
              <span className="text-base sm:text-lg font-bold text-[#E8C96D] font-mono tabular-nums">
                {formatPrice(pendingCashUSD, 'IQD')}
              </span>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
              <Banknote className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#121218] border border-[#D4AF37]/35 p-4 rounded-xl flex items-center justify-between shadow-sm">
            <div>
              <span className="text-[11px] text-neutral-400 font-semibold block mb-1">المنتجات المعروضة بالمتجر</span>
              <span className="text-2xl font-bold text-neutral-100 font-mono">{inStockProducts.length}</span>
              {(outOfStockProducts.length > 0 || partialOutOfStockProducts.length > 0) && (
                <button
                  type="button"
                  onClick={() => setActiveTab('outofstock')}
                  className="block text-[10px] font-bold text-red-400 hover:text-red-300 mt-0.5 cursor-pointer underline-offset-2 hover:underline text-right"
                >
                  {outOfStockProducts.length > 0 && partialOutOfStockProducts.length > 0
                    ? `${outOfStockProducts.length} نفذ بالكامل • ${partialOutOfStockProducts.length} نقص ألوان/خيارات`
                    : outOfStockProducts.length > 0
                    ? `+ ${outOfStockProducts.length} نفذ مخزونها (مخفية)`
                    : `${partialOutOfStockProducts.length} نقص ألوان/خيارات`}
                </button>
              )}
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
              <Package className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Tab Switcher Bar - Fully Scrollable and accessible on ALL screens */}
        <div className="border-b border-[#D4AF37]/25 pb-3">
          <div className="flex items-center gap-2 p-1.5 bg-[#121218] rounded-xl border border-[#D4AF37]/35 overflow-x-auto scrollbar-thin shadow-sm">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'orders'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <ShoppingBag className={`w-3.5 h-3.5 ${activeTab === 'orders' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>إدارة طلبات الزبائن</span>
              {pendingOrders.length > 0 && (
                <span className="px-1.5 py-0.2 bg-amber-950/600 text-black text-[10px] font-bold rounded-full">
                  {pendingOrders.length}
                </span>
              )}
            </button>

            {/* Dedicated Delivered Orders & Profit Analytics Tab */}
            <button
              type="button"
              onClick={() => setActiveTab('delivered')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'delivered'
                  ? 'bg-emerald-600 text-white border border-emerald-500 shadow-sm'
                  : 'text-neutral-400 hover:text-emerald-300 hover:bg-emerald-950/60'
              }`}
            >
              <CheckCircle2 className={`w-3.5 h-3.5 ${activeTab === 'delivered' ? 'text-white' : 'text-emerald-600'}`} />
              <span>الطلبات المستلمة والأرباح</span>
              <span className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded-full ${
                activeTab === 'delivered'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/40'
              }`}>
                {deliveredOrdersList.length} طلب ({formatPrice(totalDeliveredProfitIQD, 'IQD')})
              </span>
            </button>

            {/* Dedicated Monthly Profit Settlements Archive Tab */}
            <button
              type="button"
              onClick={() => setActiveTab('profitHistory')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'profitHistory'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <History className={`w-3.5 h-3.5 ${activeTab === 'profitHistory' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>سجل الأرباح</span>
              {profitSettlements.length > 0 && (
                <span className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded-full ${
                  activeTab === 'profitHistory'
                    ? 'bg-black/15 text-black'
                    : 'bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/40'
                }`}>
                  {profitSettlements.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'products'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <Package className={`w-3.5 h-3.5 ${activeTab === 'products' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>معروضات ومخزون المتجر ({inStockProducts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('outofstock')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'outofstock'
                  ? 'bg-red-600 text-white border border-red-500 shadow-sm'
                  : totalOutOfStockAlerts > 0
                  ? 'text-red-300 bg-red-950/35 border border-red-500/35 hover:bg-red-950/60'
                  : 'text-neutral-400 hover:text-red-300 hover:bg-[#09090B]'
              }`}
            >
              <EyeOff className={`w-3.5 h-3.5 ${activeTab === 'outofstock' ? 'text-white' : 'text-red-400'}`} />
              <span>نفاذ ونقص المخزون</span>
              <span className={`px-1.5 py-0.2 text-[10px] font-mono font-bold rounded-full ${
                activeTab === 'outofstock'
                  ? 'bg-white/20 text-white'
                  : totalOutOfStockAlerts > 0
                  ? 'bg-red-600 text-white'
                  : 'bg-[#1C1C24] text-neutral-400'
              }`}>
                {totalOutOfStockAlerts}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('add')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'add'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <Plus className={`w-3.5 h-3.5 ${activeTab === 'add' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>إضافة منتج جديد</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('lists')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'lists'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${activeTab === 'lists' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>قوائم ومجموعات المنتجات ({productLists.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('accounts')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'accounts'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <Users className={`w-3.5 h-3.5 ${activeTab === 'accounts' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>حسابات الزبائن والمحظورين ({registeredUsers.length})</span>
              {blockedUsersList.length > 0 && (
                <span className="px-1.5 py-0.2 bg-red-600 text-white text-[10px] font-bold rounded-full">
                  {blockedUsersList.length} محظور
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('staff')}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'staff'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <Users className={`w-3.5 h-3.5 ${activeTab === 'staff' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>فريق الإدارة والموظفين ({staffMembers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('audit');
                loadAuditLogsInitial();
              }}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'audit'
                  ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                  : 'text-neutral-400 hover:text-[#E8C96D] hover:bg-[#09090B]'
              }`}
            >
              <ShieldCheck className={`w-3.5 h-3.5 ${activeTab === 'audit' ? 'text-black' : 'text-[#D4AF37]'}`} />
              <span>سجل الموظفين والمدير</span>
            </button>
          </div>
        </div>

        {/* Global Toast Notification */}
        {toastMessage && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-xl bg-[#121218] border-2 border-[#D4AF37] text-neutral-100 shadow-2xl flex items-center gap-2 text-xs font-bold animate-bounce">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* ================= TAB 1: ORDERS MANAGEMENT ================= */}
        {activeTab === 'orders' && (
          <div key="tab-orders" className="space-y-4 animate-mac-tab">

            {/* Background Web Push Status & One-Tap Activation Card */}
            {bgPushState.checked && (
              <div
                className={`rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  bgPushState.subscribed
                    ? 'bg-emerald-950/35 border-emerald-500/40'
                    : bgPushState.serverConfigured
                    ? 'bg-[#121218] border-[#D4AF37]/40'
                    : 'bg-amber-950/30 border-amber-500/35'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`p-2 rounded-xl border shrink-0 ${
                      bgPushState.subscribed
                        ? 'bg-emerald-950/70 border-emerald-500/45 text-emerald-300'
                        : bgPushState.serverConfigured
                        ? 'bg-[#1C1A13] border-[#D4AF37]/45 text-[#D4AF37]'
                        : 'bg-amber-950/70 border-amber-500/45 text-amber-300'
                    }`}
                  >
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-neutral-100">
                      {bgPushState.subscribed
                        ? 'إشعارات الخلفية مفعّلة على هذا الجهاز'
                        : bgPushState.serverConfigured
                        ? 'فعّل إشعارات الخلفية لاستلام الطلبات والموقع مسدود'
                        : 'إشعارات الخلفية بانتظار إضافة المفتاحين بالسيرفر'}
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      {bgPushState.subscribed
                        ? 'راح يوصلك إشعار فوري من السيرفر لكل طلب جديد حتى لو المتصفح مسدود.'
                        : bgPushState.serverConfigured
                        ? 'اضغط زر التفعيل مرة وحدة حتى توصلك إشعارات الطلبات الجديدة حتى والموبايل مقفول.'
                        : 'بعد إضافة مفتاحين الإشعارات بإعدادات استضافة الموقع راح يشتغل التفعيل فوراً.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {bgPushState.subscribed ? (
                    <>
                      <button
                        type="button"
                        disabled={bgPushBusy}
                        onClick={handleTestBackgroundPush}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold transition cursor-pointer flex items-center gap-1"
                      >
                        {bgPushBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
                        <span>تجربة إشعار حقيقي</span>
                      </button>
                      <button
                        type="button"
                        disabled={bgPushBusy}
                        onClick={handleDisableBackgroundPush}
                        className="px-3 py-1.5 rounded-xl bg-[#09090B] hover:bg-red-950/60 border border-neutral-700 text-neutral-300 hover:text-red-300 text-[11px] font-bold transition cursor-pointer"
                      >
                        إيقاف
                      </button>
                    </>
                  ) : bgPushState.serverConfigured ? (
                    <button
                      type="button"
                      disabled={bgPushBusy}
                      onClick={handleEnableBackgroundPush}
                      className="px-3.5 py-2 rounded-xl gold-gradient-bg text-black text-xs font-extrabold hover:brightness-110 disabled:opacity-50 transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                    >
                      {bgPushBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
                      <span>تفعيل إشعارات الخلفية</span>
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {/* Free Shipping Threshold Control Panel (By Order Price in IQD) */}
            <div className="bg-[#121218] border border-[#D4AF37]/40 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#D4AF37]/20">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/40 text-[#D4AF37]">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-extrabold text-neutral-100 flex items-center gap-2 flex-wrap">
                      <span>نظام التوصيل المجاني التلقائي حسب السعر النهائي للطلب</span>
                      {freeShippingConfig?.enabled ? (
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-bold">
                          مفعل حالياً 🟢 ({formatPrice(freeShippingConfig?.minOrderAmountIQD || 50000, 'IQD')})
                        </span>
                      ) : (
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#09090B] text-neutral-400 border border-[#D4AF37]/25 font-bold">
                          متوقف 🔴
                        </span>
                      )}
                    </h4>
                    <p className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                      حدد المبلغ (بالدينار العراقي) الذي إذا وصل إليه مجموع سلة الزبون أو تجاوزه يصبح التوصيل مجانياً تلقائياً ويظهر شريط التقدم بالسلة
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!onUpdateFreeShippingConfig) return;
                    const nextEnabled = !freeShippingConfig?.enabled;
                    const currentAmount = freeShippingConfig?.minOrderAmountIQD || 50000;
                    onUpdateFreeShippingConfig({
                      enabled: nextEnabled,
                      minOrderAmountIQD: currentAmount
                    });
                    showToast(
                      nextEnabled
                        ? `تم تفعيل التوصيل المجاني للطلبات بقيمة ${formatPrice(currentAmount, 'IQD')} فأكثر`
                        : 'تم إيقاف عرض التوصيل المجاني في السلة'
                    );
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 active:scale-95 ${
                    freeShippingConfig?.enabled
                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-300 hover:bg-emerald-100'
                      : 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37]/40 hover:border-[#D4AF37]'
                  }`}
                >
                  {freeShippingConfig?.enabled ? 'إيقاف العرض المؤقت' : 'تفعيل عرض التوصيل المجاني'}
                </button>
              </div>

              {freeShippingConfig?.enabled && (
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-neutral-300 font-semibold">
                    حدد السعر المطلوب (د.ع) لتفعيل التوصيل المجاني تلقائياً:
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[25000, 35000, 50000, 75000, 100000].map((amount) => {
                      const isSelected = (freeShippingConfig?.minOrderAmountIQD || 50000) === amount;
                      return (
                        <button
                          key={amount}
                          type="button"
                          onClick={() => {
                            if (!onUpdateFreeShippingConfig) return;
                            onUpdateFreeShippingConfig({
                              enabled: true,
                              minOrderAmountIQD: amount
                            });
                            showToast(`تم تحديد التوصيل المجاني للطلبات بقيمة ${formatPrice(amount, 'IQD')} أو أكثر!`);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 font-mono ${
                            isSelected
                              ? 'gold-gradient-bg text-black border-[#D4AF37] shadow-sm'
                              : 'bg-[#09090B] text-neutral-300 border-[#D4AF37]/30 hover:border-[#D4AF37]'
                          }`}
                        >
                          {formatPrice(amount, 'IQD')}
                        </button>
                      );
                    })}

                    {/* Custom Price Input in IQD */}
                    <div className="flex items-center gap-1.5 bg-[#09090B] border border-[#D4AF37]/40 rounded-xl px-3 py-1.5">
                      <span className="text-[11px] text-[#E8C96D] font-semibold">سعر مخصص:</span>
                      <input
                        type="number"
                        min={1000}
                        step={1000}
                        value={freeShippingConfig?.minOrderAmountIQD || 50000}
                        onChange={(e) => {
                          const val = Math.max(1000, Number(e.target.value) || 1000);
                          if (onUpdateFreeShippingConfig) {
                            onUpdateFreeShippingConfig({
                              enabled: true,
                              minOrderAmountIQD: val
                            });
                          }
                        }}
                        className="w-24 text-center bg-[#121218] border border-[#D4AF37]/40 focus:border-[#D4AF37] rounded-lg py-1 px-1.5 text-xs font-mono font-bold text-neutral-100 outline-none"
                      />
                      <span className="text-[11px] text-neutral-300 font-bold">د.ع</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            {/* Redesigned Responsive Orders Filter & Search Bar */}
            <div className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl p-4 space-y-3.5 shadow-sm">
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                {/* Search in orders */}
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    placeholder="ابحث برقم الطلب #LC... أو اسم الزبون أو رقم هاتفه..."
                    value={orderSearchTerm}
                    onChange={(e) => setOrderSearchTerm(e.target.value)}
                    className="w-full pr-9 pl-4 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-xs text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] transition-colors"
                  />
                  <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-2.5 pointer-events-none" />
                  {orderSearchTerm && (
                    <button
                      onClick={() => setOrderSearchTerm('')}
                      className="absolute left-3 top-2.5 text-neutral-400 hover:text-neutral-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="text-xs text-neutral-400 flex items-center justify-between md:justify-end gap-3">
                  <span>الطلبات المطابقة: <strong className="text-[#E8C96D] font-mono text-sm">{filteredOrders.length}</strong> من <span className="font-mono text-neutral-200">{orders.length}</span></span>
                </div>
              </div>

              {/* Status Filter Buttons - Wrapping & Horizontal Scroll */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#D4AF37]/20">
                <span className="text-xs font-semibold text-neutral-400 ml-2 hidden sm:inline">الحالة:</span>
                
                <button
                  type="button"
                  onClick={() => setOrderFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'all'
                      ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-[#E8C96D] border border-[#D4AF37]/25'
                  }`}
                >
                  <ShoppingBag className={`w-3 h-3 ${orderFilter === 'all' ? 'text-black' : 'text-[#D4AF37]'}`} />
                  <span>كافة الطلبات</span>
                  <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                    orderFilter === 'all' ? 'bg-black/15 text-black' : 'bg-[#121218] text-neutral-300'
                  }`}>
                    {orders.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderFilter('pending')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'pending'
                      ? 'bg-amber-100 text-amber-300 border border-amber-400 shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-amber-300 border border-[#D4AF37]/25'
                  }`}
                >
                  <Clock className="w-3 h-3 text-amber-600" />
                  <span>بانتظار الموافقة</span>
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-amber-950/60 text-amber-300 border border-amber-500/40 font-mono">
                    {pendingOrders.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderFilter('approved')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'approved'
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-400 shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-emerald-300 border border-[#D4AF37]/25'
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>تمت الموافقة</span>
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-mono">
                    {approvedOrders.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderFilter('delivered')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'delivered'
                      ? 'bg-sky-100 text-sky-900 border border-sky-400 shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-sky-700 border border-[#D4AF37]/25'
                  }`}
                >
                  <Check className="w-3 h-3 text-sky-600" />
                  <span>تم التسليم كاش</span>
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-sky-50 text-sky-700 border border-sky-200 font-mono">
                    {deliveredOrders.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderFilter('rejected')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'rejected'
                      ? 'bg-red-100 text-red-900 border border-red-400 shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-red-300 border border-[#D4AF37]/25'
                  }`}
                >
                  <XCircle className="w-3 h-3 text-red-500" />
                  <span>مرفوضة</span>
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-red-950/60 text-red-300 border border-red-500/40 font-mono">
                    {rejectedOrders.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setOrderFilter('returned')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    orderFilter === 'returned'
                      ? 'bg-orange-100 text-orange-950 border border-orange-400 shadow-sm'
                      : 'bg-[#09090B] text-neutral-300 hover:text-orange-300 border border-[#D4AF37]/25'
                  }`}
                >
                  <RotateCcw className="w-3 h-3 text-orange-400" />
                  <span>تم الإرجاع</span>
                  <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-orange-950/60 text-orange-300 border border-orange-500/40 font-mono">
                    {returnedOrders.length}
                  </span>
                </button>
              </div>
            </div>

            {/* Orders List */}
            {filteredOrders.length === 0 ? (
              <div className="py-16 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/35 rounded-2xl shadow-sm">
                <ShoppingBag className="w-12 h-12 text-[#D4AF37] mx-auto" />
                <h4 className="text-base font-bold text-neutral-100">لا توجد طلبات في هذا القسم</h4>
                <p className="text-xs text-neutral-400">
                  فور قيام أي زبون بالشراء والدفع كاش، سيظهر طلبه فوراً هنا بكل تفاصيل هاتفه وعنوانه لتتخذ قرار الموافقة عليه أو رفضه.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className={`bg-[#121218] rounded-2xl border p-5 sm:p-6 space-y-4 transition-all shadow-sm ${
                      ord.status === 'pending'
                        ? 'border-amber-300 shadow-[0_4px_20px_rgba(245,158,11,0.08)]'
                        : ord.status === 'approved'
                        ? 'border-emerald-300 shadow-[0_4px_20px_rgba(16,185,129,0.08)]'
                        : ord.status === 'delivered'
                        ? 'border-sky-300'
                        : ord.status === 'returned'
                        ? 'border-orange-400/60'
                        : 'border-neutral-800 opacity-90'
                    }`}
                  >
                    {/* Top Row: Order ID, Date, and Status Badge */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D4AF37]/20">
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-base font-bold text-[#E8C96D] dir-ltr">
                          {ord.orderNumber}
                        </span>
                        <span className="text-neutral-300">·</span>
                        <span className="text-xs text-neutral-400">{formatDateTime(ord.createdAt)}</span>
                      </div>

                      {/* Status Badges */}
                      <div>
                        {ord.status === 'pending' && (
                          <span className="px-3 py-1 text-xs font-bold text-amber-300 bg-amber-950/60 border border-amber-500/40 rounded-full flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>بانتظار موافقتك</span>
                          </span>
                        )}
                        {ord.status === 'approved' && (
                          <span className="px-3 py-1 text-xs font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 rounded-full flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>تمت الموافقة - جاهز للتوصيل (تم خصم المخزون)</span>
                          </span>
                        )}
                        {ord.status === 'delivered' && (
                          <span className="px-3 py-1 text-xs font-bold text-sky-700 bg-sky-50 border border-sky-200 rounded-full flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />
                            <span>تم التوصيل واستلام الكاش</span>
                          </span>
                        )}
                        {ord.status === 'rejected' && (
                          <span className={`px-3 py-1 text-xs font-bold rounded-full flex items-center gap-1.5 border ${
                            ord.stockDeducted === true
                              ? 'text-amber-300 bg-amber-950/60 border-amber-500/40'
                              : 'text-red-300 bg-red-950/60 border-red-500/40'
                          }`}>
                            <XCircle className={`w-3.5 h-3.5 ${ord.stockDeducted === true ? 'text-amber-400' : 'text-red-500'}`} />
                            <span>
                              {ord.stockDeducted === true
                                ? 'طلب مرفوض (الكمية بعدهي مو راجعة للمخزون)'
                                : 'طلب مرفوض (بانتظار التأكيد)'}
                            </span>
                          </span>
                        )}
                        {ord.status === 'returned' && (() => {
                          const notes = ord.adminNotes || '';
                          const notRestored =
                            notes.includes('لم تكن الكمية مخصومة') ||
                            notes.includes('تعذر حفظ') ||
                            notes.includes('غير موجود حالياً');
                          return (
                            <span
                              className={`px-3 py-1 text-xs font-bold rounded-full flex items-center gap-1.5 border ${
                                notRestored
                                  ? 'text-amber-300 bg-amber-950/60 border-amber-500/40'
                                  : 'text-orange-300 bg-orange-950/60 border-orange-500/40'
                              }`}
                            >
                              <RotateCcw className={`w-3.5 h-3.5 ${notRestored ? 'text-amber-400' : 'text-orange-400'}`} />
                              <span>
                                {notRestored
                                  ? 'تم الإرجاع (لم تُضف الكمية للمخزون بعد)'
                                  : 'تم الإرجاع (الكمية رجعت للمخزون ✓)'}
                              </span>
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Customer & Delivery Details */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      
                      {/* Customer contact */}
                      <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-neutral-400 font-semibold">اسم الزبون:</span>
                          <span className="font-bold text-neutral-100 text-sm">
                            {ord.customer?.name?.trim() || 'غير محدد'}
                          </span>
                        </div>
                        {ord.customer?.phone && (
                          <div className="flex items-center gap-2 text-neutral-300">
                            <Phone className="w-4 h-4 text-[#D4AF37]" />
                            <span>رقم هاتف الزبون:</span>
                            <a
                              href={`tel:${ord.customer.phone}`}
                              dir="ltr"
                              className="text-[#E8C96D] font-mono font-bold hover:underline"
                            >
                              {ord.customer.phone}
                            </a>
                          </div>
                        )}
                        <div className="text-[11px] text-neutral-400">
                          حساب الزبون: {ord.customer?.contact || ord.customer?.phone || 'غير محدد'}
                        </div>
                      </div>

                      {/* Delivery Address */}
                      <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2">
                        <div className="flex items-center gap-2 text-neutral-100 font-semibold">
                          <MapPin className="w-4 h-4 text-[#D4AF37]" />
                          <span>موقع وعنوان التوصيل:</span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-neutral-400 font-semibold">المحافظة:</span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs">
                            {ord.customer?.city?.trim() || 'غير محددة'}
                          </span>
                        </div>
                        <p className="text-neutral-300 text-xs leading-relaxed">
                          <span className="text-neutral-400 font-semibold">المنطقة والعنوان: </span>
                          {ord.customer?.address?.trim() || 'العنوان غير محدد'}
                        </p>
                        {ord.customer?.notes && (
                          <div className="text-[11px] text-amber-300 font-medium pt-1">
                            ملاحظة إضافية من الزبون: {ord.customer.notes}
                          </div>
                        )}
                        {ord.adminNotes && (
                          <div className="text-[11px] text-red-300 font-semibold pt-1 border-t border-[#D4AF37]/15">
                            ملاحظة الإدارة / سبب الرفض أو الإرجاع: {ord.adminNotes}
                          </div>
                        )}
                      </div>

                    </div>

                    {/* Items Purchased List */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-neutral-200">المنتجات في الطلب:</span>
                        {onUpdateOrderPricing && (ord.status === 'pending' || ord.status === 'rejected') && (
                          <span className="text-[11px] text-[#E8C96D]/90 flex items-center gap-1">
                            <Edit3 className="w-3 h-3" />
                            <span>يمكنك تعديل سعر أي منتج بالزيادة أو النقصان قبل الموافقة على الطلب</span>
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {(ord.items || []).map((item, idx) => {
                          const canAdjustPrices = Boolean(onUpdateOrderPricing) && (ord.status === 'pending' || ord.status === 'rejected');
                          const draftKey = `${ord.id}::${idx}`;
                          const hasDraftVal = Object.prototype.hasOwnProperty.call(orderItemPriceDrafts, draftKey);
                          const savedUnitPrice = Math.max(0, Math.round(toIQD(item?.product?.priceUSD ?? 0)));
                          const effectiveUnitPrice = getOrderItemEffectiveUnitPrice(ord, idx, item);
                          const qty = item?.quantity || 1;
                          const effectiveLineTotal = effectiveUnitPrice * qty;
                          const catalogMatch = products.find((p) => p.id === item?.product?.id);
                          const catalogUnitPrice = catalogMatch ? Math.max(0, Math.round(toIQD(catalogMatch.priceUSD))) : null;
                          const isCustomAdjusted = catalogUnitPrice !== null && effectiveUnitPrice !== catalogUnitPrice;
                          const isDirtyItem = hasDraftVal && effectiveUnitPrice !== savedUnitPrice;

                          return (
                            <div
                              key={`${item?.product?.id || idx}-${item?.selectedOption || ''}`}
                              className={`p-3 rounded-xl bg-[#09090B] border space-y-2.5 transition-colors ${
                                isDirtyItem
                                  ? 'border-amber-400/70 bg-amber-950/10'
                                  : isCustomAdjusted
                                  ? 'border-[#D4AF37]/55'
                                  : 'border-[#D4AF37]/25'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <img
                                    src={item?.selectedOptionImage || item?.product?.image || '/icon.svg'}
                                    alt={item?.product?.name || 'منتج'}
                                    referrerPolicy="no-referrer"
                                    className="w-10 h-10 object-contain rounded-md border border-[#D4AF37]/30 bg-[#121218] shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-neutral-100 text-xs sm:text-sm">{item?.product?.name || 'منتج'}</span>
                                      {isCustomAdjusted && catalogUnitPrice !== null && (
                                        <span
                                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                            effectiveUnitPrice < catalogUnitPrice
                                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                                              : 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                                          }`}
                                        >
                                          {effectiveUnitPrice < catalogUnitPrice ? 'سعر مخفّض' : 'سعر مضاف'}
                                        </span>
                                      )}
                                    </div>
                                    {item?.selectedOption && (
                                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1C1A13] border border-[#D4AF37]/60 text-[11px] font-extrabold text-[#E8C96D] shadow-2xs">
                                        <span>{item.selectedOptionLabel || item.product?.customOptionLabel || 'الخانة المحددة'}:</span>
                                        <span className="text-neutral-100 underline">{item.selectedOption}</span>
                                      </div>
                                    )}
                                    <div className="flex items-center gap-2 text-[11px] text-neutral-400 mt-1 flex-wrap">
                                      <span>الكمية المطلوبة: <strong className="text-neutral-100 font-mono">{qty}</strong></span>
                                      <span>·</span>
                                      <span>سعر القطعة: <strong className="text-neutral-200 font-mono">{effectiveUnitPrice.toLocaleString('ar-IQ')} د.ع</strong></span>
                                    </div>
                                  </div>
                                </div>
                                <div className="text-left shrink-0">
                                  <span className="font-bold text-[#E8C96D] tabular-nums block font-mono">
                                    {effectiveLineTotal.toLocaleString('ar-IQ')} د.ع
                                  </span>
                                  {isCustomAdjusted && catalogUnitPrice !== null && (
                                    <span className="text-[10px] text-neutral-500 line-through font-mono block">
                                      {(catalogUnitPrice * qty).toLocaleString('ar-IQ')} د.ع
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Admin Inline Price Control Bar for Pending / Re-openable Orders */}
                              {canAdjustPrices && (
                                <div className="pt-2 border-t border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] text-neutral-400 font-semibold">تعديل سعر القطعة:</span>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => stepOrderItemDraftPrice(ord, idx, item, -1000)}
                                      disabled={effectiveUnitPrice <= 0}
                                      className="h-7 px-2 rounded-lg bg-[#181820] hover:bg-red-950/60 border border-[#D4AF37]/30 hover:border-red-500/50 text-red-300 disabled:opacity-35 font-mono text-[11px] font-bold flex items-center gap-0.5 transition-colors cursor-pointer"
                                      title="تنقيص 1,000 د.ع من سعر القطعة"
                                    >
                                      <Minus className="w-3 h-3" />
                                      <span>1,000</span>
                                    </button>

                                    <div className="relative flex items-center">
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        dir="ltr"
                                        value={hasDraftVal ? orderItemPriceDrafts[draftKey] : String(savedUnitPrice)}
                                        onChange={(e) => setOrderItemDraftPrice(ord.id, idx, e.target.value)}
                                        className="w-24 h-7 px-2 text-center font-mono text-xs font-bold bg-[#121218] text-[#E8C96D] border border-[#D4AF37]/45 rounded-lg outline-none focus:border-[#D4AF37]"
                                        aria-label={`سعر القطعة لـ ${item?.product?.name || 'المنتج'}`}
                                      />
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => stepOrderItemDraftPrice(ord, idx, item, 1000)}
                                      className="h-7 px-2 rounded-lg bg-[#181820] hover:bg-emerald-950/60 border border-[#D4AF37]/30 hover:border-emerald-500/50 text-emerald-300 font-mono text-[11px] font-bold flex items-center gap-0.5 transition-colors cursor-pointer"
                                      title="زيادة 1,000 د.ع على سعر القطعة"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>1,000</span>
                                    </button>

                                    {catalogUnitPrice !== null && effectiveUnitPrice !== catalogUnitPrice && (
                                      <button
                                        type="button"
                                        onClick={() => setOrderItemDraftPrice(ord.id, idx, String(catalogUnitPrice))}
                                        className="h-7 px-2 rounded-lg bg-[#181820] hover:bg-[#242430] border border-neutral-700 text-neutral-300 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                        title={`إرجاع لسعر المتجر الأصلي (${catalogUnitPrice.toLocaleString('ar-IQ')} د.ع)`}
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>الأصلي</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Footer Row: Total Cash to Collect & Action Buttons (Approve / Reject) */}
                    {(() => {
                      const hasUnsavedChanges = hasUnsavedOrderPriceChanges(ord);
                      const effectiveOrder = hasUnsavedChanges ? buildOrderWithEffectivePrices(ord) : ord;
                      const displayedSubtotal = Math.max(
                        0,
                        Math.round(
                          hasUnsavedChanges
                            ? effectiveOrder.totalUSD
                            : getOrderProductsSubtotalIQD(ord)
                        )
                      );
                      const displayedIsFreeShipping = effectiveOrder.isFreeShipping || effectiveOrder.shippingUSD === 0;
                      const isSavingThisOrder = savingOrderPriceId === ord.id;

                      return (
                        <div className="pt-3 border-t border-[#D4AF37]/25 flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-xs text-neutral-300 font-semibold">
                              {hasUnsavedChanges ? 'سعر المنتجات بعد التعديل:' : 'سعر المنتجات:'}
                            </span>
                            <span className={`text-lg font-bold tabular-nums font-mono ${hasUnsavedChanges ? 'text-amber-300' : 'gold-gradient-text'}`}>
                              {displayedSubtotal.toLocaleString('ar-IQ')} د.ع
                            </span>
                            {displayedIsFreeShipping ? (
                              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-500/40">
                                + توصيل مجاني 🎉
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/40 font-mono">
                                + 5,000 د.ع توصيل
                              </span>
                            )}
                          </div>

                          {/* Primary Owner Actions */}
                          <div className="flex flex-wrap items-center gap-2">
                            {hasUnsavedChanges && onUpdateOrderPricing && (
                              <>
                                <button
                                  type="button"
                                  disabled={isSavingThisOrder}
                                  onClick={() => handleSaveOrderPriceAdjustments(ord)}
                                  className="px-3.5 py-2 text-xs font-bold text-black gold-gradient-bg hover:brightness-110 disabled:opacity-60 rounded-lg shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                                >
                                  {isSavingThisOrder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                  <span>حفظ السعر المعدل</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingThisOrder}
                                  onClick={() => clearOrderPriceDrafts(ord.id)}
                                  className="px-3 py-2 text-xs font-bold text-neutral-300 hover:text-white bg-[#181820] hover:bg-[#242430] border border-neutral-700 rounded-lg transition-all cursor-pointer"
                                >
                                  إلغاء التعديل
                                </button>
                              </>
                            )}

                            {ord.status === 'pending' && (
                              <>
                                <button
                                  disabled={isSavingThisOrder}
                                  onClick={() => handleApproveOrderWithPriceSync(ord)}
                                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>{hasUnsavedChanges ? 'حفظ السعر والموافقة على الطلب' : 'موافقة على الطلب'}</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setOrderToReject(ord);
                                    setRejectReason('الزبون ألغى الطلب أو تعذر التواصل معه');
                                    setCustomRejectReason('');
                                  }}
                                  className="px-3.5 py-2 text-xs font-bold text-red-300 hover:text-white bg-red-950/60 hover:bg-red-600 border border-red-500/40 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                >
                                  <XCircle className="w-4 h-4" />
                                  <span>رفض الطلب</span>
                                </button>
                              </>
                            )}

                            {ord.status === 'approved' && (
                              <>
                                <button
                                  onClick={() => onUpdateOrderStatus(ord.id, 'delivered')}
                                  className="px-4 py-2 text-xs font-bold text-black gold-gradient-bg hover:brightness-110 rounded-lg shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                                >
                                  <Banknote className="w-4 h-4 fill-black" />
                                  <span>تم التوصيل واستلام الكاش من الزبون</span>
                                </button>

                                {/* Rejection button in approved state when customer refuses delivery (keeps stock deducted until physically returned) */}
                                <button
                                  onClick={() => {
                                    setOrderToReject(ord);
                                    setRejectReason('الزبون لم يستلم الطلب عند وصول المندوب');
                                    setCustomRejectReason('');
                                  }}
                                  className="px-3.5 py-2 text-xs font-bold text-red-300 hover:text-white bg-red-950/60 hover:bg-red-600 border border-red-500/40 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                  title="نقل الطلب لقسم المرفوضة بدون إرجاع الكمية للمخزون حتى تضغط تم الإرجاع"
                                >
                                  <XCircle className="w-4 h-4" />
                                  <span>رفض الطلب (لم يستلم الزبون)</span>
                                </button>
                              </>
                            )}

                            {ord.status === 'rejected' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onRestoreReturnedOrderStock) {
                                      onRestoreReturnedOrderStock(ord.id);
                                    } else {
                                      onUpdateOrderStatus(ord.id, 'returned', 'تم الإرجاع من شركة التوصيل — رجعت الكمية للمخزون');
                                    }
                                  }}
                                  className="px-4 py-2 text-xs font-bold text-black bg-orange-400 hover:bg-orange-300 border border-orange-300 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-sm"
                                  title="نقل الطلب إلى قسم تم الإرجاع وإرجاع الكمية إلى المخزون"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>تم الإرجاع</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateOrderStatus(ord.id, 'delivered');
                                  }}
                                  className="px-3 py-2 text-xs font-bold text-sky-200 hover:text-white bg-sky-950/60 hover:bg-sky-600 border border-sky-500/40 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
                                  title="في حال عاد المندوب وسلّم الطلب للزبون واستلم المبلغ"
                                >
                                  <Banknote className="w-3.5 h-3.5" />
                                  <span>تم التوصيل كاش</span>
                                </button>

                                <button
                                  disabled={isSavingThisOrder}
                                  onClick={async () => {
                                    await handleApproveOrderWithPriceSync(ord);
                                    showToast(`تم إعادة تفعيل الطلب #${ord.orderNumber} والموافقة عليه`);
                                  }}
                                  className="px-3 py-2 text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-600 disabled:opacity-60 border border-emerald-500/40 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>{hasUnsavedChanges ? 'حفظ السعر وإعادة الموافقة' : 'إعادة فتح والموافقة'}</span>
                                </button>
                              </>
                            )}

                            {ord.status === 'returned' && (
                              <>
                                {onRestoreReturnedOrderStock && (
                                  <button
                                    type="button"
                                    onClick={() => onRestoreReturnedOrderStock(ord.id, true)}
                                    className="px-3 py-2 text-xs font-bold text-black bg-orange-400 hover:bg-orange-300 border border-orange-300 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                    title="إضافة قطع هذا الطلب إلى المخزون يدوياً الآن"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>
                                      {ord.adminNotes?.includes('لم تكن الكمية مخصومة') ||
                                      ord.adminNotes?.includes('تعذر حفظ')
                                        ? 'إرجاع الكمية للمخزون الآن'
                                        : 'إعادة إضافة للمخزون'}
                                    </span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateOrderStatus(ord.id, 'delivered');
                                  }}
                                  className="px-3 py-2 text-xs font-bold text-sky-200 hover:text-white bg-sky-950/60 hover:bg-sky-600 border border-sky-500/40 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
                                  title="في حال تم إعادة إرسال الطلب وتسليمه واستلام المبلغ"
                                >
                                  <Banknote className="w-3.5 h-3.5" />
                                  <span>تم التوصيل كاش</span>
                                </button>

                                <button
                                  disabled={isSavingThisOrder}
                                  onClick={async () => {
                                    await handleApproveOrderWithPriceSync(ord);
                                    showToast(`تم إعادة تفعيل الطلب #${ord.orderNumber} وخصم الكمية مجدداً`);
                                  }}
                                  className="px-3 py-2 text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-600 disabled:opacity-60 border border-emerald-500/40 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>إعادة فتح والموافقة</span>
                                </button>
                              </>
                            )}

                            <button
                              onClick={() => handleSendOrderWhatsApp(effectiveOrder)}
                              className="px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 border border-emerald-500 rounded-lg flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                              title="إرسال رسالة تفاصيل الطلب وتأكيده للزبون عبر الواتساب"
                            >
                              <MessageCircle className="w-4 h-4 text-white" />
                              <span>إرسال واتساب للزبون</span>
                            </button>

                            <button
                              onClick={() => setWaybillOrder(effectiveOrder)}
                              className="px-3 py-2 text-xs font-bold text-[#E8C96D] bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                              title="عرض وطباعة بوليصة التوصيل للمندوب"
                            >
                              <Printer className="w-4 h-4 text-[#D4AF37]" />
                              <span>طباعة بوليصة للمندوب</span>
                            </button>

                            <button
                              onClick={() => onDeleteOrder(ord.id)}
                              className="p-2 text-neutral-400 hover:text-red-500 transition-colors cursor-pointer"
                              title="حذف سجل الطلب"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                  </div>
                ))}
              </div>
            )}

          </div>
        )}

        {/* ================= TAB: DELIVERED ORDERS & PROFIT ANALYTICS ================= */}
        {activeTab === 'delivered' && (
          <div key="tab-delivered" className="space-y-6 animate-mac-tab text-right">
            
            {/* Hero Profit Summary Banner (Pearl White & Emerald/Gold Accents) */}
            <div className="relative overflow-hidden rounded-3xl bg-[#121218] border-2 border-emerald-300 p-5 sm:p-7 shadow-sm">
              <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
                <div className="space-y-2 text-right">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 text-xs font-bold shadow-xs">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>خزينة أرباح الطلبات المستلمة (كاش فعلي)</span>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-black text-neutral-100">
                    صافي الأرباح وتكلفة المنتجات المستلمة
                  </h2>
                  <p className="text-xs text-neutral-400 max-w-xl leading-relaxed">
                    يُحسب صافي الربح بطرح تكلفة شراء المنتجات (الفلوس الدافعها) من إجمالي مبيعات المنتجات المستلمة نقداً (بدون أجور التوصيل).
                  </p>
                </div>

                {/* Big Profit Counter Display */}
                <div className="w-full lg:w-auto flex flex-col gap-2.5 shrink-0">
                  <div className="p-4 sm:p-5 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-center space-y-1 shadow-xs">
                    <span className="text-xs text-emerald-300 font-bold block">صافي الربح (بعد خصم التكلفة والتوصيل):</span>
                    <div className={`text-3xl sm:text-4xl font-black font-mono tracking-tight tabular-nums ${
                      totalDeliveredNetProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'
                    }`}>
                      {formatPrice(totalDeliveredNetProfitIQD, 'IQD')}
                    </div>
                    <div className="text-[11px] text-neutral-400 font-medium">
                      من إجمالي <strong className="text-neutral-100 font-mono">{deliveredOrdersList.length}</strong> طلب مكتمل
                    </div>
                  </div>

                  {onClearDeliveredProfits && (
                    <button
                      type="button"
                      disabled={(deliveredOrdersList.length === 0 && returnedOrders.length === 0) || isClearingProfits}
                      onClick={() => setIsClearProfitsModalOpen(true)}
                      className="w-full px-4 py-2.5 rounded-xl bg-red-950/60 hover:bg-red-600 text-red-200 hover:text-white border border-red-500/45 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                      title={
                        deliveredOrdersList.length === 0 && returnedOrders.length === 0
                          ? 'لا توجد طلبات مكتملة أو راجعة للتصفية'
                          : 'حفظ الأرباح في سجل الأرباح وتصفير الطلبات المكتملة والراجعة فقط'
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {deliveredOrdersList.length === 0 && returnedOrders.length > 0
                          ? `تصفير الطلبات الراجعة (${returnedOrders.length})`
                          : 'تصفية الأرباح والطلبات'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('profitHistory')}
                    className="w-full px-4 py-2 rounded-xl bg-[#09090B] hover:bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/35 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>عرض سجل الأرباح ({profitSettlements.length})</span>
                  </button>
                </div>
              </div>

              {/* Financial Breakdown: Sales vs Cost Paid vs Net Profit */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-5 pt-5 border-t border-[#D4AF37]/25">
                <div className="p-4 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-neutral-400 block font-semibold">إجمالي المبيعات (بدون التوصيل)</span>
                    <div className="text-xl font-black text-[#E8C96D] font-mono">
                      {formatPrice(totalDeliveredRevenueIQD, 'IQD')}
                    </div>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/45 flex items-center justify-center text-[#D4AF37] shrink-0">
                    <Banknote className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#09090B] border border-amber-500/35 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-amber-300 block font-semibold">تكلفة المنتجات (الفلوس الدافعها)</span>
                    <div className="text-xl font-black text-amber-200 font-mono">
                      {formatPrice(totalDeliveredCostIQD, 'IQD')}
                    </div>
                    {totalInventoryCostIQD > 0 && (
                      <span className="text-[10px] text-neutral-400 block font-medium">
                        رأس مال المخزن المتوفر: <strong className="text-amber-300 font-mono">{formatPrice(totalInventoryCostIQD, 'IQD')}</strong>
                      </span>
                    )}
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                    <Tag className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#09090B] border border-emerald-500/40 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-emerald-300 block font-semibold">صافي الربح الفعلي</span>
                    <div className={`text-xl font-black font-mono ${
                      totalDeliveredNetProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'
                    }`}>
                      {formatPrice(totalDeliveredNetProfitIQD, 'IQD')}
                    </div>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                </div>
              </div>

              {totalDeliveredMissingCostItems > 0 && (
                <div id="missing-cost-panel" className="mt-3 rounded-xl bg-amber-950/40 border border-amber-500/40 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowMissingCostList((prev) => !prev)}
                    className="w-full p-3 text-right text-[11px] text-amber-200 flex items-center justify-between gap-2 hover:bg-amber-900/30 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">
                        ملاحظة: توجد <strong className="font-mono text-amber-100">{totalDeliveredMissingCostItems}</strong> قطعة مباعة (ضمن{' '}
                        <strong className="font-mono text-amber-100">{missingCostEntries.length}</strong>{' '}
                        {missingCostEntries.length === 1 ? 'منتج' : 'منتجات'}) غير محدد لها سعر شراء — اضغط هنا لعرضها وتحديد سعر الشراء مباشرة.
                      </span>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-100 font-bold text-[10px]">
                      <span>{showMissingCostList ? 'إخفاء القائمة' : 'عرض المنتجات'}</span>
                      {showMissingCostList ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {showMissingCostList && (
                    <div className="border-t border-amber-500/30 bg-[#09090B]/90 p-3 space-y-2.5">
                      {missingCostEntries.map((entry) => {
                        const isSaving = savingQuickCostKey === entry.key;
                        const draftVal = quickCostDrafts[entry.key] ?? '';
                        return (
                          <div
                            key={entry.key}
                            className="p-3 rounded-xl bg-[#121218] border border-amber-500/30 flex flex-col sm:flex-row sm:items-center gap-3"
                          >
                            <div className="flex items-start gap-2.5 flex-1 min-w-0">
                              <img
                                src={getOptimizedImageUrl(entry.image, 96, 75)}
                                alt={entry.productName}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 object-contain rounded-lg bg-[#09090B] p-0.5 border border-[#D4AF37]/30 shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="text-xs font-bold text-neutral-100 break-words">
                                  {entry.productName}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
                                  <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-200 font-bold">
                                    المباع: {entry.totalQty} {entry.totalQty === 1 ? 'قطعة' : 'قطع'}
                                  </span>
                                  {entry.unitSellPriceIQD > 0 && (
                                    <span className="text-neutral-300 font-mono">
                                      سعر البيع: {formatPrice(entry.unitSellPriceIQD, 'IQD')}
                                    </span>
                                  )}
                                  {entry.catalogProduct ? (
                                    <span className="text-emerald-300 font-semibold">
                                      موجود في المتجر بدون سعر شراء
                                    </span>
                                  ) : (
                                    <span className="text-amber-300 font-semibold">
                                      محذوف أو تغيّر اسمه/معرّفه (يُحفظ للطلب)
                                    </span>
                                  )}
                                </div>
                                {entry.orderNumbers.length > 0 && (
                                  <div className="text-[10px] text-neutral-400 flex flex-wrap items-center gap-1">
                                    <span>الطلبات:</span>
                                    {entry.orderNumbers.map((num) => (
                                      <button
                                        key={num}
                                        type="button"
                                        onClick={() => setDeliveredSearchTerm(num)}
                                        className="font-mono text-[#E8C96D] hover:underline cursor-pointer dir-ltr"
                                      >
                                        {num}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                placeholder="سعر الشراء"
                                value={draftVal}
                                onChange={(e) =>
                                  setQuickCostDrafts((prev) => ({
                                    ...prev,
                                    [entry.key]: e.target.value
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveQuickMissingCost(entry);
                                  }
                                }}
                                className="w-28 px-2.5 py-1.5 rounded-lg bg-[#09090B] border border-amber-500/40 text-xs text-neutral-100 placeholder-neutral-500 font-mono outline-none focus:border-[#D4AF37]"
                              />
                              <button
                                type="button"
                                disabled={isSaving || (!entry.catalogProduct && !onUpdateDeliveredItemCost)}
                                onClick={() => handleSaveQuickMissingCost(entry)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold transition cursor-pointer flex items-center gap-1"
                              >
                                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                <span>حفظ</span>
                              </button>
                              {entry.catalogProduct && (
                                <button
                                  type="button"
                                  onClick={() => openEditProductModal(entry.catalogProduct!)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#1C1A13] hover:bg-[#2A261A] border border-[#D4AF37]/40 text-[#E8C96D] text-[11px] font-bold transition cursor-pointer flex items-center gap-1"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>تعديل المنتج</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* KPI Mini Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-4">
                <div className="p-4 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-neutral-400 block font-semibold">عدد الطلبات المستلمة</span>
                    <div className="text-xl font-black text-neutral-100 font-mono">{deliveredOrdersList.length} طلب</div>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-600 shrink-0">
                    <Check className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-neutral-400 block font-semibold">إجمالي القطع المباعة</span>
                    <div className="text-xl font-black text-[#E8C96D] font-mono">{totalDeliveredItemsCount} قطعة</div>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/45 flex items-center justify-center text-[#D4AF37] shrink-0">
                    <Package className="w-5 h-5" />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 flex items-center justify-between shadow-xs">
                  <div className="space-y-1">
                    <span className="text-xs text-neutral-400 block font-semibold">متوسط قيمة الطلب</span>
                    <div className="text-xl font-black text-emerald-300 font-mono">{formatPrice(avgDeliveredOrderIQD, 'IQD')}</div>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-600 shrink-0">
                    <Banknote className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </div>

            {/* Confirmation Modal: Clear Monthly Profits & Delivered Orders (rendered via Portal on document.body) */}
            {isClearProfitsModalOpen && typeof document !== 'undefined' && createPortal(
              <div
                className="fixed inset-0 z-[200] bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
                onClick={() => {
                  if (!isClearingProfits) setIsClearProfitsModalOpen(false);
                }}
              >
                <div
                  className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#121218] border-2 border-red-500/50 rounded-2xl p-5 sm:p-6 space-y-4 text-right shadow-2xl my-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-xl bg-red-950/70 border border-red-500/45 flex items-center justify-center text-red-400 shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-black text-neutral-100">
                        تصفية وترحيل الأرباح إلى السجل
                      </h3>
                      <p className="text-xs text-neutral-400 leading-relaxed">
                        {deliveredOrdersList.length > 0
                          ? 'راح تنحفظ كل أرباح هذا الشهر والمنتجات المباعة بتاريخ التصفير داخل «سجل الأرباح»، وتتصفر فقط الطلبات المكتملة والراجعة.'
                          : 'ماكو طلبات مكتملة حالياً — راح تتصفر فقط الطلبات الراجعة بدون تغيير بالأرباح أو المخزون.'}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">الطلبات المكتملة التي ستُرحّل وتُصفّر:</span>
                      <strong className="text-[#E8C96D] font-mono">{deliveredOrdersList.length} طلب</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-400">الطلبات الراجعة التي ستُصفّر:</span>
                      <strong className="text-orange-300 font-mono">{returnedOrders.length} طلب</strong>
                    </div>
                    {deliveredOrdersList.length > 0 && (
                      <>
                        <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                          <span className="text-neutral-400">إجمالي القطع المباعة التي ستُرحّل:</span>
                          <strong className="text-[#E8C96D] font-mono">{totalDeliveredItemsCount} قطعة</strong>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-neutral-400">إجمالي المبيعات:</span>
                          <strong className="text-[#E8C96D] font-mono">{formatPrice(totalDeliveredRevenueIQD, 'IQD')}</strong>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-neutral-400">تكلفة المنتجات:</span>
                          <strong className="text-amber-200 font-mono">{formatPrice(totalDeliveredCostIQD, 'IQD')}</strong>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-neutral-400">صافي الربح:</span>
                          <strong className="text-emerald-300 font-mono">{formatPrice(totalDeliveredNetProfitIQD, 'IQD')}</strong>
                        </div>
                      </>
                    )}
                  </div>

                  {deliveredOrdersList.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-neutral-300 block">
                        ملاحظة التصفية (اختياري)
                      </label>
                      <input
                        type="text"
                        value={clearProfitsNote}
                        onChange={(e) => setClearProfitsNote(e.target.value)}
                        maxLength={250}
                        placeholder="مثال: أرباح شهر كانون الأول 2026"
                        className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] text-xs text-neutral-100 placeholder-neutral-400 outline-none"
                      />
                    </div>
                  )}

                  <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-[11px] text-emerald-200 leading-relaxed">
                    اطمئن: تتصفر فقط الطلبات المكتملة والراجعة (والأرباح والمنتجات المباعة تنحفظ بتاريخ التصفير داخل «سجل الأرباح»). الطلبات الموافق عليها والمرفوضة وقيد الانتظار تبقى بمكانها والمخزون ما يتغيّر.
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isClearingProfits}
                      onClick={() => setIsClearProfitsModalOpen(false)}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#09090B] hover:bg-[#1C1A13] border border-[#D4AF37]/35 text-neutral-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={isClearingProfits}
                      onClick={async () => {
                        if (
                          !onClearDeliveredProfits ||
                          isClearingProfits ||
                          (deliveredOrdersList.length === 0 && returnedOrders.length === 0)
                        ) {
                          return;
                        }
                        setIsClearingProfits(true);
                        try {
                          const deliveredIds = deliveredOrdersList.map((o) => o.id).filter(Boolean);
                          const returnedIds = returnedOrders.map((o) => o.id).filter(Boolean);
                          const idsToClear = Array.from(new Set([...deliveredIds, ...returnedIds]));

                          if (deliveredOrdersList.length === 0) {
                            await onClearDeliveredProfits(undefined, idsToClear);
                            setClearProfitsNote('');
                            setDeliveredSearchTerm('');
                            setIsClearProfitsModalOpen(false);
                            return;
                          }

                          const now = new Date();
                          const nowMs = now.getTime();
                          const sortedDates = deliveredOrdersList
                            .map((o) => o.createdAt || '')
                            .filter(Boolean)
                            .sort();
                          const periodStart = sortedDates[0] || now.toISOString();
                          const periodEnd = sortedDates[sortedDates.length - 1] || now.toISOString();

                          const productsMap = new Map<string, ProfitSettlementProductSummary>();
                          deliveredOrdersList.forEach((ord) => {
                            (ord.items || []).forEach((it) => {
                              const name = String(it?.product?.name || 'منتج غير معروف').trim();
                              const optionLabel = String(it?.selectedOption || it?.selectedSize || '').trim();
                              const qty = Math.max(1, Number(it?.quantity) || 1);
                              const unitSellIQD = Math.max(0, toIQD(it?.product?.priceUSD ?? 0));
                              const unitCostIQD = Math.max(0, getOrderItemUnitCost(it));
                              const lineRevenue = Math.round(unitSellIQD * qty);
                              const lineCost = Math.round(unitCostIQD * qty);
                              const lineProfit = lineRevenue - lineCost;
                              const key = `${name.toLowerCase()}||${optionLabel.toLowerCase()}`;
                              const existing = productsMap.get(key);
                              if (existing) {
                                existing.quantity += qty;
                                existing.revenueIQD += lineRevenue;
                                existing.costIQD += lineCost;
                                existing.netProfitIQD += lineProfit;
                              } else {
                                productsMap.set(key, {
                                  name,
                                  ...(optionLabel ? { optionLabel } : {}),
                                  quantity: qty,
                                  revenueIQD: lineRevenue,
                                  costIQD: lineCost,
                                  netProfitIQD: lineProfit
                                });
                              }
                            });
                          });
                          const productsSnapshot: ProfitSettlementProductSummary[] = Array.from(productsMap.values())
                            .sort((a, b) => (b.quantity - a.quantity) || (b.revenueIQD - a.revenueIQD))
                            .slice(0, 100);

                          const ordersSnapshot: ProfitSettlementOrderSummary[] = deliveredOrdersList
                            .slice(0, 100)
                            .map((ord) => {
                              const fin = getOrderFinancials(ord);
                              const rev = getOrderProductsSubtotalIQD(ord);
                              const itemsCnt = (ord.items || []).reduce(
                                (sum, it) => sum + Math.max(1, Number(it?.quantity) || 1),
                                0
                              );
                              const itemsSummary = (ord.items || [])
                                .map((it) => {
                                  const nm = String(it?.product?.name || 'منتج').trim();
                                  const opt = String(it?.selectedOption || it?.selectedSize || '').trim();
                                  const q = Math.max(1, Number(it?.quantity) || 1);
                                  return `${nm}${opt ? ` (${opt})` : ''} × ${q}`;
                                })
                                .join('، ')
                                .slice(0, 300);
                              return {
                                orderNumber: String(ord.orderNumber || ''),
                                customerName: String(ord.customer?.name || 'زبون'),
                                city: String(ord.customer?.city || ''),
                                revenueIQD: Math.round(rev),
                                costIQD: Math.round(fin.costTotal),
                                netProfitIQD: Math.round(rev - fin.costTotal),
                                itemsCount: itemsCnt,
                                ...(itemsSummary ? { itemsSummary } : {}),
                                createdAt: String(ord.createdAt || now.toISOString())
                              };
                            });

                          const settlement: ProfitSettlement = {
                            id: `stl-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
                            settledAt: now.toISOString(),
                            settledAtMs: nowMs,
                            periodStart,
                            periodEnd,
                            ordersCount: deliveredOrdersList.length,
                            itemsCount: totalDeliveredItemsCount,
                            revenueIQD: Math.round(totalDeliveredRevenueIQD),
                            costIQD: Math.round(totalDeliveredCostIQD),
                            netProfitIQD: Math.round(totalDeliveredNetProfitIQD),
                            settledBy: currentStaffSession?.name || 'المدير',
                            ...(clearProfitsNote.trim() ? { note: clearProfitsNote.trim() } : {}),
                            ordersSnapshot,
                            productsSnapshot
                          };

                          await onClearDeliveredProfits(settlement, idsToClear);
                          setProfitSettlements((prev) => [
                            settlement,
                            ...prev.filter((s) => s && s.id !== settlement.id)
                          ]);
                          setHasLoadedProfitHistory(true);
                          setClearProfitsNote('');
                          setDeliveredSearchTerm('');
                          setIsClearProfitsModalOpen(false);
                        } finally {
                          setIsClearingProfits(false);
                        }
                      }}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isClearingProfits ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جاري الحفظ والتصفية...</span>
                        </>
                      ) : (
                        <>
                          <History className="w-3.5 h-3.5" />
                          <span>حفظ وتصفية الآن</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )}

            {/* Filter & Search Bar for Delivered Orders */}
            <div className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl p-4 space-y-3.5 shadow-sm">
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                {/* Search input */}
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    placeholder="ابحث برقم الطلب المستلم، اسم الزبون، هاتفه، أو المدينة..."
                    value={deliveredSearchTerm}
                    onChange={(e) => setDeliveredSearchTerm(e.target.value)}
                    className="w-full pr-9 pl-4 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-xs text-neutral-100 placeholder-neutral-400 outline-none focus:border-emerald-500 transition-colors"
                  />
                  <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-2.5 pointer-events-none" />
                  {deliveredSearchTerm && (
                    <button
                      onClick={() => setDeliveredSearchTerm('')}
                      className="absolute left-3 top-2.5 text-neutral-400 hover:text-neutral-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Sort Order Selector */}
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-neutral-300 font-semibold">ترتيب حسب:</span>
                  <select
                    value={deliveredSortOrder}
                    onChange={(e) => setDeliveredSortOrder(e.target.value as any)}
                    className="bg-[#09090B] border border-[#D4AF37]/35 rounded-xl px-3 py-2 text-xs text-neutral-100 font-semibold outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="newest" className="bg-[#121218] text-neutral-100">الأحدث استلاماً</option>
                    <option value="oldest" className="bg-[#121218] text-neutral-100">الأقدم استلاماً</option>
                    <option value="highest-price" className="bg-[#121218] text-neutral-100">الأعلى ربحاً وسعراً</option>
                  </select>

                  <button
                    onClick={() => window.print()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#09090B] hover:bg-emerald-950/60 border border-[#D4AF37]/40 text-xs font-bold text-neutral-300 hover:text-emerald-300 transition-all cursor-pointer shadow-xs"
                    title="طباعة تقرير المبيعات والأرباح"
                  >
                    <Printer className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="hidden sm:inline">طباعة التقرير</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Delivered Orders List Cards */}
            {filteredDeliveredOrders.length === 0 ? (
              <div className="py-16 text-center space-y-4 bg-[#121218] border border-[#D4AF37]/35 rounded-3xl p-6 shadow-sm">
                <div className="w-16 h-16 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-600 shadow-xs">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="text-lg font-bold text-neutral-100">لا توجد طلبات مستلمة بعد</h4>
                <p className="text-xs sm:text-sm text-neutral-400 max-w-md mx-auto leading-relaxed">
                  عند وصول طلب جديد وتوصيله للزبون واستلام ثمنه، قم بتحويل حالة الطلب في قسم "إدارة طلبات الزبائن" إلى <strong className="text-emerald-300">"تم التوصيل واستلام الكاش"</strong> لتظهر جميع أرباحه وتفاصيله هنا تلقائياً.
                </p>
                <button
                  onClick={() => setActiveTab('orders')}
                  className="px-5 py-2.5 rounded-xl gold-gradient-bg text-black font-bold text-xs hover:brightness-110 transition shadow-md cursor-pointer"
                >
                  الانتقال لإدارة الطلبات
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredDeliveredOrders.map((ord) => {
                  const itemsCount = (ord.items || []).reduce((s, it) => s + (it?.quantity || 1), 0);
                  const fin = getOrderFinancials(ord);
                  return (
                    <div
                      key={ord.id}
                      className="bg-[#121218] rounded-2xl border border-emerald-500/40 p-5 sm:p-6 space-y-4 shadow-sm hover:border-emerald-400 transition-all"
                    >
                      {/* Top Bar: Order ID, Delivered Badge & Cash Amount */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D4AF37]/20">
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-base font-bold text-[#E8C96D] dir-ltr">
                            {ord.orderNumber}
                          </span>
                          <span className="text-neutral-300">·</span>
                          <span className="text-xs text-neutral-400">{formatDateTime(ord.createdAt)}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 text-xs font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 rounded-full flex items-center gap-1.5 shadow-xs">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>تم الاستلام وتحصيل الكاش بنجاح</span>
                          </span>
                        </div>
                      </div>

                      {/* Customer Info & Financial Cash Box */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                        
                        {/* Customer contact card */}
                        <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2">
                          <span className="text-neutral-400 block font-semibold text-[11px]">بيانات المشتري:</span>
                          <div className="font-bold text-neutral-100 text-sm">{ord.customer?.name || 'الزبون'}</div>
                          {ord.customer?.phone && (
                            <div className="flex items-center gap-2 text-neutral-300">
                              <Phone className="w-4 h-4 text-[#D4AF37]" />
                              <span>الهاتف:</span>
                              <a
                                href={`tel:${ord.customer.phone}`}
                                dir="ltr"
                                className="text-[#E8C96D] font-mono font-bold hover:underline"
                              >
                                {ord.customer.phone}
                              </a>
                            </div>
                          )}
                        </div>

                        {/* Delivery address */}
                        <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-1.5">
                          <span className="text-neutral-400 block font-semibold text-[11px]">عنوان الاستلام والتوصيل:</span>
                          <div className="flex items-center gap-1.5 text-neutral-100 font-semibold">
                            <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                            <span>المحافظة: {ord.customer?.city || 'غير محدد'}</span>
                          </div>
                          <div className="text-neutral-400 text-[11px] leading-relaxed">
                            العنوان التفصيلي: {ord.customer?.address || 'غير محدد'}
                          </div>
                        </div>

                        {/* Financial profit box */}
                        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex flex-col justify-between space-y-1.5">
                          <span className="text-emerald-300 text-[11px] font-bold block">صافي الربح من الطلب:</span>
                          <div className={`text-2xl font-black font-mono tracking-tight ${
                            fin.netProfit >= 0 ? 'text-emerald-300' : 'text-red-400'
                          }`}>
                            {formatPrice(fin.netProfit, 'IQD')}
                          </div>
                          <div className="text-[11px] text-neutral-300 space-y-0.5 pt-1 border-t border-emerald-500/25">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-neutral-400">مبيعات المنتجات:</span>
                              <span className="font-mono font-bold text-[#E8C96D]">{formatPrice(fin.revenueTotal, 'IQD')}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-neutral-400">تكلفة المنتجات:</span>
                              <span className="font-mono font-bold text-amber-300 text-left">
                                {fin.hasAnyCost ? formatPrice(fin.costTotal, 'IQD') : 'غير محددة'}
                                {fin.hasAnyCost && fin.missingCostItems > 0 && (
                                  <span className="block text-[9px] text-amber-400 font-sans font-semibold">
                                    ناقص {fin.missingCostItems} بدون تكلفة
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="text-[10px] text-neutral-400">
                            {ord.isFreeShipping || ord.shippingUSD === 0
                              ? `توصيل مجاني · (${itemsCount} قطع)`
                              : `بدون احتساب 5,000 د.ع توصيل (${itemsCount} قطع)`}
                          </div>
                        </div>

                      </div>

                      {/* Items Purchased in this delivered order */}
                      <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2">
                        <span className="text-neutral-300 text-xs font-semibold block">
                          المنتجات المستلمة في هذا الطلب:
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {(ord.items || []).map((item, idx) => {
                            const itemUnitCost = getOrderItemUnitCost(item);
                            const itemCatalogMatch = getCatalogMatchForItem(item);
                            return (
                              <div
                                key={idx}
                                className="p-2 bg-[#121218] rounded-lg border border-[#D4AF37]/25 flex items-center gap-2.5"
                              >
                                <img
                                  src={item?.selectedOptionImage || item.product?.image || '/icon.svg'}
                                  alt={item.product?.name}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 object-contain rounded bg-[#09090B] p-0.5 border border-[#D4AF37]/30 shrink-0"
                                />
                                <div className="min-w-0 flex-1 text-right">
                                  <div className="text-xs font-bold text-neutral-100 flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate">{item.product?.name}</span>
                                  </div>
                                  {item?.selectedOption && (
                                    <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1C1A13] border border-[#D4AF37]/50 text-[10px] font-extrabold text-[#E8C96D]">
                                      <span>{item.selectedOptionLabel || item.product?.customOptionLabel || 'الخانة'}:</span>
                                      <span className="text-neutral-100">{item.selectedOption}</span>
                                    </div>
                                  )}
                                  <div className="flex flex-wrap items-center gap-2 text-[11px] mt-1">
                                    <span className="text-[#E8C96D] font-mono font-bold">
                                      {item.quantity} × {formatPrice(item.product?.priceUSD, 'IQD')}
                                    </span>
                                    {itemUnitCost > 0 ? (
                                      <span className="text-[10px] text-emerald-300 font-mono">
                                        التكلفة: {formatPrice(itemUnitCost, 'IQD')}
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (itemCatalogMatch) {
                                            openEditProductModal(itemCatalogMatch);
                                          } else {
                                            setShowMissingCostList(true);
                                            setTimeout(() => {
                                              document.getElementById('missing-cost-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            }, 60);
                                          }
                                        }}
                                        className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-300 hover:bg-amber-900/50 text-[10px] font-bold cursor-pointer transition"
                                      >
                                        بدون سعر شراء
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="pt-2 border-t border-[#D4AF37]/20 flex items-center justify-between text-xs">
                        <span className="text-neutral-400 text-[11px]">
                          طريقة الدفع: الدفع نقداً عند استلام الشحنة
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSendOrderWhatsApp(ord)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition cursor-pointer text-[11px] flex items-center gap-1.5 shadow-sm"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-white" />
                            <span>مراسلة واتساب</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateOrderStatus(ord.id, 'approved');
                              showToast(`تم إعادة الطلب #${ord.orderNumber} إلى قائمة الطلبات المعتمدة`);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#09090B] hover:bg-[#1C1C24] text-neutral-300 hover:text-neutral-100 border border-[#D4AF37]/30 transition cursor-pointer text-[11px]"
                            title="إعادة تعيين الحالة إذا حدثأ"
                          >
                            إلغاء وضع الاستلام
                          </button>
                        </div>
                      </div>

                    </div>
                  );
                })}
              </div>
            )}

          </div>
        )}

        {/* ================= TAB: MONTHLY PROFIT SETTLEMENTS ARCHIVE ================= */}
        {activeTab === 'profitHistory' && (() => {
          const allArchivedNetProfit = profitSettlements.reduce((sum, s) => sum + (Number(s?.netProfitIQD) || 0), 0);
          const allArchivedRevenue = profitSettlements.reduce((sum, s) => sum + (Number(s?.revenueIQD) || 0), 0);
          const allArchivedCost = profitSettlements.reduce((sum, s) => sum + (Number(s?.costIQD) || 0), 0);
          const allArchivedOrders = profitSettlements.reduce((sum, s) => sum + (Number(s?.ordersCount) || 0), 0);
          const allArchivedItems = profitSettlements.reduce((sum, s) => sum + (Number(s?.itemsCount) || 0), 0);

          const formatHistoryDate = (iso: string | undefined) => {
            if (!iso) return '—';
            try {
              const d = new Date(iso);
              if (isNaN(d.getTime())) return String(iso);
              return d.toLocaleDateString('ar-IQ', {
                numberingSystem: 'latn',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              } as Intl.DateTimeFormatOptions);
            } catch {
              return String(iso);
            }
          };

          const formatHistoryShortDate = (iso: string | undefined) => {
            if (!iso) return '—';
            try {
              const d = new Date(iso);
              if (isNaN(d.getTime())) return String(iso);
              return d.toLocaleDateString('ar-IQ', {
                numberingSystem: 'latn',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
              } as Intl.DateTimeFormatOptions);
            } catch {
              return String(iso);
            }
          };

          const formatEN = (val: number) => `${Math.round(Number(val) || 0).toLocaleString('en-US')} د.ع`;

          return (
            <div key="tab-profit-history" className="space-y-5 animate-mac-tab text-right">
              {/* Summary Header Banner */}
              <div className="rounded-3xl bg-[#121218] border border-[#D4AF37]/40 p-5 sm:p-6 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/40 text-xs font-bold">
                      <History className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>أرشيف محفوظ دائماً</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black text-neutral-100">
                      سجل الأرباح والتصفيات الشهرية
                    </h2>
                    <p className="text-xs text-neutral-400 leading-relaxed max-w-xl">
                      كل مرة تصفر بيها خانة الأرباح ينحفظ هنا سجل ثابت بتاريخ التصفير مع تفاصيل المبيعات والتكلفة وصافي الربح وقائمة المنتجات المباعة والطلبات.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isLoadingProfitHistory}
                    onClick={() => loadProfitSettlements(true)}
                    className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 text-[#D4AF37] ${isLoadingProfitHistory ? 'animate-spin' : ''}`} />
                    <span>تحديث السجل</span>
                  </button>
                </div>

                {/* All-time archived totals */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#D4AF37]/20">
                  <div className="p-3.5 rounded-xl bg-[#09090B] border border-emerald-500/35 space-y-1">
                    <span className="text-[11px] text-emerald-300 font-semibold block">مجموع الأرباح المؤرشفة</span>
                    <div className={`text-lg font-black font-mono ${allArchivedNetProfit >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                      {formatEN(allArchivedNetProfit)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 space-y-1">
                    <span className="text-[11px] text-neutral-400 font-semibold block">إجمالي المبيعات</span>
                    <div className="text-lg font-black text-[#E8C96D] font-mono">
                      {formatEN(allArchivedRevenue)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#09090B] border border-amber-500/35 space-y-1">
                    <span className="text-[11px] text-amber-300 font-semibold block">إجمالي التكلفة</span>
                    <div className="text-lg font-black text-amber-200 font-mono">
                      {formatEN(allArchivedCost)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 space-y-1">
                    <span className="text-[11px] text-neutral-400 font-semibold block">الطلبات / القطع المباعة</span>
                    <div className="text-lg font-black text-neutral-100 font-mono">
                      {allArchivedOrders} طلب · {allArchivedItems} قطعة
                    </div>
                  </div>
                </div>
              </div>

              {/* Loading / Empty / List */}
              {isLoadingProfitHistory && profitSettlements.length === 0 ? (
                <div className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-10 text-center space-y-2">
                  <Loader2 className="w-7 h-7 animate-spin text-[#D4AF37] mx-auto" />
                  <p className="text-xs text-neutral-400">جاري تحميل سجل الأرباح...</p>
                </div>
              ) : profitSettlements.length === 0 ? (
                <div className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-10 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-[#1C1A13] border border-[#D4AF37]/35 flex items-center justify-center mx-auto text-[#D4AF37]">
                    <History className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-black text-neutral-100">لا توجد تصفيات مسجلة بعد</h3>
                  <p className="text-xs text-neutral-400 max-w-md mx-auto leading-relaxed">
                    من تضغط «تصفية الأرباح والطلبات» بخانة الطلبات المستلمة والأرباح، راح ينحفظ التقرير الكامل هنا تلقائياً بتاريخ التصفير.
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {profitSettlements.map((stl) => {
                    const isExpanded = Boolean(expandedSettlementIds[stl.id]);
                    const snapshot = Array.isArray(stl.ordersSnapshot) ? stl.ordersSnapshot : [];
                    const productsSnapshot = Array.isArray(stl.productsSnapshot) ? stl.productsSnapshot : [];
                    const hasDetails = productsSnapshot.length > 0 || snapshot.length > 0;
                    const activeSection: 'products' | 'orders' =
                      expandedSettlementTab[stl.id] || (productsSnapshot.length > 0 ? 'products' : 'orders');
                    return (
                      <div
                        key={stl.id}
                        className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl overflow-hidden shadow-sm"
                      >
                        <div className="p-4 sm:p-5 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D] text-xs font-extrabold">
                                  <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                                  <span>تاريخ التصفير: {formatHistoryDate(stl.settledAt)}</span>
                                </span>
                                {stl.settledBy && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#09090B] border border-[#D4AF37]/25 text-[10px] text-neutral-300 font-bold">
                                    بواسطة: {stl.settledBy}
                                  </span>
                                )}
                              </div>

                              <div className="text-[11px] text-neutral-400 flex items-center gap-2 flex-wrap">
                                <span>
                                  الفترة: {formatHistoryShortDate(stl.periodStart)} إلى {formatHistoryShortDate(stl.periodEnd)}
                                </span>
                                <span>•</span>
                                <span className="font-mono text-neutral-200 font-bold">{stl.ordersCount} طلب</span>
                                <span>•</span>
                                <span className="font-mono text-neutral-200 font-bold">{stl.itemsCount} قطعة</span>
                              </div>

                              {stl.note && (
                                <p className="text-xs text-[#E8C96D] font-semibold bg-[#09090B] border border-[#D4AF37]/20 rounded-lg px-2.5 py-1.5 inline-block">
                                  {stl.note}
                                </p>
                              )}
                            </div>

                            <div className="px-4 py-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-center shrink-0">
                              <span className="text-[10px] text-emerald-300 font-bold block">صافي الربح</span>
                              <div className={`text-xl font-black font-mono ${stl.netProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                                {formatEN(stl.netProfitIQD)}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3 border-t border-[#D4AF37]/15 text-xs">
                            <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/20 flex items-center justify-between">
                              <span className="text-neutral-400">المبيعات:</span>
                              <strong className="text-[#E8C96D] font-mono">{formatEN(stl.revenueIQD)}</strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-[#09090B] border border-amber-500/25 flex items-center justify-between">
                              <span className="text-amber-300">التكلفة:</span>
                              <strong className="text-amber-200 font-mono">{formatEN(stl.costIQD)}</strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-[#09090B] border border-emerald-500/25 flex items-center justify-between col-span-2 sm:col-span-1">
                              <span className="text-emerald-300">الصافي:</span>
                              <strong className={`font-mono ${stl.netProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                                {formatEN(stl.netProfitIQD)}
                              </strong>
                            </div>
                          </div>

                          {hasDetails && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSettlementIds((prev) => ({ ...prev, [stl.id]: !prev[stl.id] }))
                              }
                              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] hover:bg-[#1C1A13] border border-[#D4AF37]/30 text-neutral-200 text-xs font-bold transition-colors cursor-pointer"
                            >
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
                              <span>
                                {isExpanded
                                  ? 'إخفاء المنتجات والطلبات'
                                  : `عرض المنتجات والطلبات (${productsSnapshot.length > 0 ? `${productsSnapshot.length} صنف · ` : ''}${snapshot.length} طلب)`}
                              </span>
                            </button>
                          )}
                        </div>

                        {isExpanded && hasDetails && (
                          <div className="border-t border-[#D4AF37]/25 bg-[#09090B] p-3 sm:p-4 space-y-3">
                            {/* Inner Switcher: Sold Products vs Orders */}
                            <div className="flex items-center gap-2 flex-wrap">
                              {productsSnapshot.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSettlementTab((prev) => ({ ...prev, [stl.id]: 'products' }))
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                                    activeSection === 'products'
                                      ? 'gold-gradient-bg text-black border-[#D4AF37]'
                                      : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/25 hover:border-[#D4AF37]/50'
                                  }`}
                                >
                                  <Package className="w-3.5 h-3.5" />
                                  <span>المنتجات المباعة ({productsSnapshot.length})</span>
                                </button>
                              )}
                              {snapshot.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSettlementTab((prev) => ({ ...prev, [stl.id]: 'orders' }))
                                  }
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                                    activeSection === 'orders'
                                      ? 'gold-gradient-bg text-black border-[#D4AF37]'
                                      : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/25 hover:border-[#D4AF37]/50'
                                  }`}
                                >
                                  <ShoppingBag className="w-3.5 h-3.5" />
                                  <span>الطلبات ({snapshot.length})</span>
                                </button>
                              )}
                            </div>

                            {activeSection === 'products' && productsSnapshot.length > 0 && (
                              <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs min-w-[520px]">
                                  <thead>
                                    <tr className="text-neutral-400 border-b border-[#D4AF37]/20">
                                      <th className="py-2 px-2 font-bold">المنتج</th>
                                      <th className="py-2 px-2 font-bold">النوع / الخيار</th>
                                      <th className="py-2 px-2 font-bold">الكمية المباعة</th>
                                      <th className="py-2 px-2 font-bold">المبيعات</th>
                                      <th className="py-2 px-2 font-bold">التكلفة</th>
                                      <th className="py-2 px-2 font-bold">صافي الربح</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {productsSnapshot.map((prod, idx) => (
                                      <tr key={`${stl.id}-prod-${idx}`} className="border-b border-[#D4AF37]/10 last:border-b-0">
                                        <td className="py-2 px-2 text-neutral-100 font-bold">{prod.name}</td>
                                        <td className="py-2 px-2 text-[#E8C96D] text-[11px]">{prod.optionLabel || '—'}</td>
                                        <td className="py-2 px-2 font-mono text-neutral-100 font-bold">{prod.quantity} قطعة</td>
                                        <td className="py-2 px-2 font-mono text-neutral-200">{formatEN(prod.revenueIQD)}</td>
                                        <td className="py-2 px-2 font-mono text-amber-200">{formatEN(prod.costIQD)}</td>
                                        <td className={`py-2 px-2 font-mono font-bold ${prod.netProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                                          {formatEN(prod.netProfitIQD)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {activeSection === 'orders' && snapshot.length > 0 && (
                              <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs min-w-[680px]">
                                  <thead>
                                    <tr className="text-neutral-400 border-b border-[#D4AF37]/20">
                                      <th className="py-2 px-2 font-bold">رقم الطلب</th>
                                      <th className="py-2 px-2 font-bold">الزبون</th>
                                      <th className="py-2 px-2 font-bold">المحافظة</th>
                                      <th className="py-2 px-2 font-bold">المنتجات المباعة</th>
                                      <th className="py-2 px-2 font-bold">المبيعات</th>
                                      <th className="py-2 px-2 font-bold">التكلفة</th>
                                      <th className="py-2 px-2 font-bold">الربح</th>
                                      <th className="py-2 px-2 font-bold">التاريخ</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {snapshot.map((row, idx) => (
                                      <tr key={`${stl.id}-${idx}`} className="border-b border-[#D4AF37]/10 last:border-b-0">
                                        <td className="py-2 px-2 font-mono text-[#E8C96D] font-bold">{row.orderNumber}</td>
                                        <td className="py-2 px-2 text-neutral-100 font-semibold">{row.customerName}</td>
                                        <td className="py-2 px-2 text-neutral-400">{row.city || '—'}</td>
                                        <td className="py-2 px-2 text-neutral-300 text-[11px] max-w-[220px]">{row.itemsSummary || '—'}</td>
                                        <td className="py-2 px-2 font-mono text-neutral-200">{formatEN(row.revenueIQD)}</td>
                                        <td className="py-2 px-2 font-mono text-amber-200">{formatEN(row.costIQD)}</td>
                                        <td className={`py-2 px-2 font-mono font-bold ${row.netProfitIQD >= 0 ? 'text-emerald-300' : 'text-red-400'}`}>
                                          {formatEN(row.netProfitIQD)}
                                        </td>
                                        <td className="py-2 px-2 font-mono text-neutral-400">{formatHistoryShortDate(row.createdAt)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                {stl.ordersCount > snapshot.length && (
                                  <p className="text-[10.5px] text-neutral-400 pt-2 text-center">
                                    تم حفظ تفاصيل أحدث {snapshot.length} طلب من أصل {stl.ordersCount} طلب داخل هذا السجل، والإجمالي محسوب للكل.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= TAB 2: PRODUCTS LIST & INVENTORY EDIT ================= */}
        {activeTab === 'products' && (
          <div key="tab-products" className="space-y-4 animate-mac-tab">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-neutral-100">المنتجات والمخزون المتوفر في متجرك</h3>
                <p className="text-xs text-neutral-400">يمكنك تعديل الأسعار، زيادة أو تقليل كمية المخزون المتوفرة، أو حذف أي منتج فوراً</p>
              </div>

              <button
                onClick={() => setActiveTab('add')}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-black gold-gradient-bg rounded-lg hover:brightness-110 shadow-md cursor-pointer"
              >
                <Plus className="w-4 h-4 fill-black" />
                <span>إضافة منتج جديد</span>
              </button>
            </div>

            {/* Out-of-stock quick jump banner */}
            {totalOutOfStockAlerts > 0 && (
              <div className="bg-red-950/40 border border-red-500/40 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs">
                  <div className="w-8 h-8 rounded-lg bg-red-950/70 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                    <EyeOff className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-red-200">
                      {outOfStockProducts.length > 0 && partialOutOfStockProducts.length > 0
                        ? `يوجد ${outOfStockProducts.length} منتج نفذ بالكامل و ${partialOutOfStockProducts.length} منتج نفذت منه ألوان أو خيارات`
                        : outOfStockProducts.length > 0
                        ? `يوجد ${outOfStockProducts.length} ${outOfStockProducts.length === 1 ? 'منتج نفذ مخزونه بالكامل' : 'منتجات نفذ مخزونها بالكامل'} (مخفي عن الزبائن تلقائياً)`
                        : `يوجد ${partialOutOfStockProducts.length} ${partialOutOfStockProducts.length === 1 ? 'منتج نفذت منه ألوان أو خيارات' : 'منتجات نفذت منها ألوان أو خيارات'} (باقي الألوان معروضة للزبائن)`}
                    </p>
                    <p className="text-[11px] text-red-300/80">
                      المنتجات المنتهية كلياً مخفية عن الزبائن، والمنتجات ذات النقص الجزئي تبقى معروضة للخيارات المتوفرة وتظهر كلها في خانة نفاذ ونقص المخزون لإعادة تعبئتها.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('outofstock')}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold whitespace-nowrap cursor-pointer shrink-0 transition-colors"
                >
                  عرض وإعادة تعبئة ({totalOutOfStockAlerts})
                </button>
              </div>
            )}

            {/* ImageKit CDN Status & One-Click Migration Banner */}
            {imageKitStatus === 'ready' ? (
              <div className="bg-[#121218] border border-emerald-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start sm:items-center gap-2.5 text-right">
                  <div className="w-9 h-9 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5 flex-wrap">
                      <span>ImageKit مفعّل ويعمل بجودة عالية</span>
                      <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                    </p>
                    <p className="text-[11px] text-neutral-400">
                      {productsWithEmbeddedImages.length > 0
                        ? `يوجد ${productsWithEmbeddedImages.length} منتج لازالت صوره محفوظة داخل قاعدة البيانات — يمكنك نقلها إلى ImageKit بكبسة واحدة.`
                        : 'جميع صور المتجر مرفوعة بروابط سريعة وخفيفة على ImageKit بدون استهلاك مساحة قاعدة البيانات.'}
                    </p>
                    {!adminBearerToken && !isOwnerGoogleConnected && (
                      <p className="text-[11px] text-amber-300 mt-1">
                        {firebaseAuthEmail
                          ? `الحساب المتصل حالياً (${firebaseAuthEmail}) ليس حساب المالك — اضغط لتبديل الحساب.`
                          : 'قبل النقل، اربط حساب جوجل الخاص بمالك المتجر بضغطة واحدة.'}
                      </p>
                    )}
                    {isOwnerGoogleConnected && (
                      <p className="text-[11px] text-emerald-400/90 mt-1">
                        تم التحقق من حساب المالك: {firebaseAuthEmail}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  {!adminBearerToken && !isOwnerGoogleConnected && (
                    <button
                      type="button"
                      disabled={isConnectingGoogleOwner || isMigratingImages}
                      onClick={handleConnectOwnerGoogle}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black text-xs font-extrabold whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isConnectingGoogleOwner ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري فتح جوجل...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{firebaseAuthEmail ? 'تبديل إلى حساب المالك' : 'ربط حساب جوجل للمالك'}</span>
                        </>
                      )}
                    </button>
                  )}
                  {productsWithEmbeddedImages.length > 0 && (
                    <button
                      type="button"
                      disabled={isMigratingImages || isConnectingGoogleOwner}
                      onClick={handleMigrateExistingImagesToImageKit}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isMigratingImages ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>
                            جاري النقل ({migrationProgress?.done || 0}/{migrationProgress?.total || productsWithEmbeddedImages.length})
                          </span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5" />
                          <span>نقل الصور الحالية إلى ImageKit</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            ) : imageKitStatus === 'checking' ? (
              <div className="bg-[#121218] border border-neutral-700/60 rounded-2xl p-3 flex items-center gap-2.5 text-xs text-neutral-300">
                <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37] shrink-0" />
                <span>جاري التحقق من اتصال ImageKit...</span>
              </div>
            ) : (
              <div className="bg-[#121218] border border-amber-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start sm:items-center gap-2.5 text-right">
                  <div className="w-9 h-9 rounded-xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-amber-300">
                      {imageKitStatus === 'not_configured'
                        ? 'ImageKit غير مفعّل في هذا الخادم حالياً'
                        : 'تعذر الوصول إلى خدمة ImageKit من هذا الرابط'}
                    </p>
                    <p className="text-[11px] text-neutral-400">
                      {imageKitStatus === 'not_configured'
                        ? `يوجد ${productsWithEmbeddedImages.length} منتج بصور محفوظة داخلياً. تأكد من حفظ مفاتيح ImageKit ثم أعد الفحص.`
                        : 'تأكد من فتح المتجر من رابط التطبيق الرسمي أو نشر آخر تحديث ثم اضغط إعادة الفحص.'}
                      {imageKitDiag ? ` (${imageKitDiag})` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => checkImageKitStatus()}
                  className="px-3.5 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 text-xs font-bold whitespace-nowrap cursor-pointer shrink-0 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة الفحص</span>
                </button>
              </div>
            )}

            {/* Admin Product Search Bar (Always right at top of Products tab) */}
            {inStockProducts.length > 0 && (() => {
              const q = productSearchTerm.trim().toLowerCase();
              const matchedCount = q
                ? inStockProducts.filter((p) => {
                    if (!p) return false;
                    return (
                      (p.name || '').toLowerCase().includes(q) ||
                      (p.categoryLabel || '').toLowerCase().includes(q) ||
                      (p.shortDesc || '').toLowerCase().includes(q) ||
                      (p.description || '').toLowerCase().includes(q)
                    );
                  }).length
                : inStockProducts.length;

              return (
                <div className="bg-[#121218] border border-[#D4AF37]/40 rounded-2xl p-3 sm:p-3.5 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={productSearchTerm}
                      onChange={(e) => setProductSearchTerm(e.target.value)}
                      placeholder="ابحث عن منتج متوفر بالاسم أو القسم أو المواصفات..."
                      className="w-full pr-9 pl-8 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 outline-none text-base sm:text-xs text-right transition-colors"
                    />
                    {productSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setProductSearchTerm('')}
                        aria-label="مسح البحث"
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-100 p-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 text-[11px] font-bold text-[#E8C96D] shrink-0 px-1">
                    <span>
                      {q
                        ? `نتائج البحث: ${matchedCount} من أصل ${inStockProducts.length} منتج متوفر`
                        : `إجمالي المعروضة: ${inStockProducts.length} منتج`}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Dedicated Marquee Strip Management Box */}
            {inStockProducts.length > 0 && (
              <div className="bg-[#121218] border border-[#D4AF37]/40 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#D4AF37]/20">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-[#1C1A13] text-[#D4AF37] border border-[#D4AF37]/35">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-neutral-100">
                        إدارة شريط صور المنتجات المتحرك (بالصفحة الرئيسية)
                      </h4>
                      <p className="text-[11px] text-neutral-400">
                        حدد المنتجات المتوفرة التي تريد ظهور صورها في المستطيل المتحرك أسفل قسم الترحيب
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {(() => {
                      const count = inStockProducts.filter((p) => p.isFeaturedInStrip).length;
                      if (count < 6) {
                        return (
                          <span className="text-xs font-bold text-amber-300 bg-amber-950/60 border border-amber-500/40 px-3 py-1 rounded-lg">
                            🟡 غير نشط بالرئيسية (المحدد: {count}/6 - يلزم {6 - count} إضافية)
                          </span>
                        );
                      }
                      return (
                        <span className="text-xs font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 px-3 py-1 rounded-lg">
                          🟢 نشط ويعمل بالرئيسية ({count}/10 منتجات)
                        </span>
                      );
                    })()}
                  </div>
                </div>

                {/* Horizontal checklist of available products */}
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 pt-1 max-h-48 overflow-y-auto">
                  {inStockProducts.map((p) => {
                    const isSelected = Boolean(p.isFeaturedInStrip);
                    const currentCount = inStockProducts.filter((item) => item.isFeaturedInStrip).length;

                    return (
                      <div
                        key={`strip-manage-${p.id}`}
                        onClick={() => {
                          if (!isSelected && currentCount >= 10) {
                            showToast('الحد الأقصى للشريط المتحرك هو 10 منتجات فقط. يرجى إلغاء منتج قبل إضافة غيره.');
                            return;
                          }

                          const nextSelected = !isSelected;
                          onUpdateProduct({
                            ...p,
                            isFeaturedInStrip: nextSelected
                          });

                          const nextCount = nextSelected ? currentCount + 1 : currentCount - 1;
                          if (nextSelected) {
                            if (nextCount < 6) {
                              showToast(`تمت الإضافة! (المحدد: ${nextCount}/6 - يلزم ${6 - nextCount} لتفعيل الشريط بالرئيسية)`);
                            } else {
                              showToast(`🎉 الشريط نشط الآن في الصفحة الرئيسية (${nextCount}/10 منتجات)`);
                            }
                          } else {
                            if (nextCount < 6) {
                              showToast(`تمت الإزالة. الشريط متوقف حالياً لأن المحدد (${nextCount}/6) أقل من 6.`);
                            } else {
                              showToast(`تمت إزالة "${p.name}" من الشريط المتحرك`);
                            }
                          }
                        }}
                        className={`p-2 rounded-xl border transition-all cursor-pointer flex flex-col items-center text-center gap-1.5 ${
                          isSelected
                            ? 'bg-[#1C1A13] border-[#D4AF37] shadow-[0_0_12px_rgba(212,175,55,0.2)]'
                            : 'bg-[#09090B] border-[#D4AF37]/25 opacity-75 hover:opacity-100 hover:border-[#D4AF37]/50'
                        }`}
                      >
                        <div className="relative w-12 h-12 bg-[#121218] rounded-lg overflow-hidden border border-[#D4AF37]/30 p-1 flex items-center justify-center">
                          <img src={p.image} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                          <span className={`absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                            isSelected ? 'bg-[#D4AF37] text-black' : 'bg-[#22222C] text-neutral-400'
                          }`}>
                            {isSelected ? '✓' : ''}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-neutral-100 truncate w-full">
                          {p.name}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(() => {
              const q = productSearchTerm.trim().toLowerCase();
              const filteredAdminProducts = q
                ? inStockProducts.filter((p) => {
                    if (!p) return false;
                    return (
                      (p.name || '').toLowerCase().includes(q) ||
                      (p.categoryLabel || '').toLowerCase().includes(q) ||
                      (p.shortDesc || '').toLowerCase().includes(q) ||
                      (p.description || '').toLowerCase().includes(q)
                    );
                  })
                : inStockProducts;

              const outOfStockMatchesCount = q
                ? outOfStockProducts.filter((p) => {
                    if (!p) return false;
                    return (
                      (p.name || '').toLowerCase().includes(q) ||
                      (p.categoryLabel || '').toLowerCase().includes(q) ||
                      (p.shortDesc || '').toLowerCase().includes(q) ||
                      (p.description || '').toLowerCase().includes(q)
                    );
                  }).length
                : 0;

              if (inStockProducts.length === 0) {
                if (outOfStockProducts.length > 0) {
                  return (
                    <div className="py-16 text-center space-y-3 bg-[#121218] border border-red-500/40 rounded-2xl shadow-sm">
                      <EyeOff className="w-12 h-12 text-red-400 mx-auto" />
                      <h4 className="text-base font-bold text-neutral-100">
                        جميع منتجات المتجر نفذ مخزونها حالياً ({outOfStockProducts.length} منتج)
                      </h4>
                      <p className="text-xs text-neutral-400 max-w-md mx-auto">
                        المنتجات التي وصلت إلى الصفر مخفية تلقائياً عن الزبائن، ويمكنك إعادة إضافة الكمية لأي منها لتظهر مجدداً.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('outofstock')}
                        className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-xl shadow-sm cursor-pointer"
                      >
                        الانتقال لخانة المنتجات التي نفذ مخزونها ({outOfStockProducts.length})
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="py-16 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/35 rounded-2xl shadow-sm">
                    <Package className="w-12 h-12 text-[#D4AF37] mx-auto" />
                    <h4 className="text-base font-bold text-neutral-100">لا توجد أي منتجات معروضة بعد</h4>
                    <p className="text-xs text-neutral-400">
                      انقر على زر "إضافة منتج جديد" لعرض أول سلعة تبيعها في متجر LC مع تحديد الكمية المتوفرة بالمخزون
                    </p>
                  </div>
                );
              }

              if (filteredAdminProducts.length === 0) {
                return (
                  <div className="py-12 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/35 rounded-2xl shadow-sm">
                    <Search className="w-10 h-10 text-[#D4AF37] mx-auto" />
                    <h4 className="text-sm font-bold text-neutral-100">لا توجد منتجات متوفرة مطابقة لبحثك "{productSearchTerm}"</h4>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setProductSearchTerm('')}
                        className="px-4 py-2 text-xs font-bold text-black gold-gradient-bg rounded-lg cursor-pointer"
                      >
                        عرض جميع المنتجات المتوفرة ({inStockProducts.length})
                      </button>
                      {outOfStockMatchesCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setOutOfStockSearchTerm(productSearchTerm);
                            setActiveTab('outofstock');
                          }}
                          className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
                        >
                          تم العثور على {outOfStockMatchesCount} في خانة نفذ مخزونها ←
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const visibleAdminProducts = filteredAdminProducts.slice(0, adminVisibleProductsCount);

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {visibleAdminProducts.map((p) => {
                  const imageCount = p.images?.length || 1;
                  const currentStock = getTotalProductStock(p);
                  const isOut = currentStock <= 0;

                  return (
                    <div
                      key={p.id}
                      className="perf-card p-4 bg-[#121218] border border-[#D4AF37]/35 hover:border-[#D4AF37] rounded-xl space-y-3 transition-colors shadow-sm"
                    >
                      <div className="flex gap-3">
                        <div className="relative shrink-0">
                          <img
                            src={getOptimizedImageUrl(p.image, 160, 72)}
                            alt={p.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 object-contain rounded-lg border border-[#D4AF37]/35 bg-[#09090B] p-1"
                          />
                          {imageCount > 1 && (
                            <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 bg-[#D4AF37] text-black text-[9px] font-bold rounded-full">
                              {imageCount} صور
                            </span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                            <span className="text-[11px] text-[#E8C96D] font-semibold">{p.categoryLabel}</span>
                            {(() => {
                              const assignedLists = (productLists || []).filter((l) => l.productIds?.includes(p.id));
                              if (assignedLists.length === 0) return null;
                              return assignedLists.map((l) => (
                                <span
                                  key={l.id}
                                  className="px-1.5 py-0.2 rounded bg-[#1C1A13] border border-[#D4AF37]/30 text-[9.5px] font-bold text-neutral-300"
                                >
                                  {l.name}
                                </span>
                              ));
                            })()}
                          </div>
                          <h4 className="text-xs font-bold text-neutral-100 truncate">{p.name}</h4>
                          <div className="text-sm font-bold text-[#E8C96D] font-mono mt-1">
                            {formatPrice(p.priceUSD, currency)}
                          </div>
                          {typeof p.costPriceIQD === 'number' && p.costPriceIQD > 0 && (
                            <div className="text-[10px] font-semibold mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-amber-300 font-mono">
                                التكلفة: {formatPrice(p.costPriceIQD, 'IQD')}
                              </span>
                              <span className={`font-mono ${
                                toIQD(p.priceUSD) - p.costPriceIQD >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}>
                                ربح: {formatPrice(toIQD(p.priceUSD) - p.costPriceIQD, 'IQD')}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-[11px] text-neutral-400 line-clamp-2">
                        {p.shortDesc}
                      </div>

                      {/* Display Variant Options with Per-Option Stock Controls & Linked Image */}
                      {(() => {
                        const prodVariants = getProductVariants(p);
                        if (prodVariants.length > 0) {
                          return (
                            <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-[#E8C96D]">
                                  {p.customOptionLabel?.trim() || 'مخزون وصور الخانات / الألوان'}:
                                </span>
                                <span className="text-[10px] font-mono font-bold text-neutral-400">
                                  الإجمالي: {currentStock} قطعة
                                </span>
                              </div>
                              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                                {prodVariants.map((v, vIdx) => (
                                  <div
                                    key={v.name}
                                    className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[#121218] border border-[#D4AF37]/30"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {v.image ? (
                                        <img
                                          src={v.image}
                                          alt={v.name}
                                          referrerPolicy="no-referrer"
                                          className="w-7 h-7 rounded object-contain bg-[#09090B] border border-[#D4AF37]/30 shrink-0 p-0.5"
                                        />
                                      ) : (
                                        <div className="w-7 h-7 rounded bg-[#09090B] border border-[#D4AF37]/25 flex items-center justify-center text-[9px] text-neutral-400 shrink-0">
                                          صورة
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <span className="text-[11px] font-bold text-neutral-100 block truncate">
                                          {v.name}
                                        </span>
                                        <span className={`text-[9px] font-mono font-bold ${v.stockCount > 0 ? 'text-emerald-300' : 'text-red-600'}`}>
                                          {v.stockCount > 0 ? `${v.stockCount} بالخزين` : 'نفذ (0)'}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextVariants = prodVariants.map((item, idx) =>
                                            idx === vIdx ? { ...item, stockCount: Math.max(0, item.stockCount - 1) } : item
                                          );
                                          const nextTotal = nextVariants.reduce((s, item) => s + item.stockCount, 0);
                                          onUpdateProduct({
                                            ...p,
                                            variantOptions: nextVariants,
                                            customOptions: nextVariants.map((item) => item.name),
                                            stockCount: nextTotal,
                                            inStock: nextTotal > 0
                                          });
                                        }}
                                        disabled={v.stockCount <= 0}
                                        className="w-6 h-6 rounded bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/40 text-neutral-100 font-bold text-xs flex items-center justify-center cursor-pointer disabled:opacity-40"
                                      >
                                        -
                                      </button>
                                      <span className="w-7 text-center font-mono font-bold text-xs text-neutral-100">
                                        {v.stockCount}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextVariants = prodVariants.map((item, idx) =>
                                            idx === vIdx ? { ...item, stockCount: item.stockCount + 1 } : item
                                          );
                                          const nextTotal = nextVariants.reduce((s, item) => s + item.stockCount, 0);
                                          onUpdateProduct({
                                            ...p,
                                            variantOptions: nextVariants,
                                            customOptions: nextVariants.map((item) => item.name),
                                            stockCount: nextTotal,
                                            inStock: nextTotal > 0
                                          });
                                        }}
                                        className="w-6 h-6 rounded bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/40 text-[#E8C96D] font-bold text-xs flex items-center justify-center cursor-pointer"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                            isOut
                              ? 'bg-red-950/60 border-red-500/40'
                              : currentStock <= 3
                              ? 'bg-amber-950/60 border-amber-500/40'
                              : 'bg-[#09090B] border-[#D4AF37]/35'
                          }`}>
                            <div className="text-xs">
                              <span className="text-neutral-400 text-[11px] block">المخزون المتوفر:</span>
                              {isOut ? (
                                <span className="font-bold text-red-600 text-xs">نفذ من المخزون (0 قطعة)</span>
                              ) : (
                                <span className="font-extrabold text-[#E8C96D] font-mono text-xs">
                                  {currentStock} قطعة متوفرة
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextStock = Math.max(0, currentStock - 1);
                                  onUpdateProduct({
                                    ...p,
                                    stockCount: nextStock,
                                    inStock: nextStock > 0
                                  });
                                }}
                                disabled={currentStock <= 0}
                                className="w-7 h-7 rounded-lg bg-[#121218] hover:bg-[#1C1C24] border border-[#D4AF37]/40 text-neutral-100 font-bold text-sm flex items-center justify-center cursor-pointer disabled:opacity-40"
                                title="إنقاص قطعة من المخزون"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min={0}
                                value={currentStock}
                                onChange={(e) => {
                                  const nextStock = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                  onUpdateProduct({
                                    ...p,
                                    stockCount: nextStock,
                                    inStock: nextStock > 0
                                  });
                                }}
                                className="w-12 h-7 text-center bg-[#121218] border border-[#D4AF37]/45 rounded-lg text-xs font-mono font-bold text-neutral-100 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextStock = currentStock + 1;
                                  onUpdateProduct({
                                    ...p,
                                    stockCount: nextStock,
                                    inStock: true
                                  });
                                }}
                                className="w-7 h-7 rounded-lg bg-[#121218] hover:bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D] font-bold text-sm flex items-center justify-center cursor-pointer"
                                title="زيادة قطعة للمخزون"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="pt-2 border-t border-[#D4AF37]/20 flex items-center justify-between text-xs gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateProduct({
                              ...p,
                              isFeaturedInStrip: !p.isFeaturedInStrip
                            });
                            showToast(
                              p.isFeaturedInStrip
                                ? `تم إزالة "${p.name}" من الشريط المتحرك`
                                : `تمت إضافة "${p.name}" إلى الشريط المتحرك`
                            );
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                            p.isFeaturedInStrip
                              ? 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37] shadow-sm'
                              : 'bg-[#09090B] text-neutral-400 border-[#D4AF37]/30 hover:text-neutral-100'
                          }`}
                          title="تحديد ظهور هذا المنتج في الشريط المتحرك التفاعلي"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>{p.isFeaturedInStrip ? 'في الشريط المتحرك ✓' : '+ إضافة للشريط'}</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openEditProductModal(p)}
                            className="p-1.5 text-neutral-400 hover:text-[#E8C96D] bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                            title="تعديل تفاصيل وسعر ومخزون المنتج"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteProduct(p.id)}
                            className="p-1.5 text-neutral-400 hover:text-red-500 bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                            title="حذف المنتج من المتجر"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                </div>
                {adminVisibleProductsCount < filteredAdminProducts.length && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setAdminVisibleProductsCount((prev) => prev + 24)}
                      className="px-6 py-2.5 text-xs font-extrabold text-black gold-gradient-bg rounded-xl shadow-sm hover:brightness-110 active:scale-95 transition-all cursor-pointer"
                    >
                      عرض المزيد من المنتجات ({filteredAdminProducts.length - adminVisibleProductsCount} متبقي)
                    </button>
                  </div>
                )}
              </div>
              );
            })()}
          </div>
        )}

        {/* ================= TAB 2.5: OUT OF STOCK & PARTIAL VARIANT SHORTAGES ================= */}
        {activeTab === 'outofstock' && (
          <div key="tab-outofstock" className="space-y-5 animate-mac-tab">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-neutral-100 flex items-center gap-2">
                  <EyeOff className="w-4 h-4 text-red-400" />
                  <span>نفاذ ونقص المخزون</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  تظهر هنا المنتجات التي نفذ مخزونها بالكامل (مخفية عن الزبائن)، والمنتجات التي نفذت منها ألوان أو خيارات معينة (تبقى معروضة لباقي الألوان المتوفرة).
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('products')}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#E8C96D] bg-[#1C1A13] border border-[#D4AF37]/40 hover:border-[#D4AF37] rounded-lg cursor-pointer shrink-0"
              >
                <Package className="w-4 h-4" />
                <span>المنتجات المعروضة ({inStockProducts.length})</span>
              </button>
            </div>

            {totalOutOfStockAlerts > 0 && (() => {
              const q = outOfStockSearchTerm.trim().toLowerCase();
              const matchesQuery = (p: Product) => {
                if (!q) return true;
                const variantMatch = getProductVariants(p).some((v) =>
                  (v.name || '').toLowerCase().includes(q)
                );
                return (
                  (p.name || '').toLowerCase().includes(q) ||
                  (p.categoryLabel || '').toLowerCase().includes(q) ||
                  (p.shortDesc || '').toLowerCase().includes(q) ||
                  (p.description || '').toLowerCase().includes(q) ||
                  variantMatch
                );
              };

              const matchedFullCount = outOfStockProducts.filter(matchesQuery).length;
              const matchedPartialCount = partialOutOfStockProducts.filter(matchesQuery).length;
              const matchedTotalCount =
                outOfStockFilter === 'full'
                  ? matchedFullCount
                  : outOfStockFilter === 'partial'
                  ? matchedPartialCount
                  : matchedFullCount + matchedPartialCount;

              return (
                <div className="bg-[#121218] border border-red-500/35 rounded-2xl p-3 sm:p-3.5 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-red-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={outOfStockSearchTerm}
                        onChange={(e) => setOutOfStockSearchTerm(e.target.value)}
                        placeholder="ابحث باسم المنتج أو اللون الناقص..."
                        className="w-full pr-9 pl-8 py-2.5 bg-[#09090B] border border-red-500/30 focus:border-red-400 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none text-base sm:text-xs text-right transition-colors"
                      />
                      {outOfStockSearchTerm && (
                        <button
                          type="button"
                          onClick={() => setOutOfStockSearchTerm('')}
                          aria-label="مسح البحث"
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-100 p-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] font-bold text-red-300 shrink-0 px-1">
                      {q
                        ? `نتائج البحث: ${matchedTotalCount} منتج`
                        : `الإجمالي: ${outOfStockProducts.length} نفاذ كامل • ${partialOutOfStockProducts.length} نقص ألوان/خيارات`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOutOfStockFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        outOfStockFilter === 'all'
                          ? 'gold-gradient-bg text-black border border-[#D4AF37]'
                          : 'bg-[#09090B] text-neutral-300 border border-[#D4AF37]/25 hover:border-[#D4AF37]/60'
                      }`}
                    >
                      الكل ({totalOutOfStockAlerts})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutOfStockFilter('full')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        outOfStockFilter === 'full'
                          ? 'bg-red-600 text-white border border-red-500'
                          : 'bg-[#09090B] text-red-300 border border-red-500/30 hover:border-red-400'
                      }`}
                    >
                      نفاذ كامل — مخفية ({outOfStockProducts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOutOfStockFilter('partial')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        outOfStockFilter === 'partial'
                          ? 'bg-amber-500 text-black border border-amber-400'
                          : 'bg-[#09090B] text-amber-300 border border-amber-500/35 hover:border-amber-400'
                      }`}
                    >
                      نقص ألوان أو خيارات ({partialOutOfStockProducts.length})
                    </button>
                  </div>
                </div>
              );
            })()}

            {(() => {
              if (totalOutOfStockAlerts === 0) {
                return (
                  <div className="py-16 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/35 rounded-2xl shadow-sm">
                    <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                    <h4 className="text-base font-bold text-neutral-100">لا توجد أي منتجات أو ألوان ناقصة حالياً</h4>
                    <p className="text-xs text-neutral-400 max-w-md mx-auto">
                      جميع منتجاتك وألوانها متوفرة حالياً بالمخزون. عند نفاذ أي منتج أو لون معين سيظهر هنا تلقائياً لحين إعادة تعبئته.
                    </p>
                  </div>
                );
              }

              const q = outOfStockSearchTerm.trim().toLowerCase();
              const matchesQuery = (p: Product) => {
                if (!q) return true;
                const variantMatch = getProductVariants(p).some((v) =>
                  (v.name || '').toLowerCase().includes(q)
                );
                return (
                  (p.name || '').toLowerCase().includes(q) ||
                  (p.categoryLabel || '').toLowerCase().includes(q) ||
                  (p.shortDesc || '').toLowerCase().includes(q) ||
                  (p.description || '').toLowerCase().includes(q) ||
                  variantMatch
                );
              };

              const filteredFull =
                outOfStockFilter === 'partial' ? [] : outOfStockProducts.filter(matchesQuery);
              const filteredPartial =
                outOfStockFilter === 'full' ? [] : partialOutOfStockProducts.filter(matchesQuery);

              if (filteredFull.length === 0 && filteredPartial.length === 0) {
                return (
                  <div className="py-12 text-center space-y-3 bg-[#121218] border border-red-500/35 rounded-2xl shadow-sm">
                    <Search className="w-10 h-10 text-red-400 mx-auto" />
                    <h4 className="text-sm font-bold text-neutral-100">
                      {q
                        ? `لا توجد نتائج مطابقة لبحثك "${outOfStockSearchTerm}"`
                        : 'لا توجد منتجات في هذا التصنيف حالياً'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setOutOfStockSearchTerm('');
                        setOutOfStockFilter('all');
                      }}
                      className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
                    >
                      عرض كل التنبيهات ({totalOutOfStockAlerts})
                    </button>
                  </div>
                );
              }

              return (
                <div className="space-y-6">
                  {filteredFull.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-red-300">
                        <EyeOff className="w-4 h-4 text-red-400" />
                        <span>منتجات نفذ مخزونها بالكامل — مخفية عن الزبائن ({filteredFull.length})</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredFull.map((p) => {
                          const imageCount = p.images?.length || 1;
                          const prodVariants = getProductVariants(p);
                          const customVal = restockCustomQty[p.id] ?? '';

                          const handleQuickRestockSimple = (qtyToAdd: number) => {
                            const nextStock = Math.max(1, Math.floor(qtyToAdd));
                            onUpdateProduct({
                              ...p,
                              stockCount: nextStock,
                              inStock: true
                            });
                            setRestockCustomQty((prev) => {
                              const next = { ...prev };
                              delete next[p.id];
                              return next;
                            });
                            showToast(`تمت إضافة ${nextStock} قطعة لـ "${p.name}" وعاد للظهور للزبائن ✅`);
                          };

                          return (
                            <div
                              key={`oos-${p.id}`}
                              className="p-4 bg-[#121218] border border-red-500/45 hover:border-red-400 rounded-xl space-y-3 transition-all shadow-sm"
                            >
                              <div className="flex gap-3">
                                <div className="relative shrink-0">
                                  <img
                                    src={p.image}
                                    alt={p.name}
                                    referrerPolicy="no-referrer"
                                    className="w-16 h-16 object-contain rounded-lg border border-red-500/40 bg-[#09090B] p-1 opacity-80"
                                  />
                                  {imageCount > 1 && (
                                    <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 bg-[#D4AF37] text-black text-[9px] font-bold rounded-full">
                                      {imageCount} صور
                                    </span>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                    <span className="px-1.5 py-0.2 rounded bg-red-950/70 border border-red-500/40 text-[9.5px] font-bold text-red-300 flex items-center gap-1">
                                      <EyeOff className="w-2.5 h-2.5" />
                                      <span>مخفي عن الزبائن</span>
                                    </span>
                                    <span className="text-[11px] text-[#E8C96D] font-semibold">{p.categoryLabel}</span>
                                  </div>
                                  <h4 className="text-xs font-bold text-neutral-100 truncate">{p.name}</h4>
                                  <div className="text-sm font-bold text-[#E8C96D] font-mono mt-1">
                                    {formatPrice(p.priceUSD, currency)}
                                  </div>
                                  {typeof p.costPriceIQD === 'number' && p.costPriceIQD > 0 && (
                                    <div className="text-[10px] font-semibold mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                      <span className="text-amber-300 font-mono">
                                        التكلفة: {formatPrice(p.costPriceIQD, 'IQD')}
                                      </span>
                                      <span className={`font-mono ${
                                        toIQD(p.priceUSD) - p.costPriceIQD >= 0 ? 'text-emerald-400' : 'text-red-400'
                                      }`}>
                                        ربح: {formatPrice(toIQD(p.priceUSD) - p.costPriceIQD, 'IQD')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {prodVariants.length > 0 ? (
                                <div className="p-2.5 rounded-xl bg-[#09090B] border border-red-500/35 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold text-red-300">
                                      {p.customOptionLabel?.trim() || 'إعادة تعبئة مخزون الخانات / الألوان'}:
                                    </span>
                                    <span className="text-[10px] font-mono font-bold text-red-400">
                                      الإجمالي: 0 قطعة
                                    </span>
                                  </div>
                                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                                    {prodVariants.map((v, vIdx) => (
                                      <div
                                        key={v.name}
                                        className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[#121218] border border-red-500/25"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {v.image ? (
                                            <img
                                              src={v.image}
                                              alt={v.name}
                                              referrerPolicy="no-referrer"
                                              className="w-7 h-7 rounded object-contain bg-[#09090B] border border-[#D4AF37]/30 shrink-0 p-0.5"
                                            />
                                          ) : (
                                            <div className="w-7 h-7 rounded bg-[#09090B] border border-[#D4AF37]/25 flex items-center justify-center text-[9px] text-neutral-400 shrink-0">
                                              صورة
                                            </div>
                                          )}
                                          <div className="min-w-0">
                                            <span className="text-[11px] font-bold text-neutral-100 block truncate">
                                              {v.name}
                                            </span>
                                            <span className="text-[9px] font-mono font-bold text-red-400">
                                              نفذ (0)
                                            </span>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-1 shrink-0">
                                          {[1, 5, 10].map((addAmt) => (
                                            <button
                                              key={addAmt}
                                              type="button"
                                              onClick={() => {
                                                const nextVariants = prodVariants.map((item, idx) =>
                                                  idx === vIdx ? { ...item, stockCount: item.stockCount + addAmt } : item
                                                );
                                                const nextTotal = nextVariants.reduce((s, item) => s + item.stockCount, 0);
                                                onUpdateProduct({
                                                  ...p,
                                                  variantOptions: nextVariants,
                                                  customOptions: nextVariants.map((item) => item.name),
                                                  stockCount: nextTotal,
                                                  inStock: nextTotal > 0
                                                });
                                                showToast(`تمت إضافة +${addAmt} لخيار "${v.name}" في "${p.name}" وعاد للظهور للزبائن ✅`);
                                              }}
                                              className="px-2 py-1 rounded bg-[#1C1A13] hover:bg-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[#E8C96D] font-mono font-bold text-[10px] cursor-pointer transition-colors"
                                              title={`إضافة ${addAmt} قطع وإظهار المنتج بالمتجر`}
                                            >
                                              +{addAmt}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <div className="p-3 rounded-xl bg-red-950/35 border border-red-500/35 space-y-2.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-bold text-red-300">المخزون: نفذ (0 قطعة)</span>
                                    <span className="text-[10px] text-neutral-400">أضف عدداً لإعادته للمتجر</span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    {[1, 5, 10].map((qty) => (
                                      <button
                                        key={qty}
                                        type="button"
                                        onClick={() => handleQuickRestockSimple(qty)}
                                        className="flex-1 py-1.5 rounded-lg bg-[#1C1A13] hover:bg-[#D4AF37] hover:text-black border border-[#D4AF37]/45 text-[#E8C96D] text-xs font-mono font-bold cursor-pointer transition-colors"
                                      >
                                        +{qty}
                                      </button>
                                    ))}
                                  </div>

                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      const parsed = Math.floor(Number(normalizeDigitsOnly(customVal)) || 0);
                                      if (parsed <= 0) {
                                        showToast('أدخل عدداً أكبر من الصفر لإعادة عرض المنتج');
                                        return;
                                      }
                                      handleQuickRestockSimple(parsed);
                                    }}
                                    className="flex items-center gap-1.5"
                                  >
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      placeholder="كمية مخصصة..."
                                      value={customVal}
                                      onChange={(e) =>
                                        setRestockCustomQty((prev) => ({
                                          ...prev,
                                          [p.id]: normalizeDigitsOnly(e.target.value)
                                        }))
                                      }
                                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-xs font-mono text-neutral-100 placeholder-neutral-500 outline-none text-center"
                                    />
                                    <button
                                      type="submit"
                                      className="px-3 py-1.5 rounded-lg gold-gradient-bg text-black text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
                                    >
                                      إعادة عرض
                                    </button>
                                  </form>
                                </div>
                              )}

                              <div className="pt-2 border-t border-red-500/20 flex items-center justify-between text-xs gap-2">
                                <span className="text-[10px] text-neutral-400">
                                  بمجرد زيادة العدد يرجع للمتجر تلقائياً
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditProductModal(p)}
                                    className="p-1.5 text-neutral-400 hover:text-[#E8C96D] bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                                    title="تعديل تفاصيل وسعر ومخزون المنتج"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteProduct(p.id)}
                                    className="p-1.5 text-neutral-400 hover:text-red-500 bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                                    title="حذف المنتج نهائياً"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {filteredPartial.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        <span>منتجات نفذت منها ألوان أو خيارات معينة — لا تزال ظاهرة للزبائن ({filteredPartial.length})</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredPartial.map((p) => {
                          const imageCount = p.images?.length || 1;
                          const prodVariants = getProductVariants(p);
                          const depletedVariants = prodVariants.filter((v) => v.stockCount <= 0);
                          const availableVariants = prodVariants.filter((v) => v.stockCount > 0);
                          const totalStock = getTotalProductStock(p);

                          return (
                            <div
                              key={`partial-oos-${p.id}`}
                              className="p-4 bg-[#121218] border border-amber-500/45 hover:border-amber-400 rounded-xl space-y-3 transition-all shadow-sm"
                            >
                              <div className="flex gap-3">
                                <div className="relative shrink-0">
                                  <img
                                    src={p.image}
                                    alt={p.name}
                                    referrerPolicy="no-referrer"
                                    className="w-16 h-16 object-contain rounded-lg border border-amber-500/40 bg-[#09090B] p-1"
                                  />
                                  {imageCount > 1 && (
                                    <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 bg-[#D4AF37] text-black text-[9px] font-bold rounded-full">
                                      {imageCount} صور
                                    </span>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                    <span className="px-1.5 py-0.2 rounded bg-amber-950/70 border border-amber-500/40 text-[9.5px] font-bold text-amber-300">
                                      نقص {depletedVariants.length} {depletedVariants.length === 1 ? 'خيار' : 'خيارات'}
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-950/60 border border-emerald-500/35 text-[9.5px] font-bold text-emerald-300">
                                      معروض بالمتجر
                                    </span>
                                    <span className="text-[11px] text-[#E8C96D] font-semibold">{p.categoryLabel}</span>
                                  </div>
                                  <h4 className="text-xs font-bold text-neutral-100 truncate">{p.name}</h4>
                                  <div className="text-sm font-bold text-[#E8C96D] font-mono mt-1">
                                    {formatPrice(p.priceUSD, currency)}
                                  </div>
                                </div>
                              </div>

                              <div className="p-2.5 rounded-xl bg-[#09090B] border border-amber-500/30 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-bold text-red-300">
                                    {p.customOptionLabel?.trim() || 'الألوان / الخيارات المنتهية'}:
                                  </span>
                                  <span className="text-[10px] font-mono font-bold text-emerald-300">
                                    المتوفر الكلي: {totalStock}
                                  </span>
                                </div>

                                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                                  {prodVariants.map((v, vIdx) => {
                                    if (v.stockCount > 0) return null;
                                    return (
                                      <div
                                        key={`dep-${v.name}`}
                                        className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-red-950/35 border border-red-500/35"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {v.image ? (
                                            <img
                                              src={v.image}
                                              alt={v.name}
                                              referrerPolicy="no-referrer"
                                              className="w-7 h-7 rounded object-contain bg-[#09090B] border border-red-500/40 shrink-0 p-0.5"
                                            />
                                          ) : (
                                            <div className="w-7 h-7 rounded bg-[#09090B] border border-red-500/30 flex items-center justify-center text-[9px] text-neutral-400 shrink-0">
                                              صورة
                                            </div>
                                          )}
                                          <div className="min-w-0">
                                            <span className="text-[11px] font-bold text-neutral-100 block truncate">
                                              {v.name}
                                            </span>
                                            <span className="text-[9px] font-mono font-bold text-red-400">
                                              نفذ (0)
                                            </span>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-1 shrink-0">
                                          {[1, 5, 10].map((addAmt) => (
                                            <button
                                              key={addAmt}
                                              type="button"
                                              onClick={() => {
                                                const nextVariants = prodVariants.map((item, idx) =>
                                                  idx === vIdx ? { ...item, stockCount: item.stockCount + addAmt } : item
                                                );
                                                const nextTotal = nextVariants.reduce((s, item) => s + item.stockCount, 0);
                                                const stillMissing = nextVariants.some((item) => item.stockCount <= 0);
                                                onUpdateProduct({
                                                  ...p,
                                                  variantOptions: nextVariants,
                                                  customOptions: nextVariants.map((item) => item.name),
                                                  stockCount: nextTotal,
                                                  inStock: nextTotal > 0
                                                });
                                                showToast(
                                                  stillMissing
                                                    ? `تمت إضافة +${addAmt} لخيار "${v.name}" في "${p.name}" ✅`
                                                    : `تمت إضافة +${addAmt} لخيار "${v.name}" واكتمل مخزون جميع الألوان لـ "${p.name}" ✅`
                                                );
                                              }}
                                              className="px-2 py-1 rounded bg-[#1C1A13] hover:bg-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[#E8C96D] font-mono font-bold text-[10px] cursor-pointer transition-colors"
                                              title={`إضافة ${addAmt} قطع لـ ${v.name}`}
                                            >
                                              +{addAmt}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                {availableVariants.length > 0 && (
                                  <div className="pt-1.5 border-t border-white/10">
                                    <span className="text-[9.5px] font-bold text-neutral-400 block mb-1">
                                      الخيارات المتوفرة حالياً:
                                    </span>
                                    <div className="flex flex-wrap gap-1">
                                      {availableVariants.map((v) => (
                                        <span
                                          key={`avail-${v.name}`}
                                          className="px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300"
                                        >
                                          {v.name} ({v.stockCount})
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="pt-2 border-t border-amber-500/20 flex items-center justify-between text-xs gap-2">
                                <span className="text-[10px] text-neutral-400">
                                  عند تزويد اللون الناقص يختفي من هذه القائمة تلقائياً
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditProductModal(p)}
                                    className="p-1.5 text-neutral-400 hover:text-[#E8C96D] bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                                    title="تعديل تفاصيل وسعر ومخزون المنتج"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteProduct(p.id)}
                                    className="p-1.5 text-neutral-400 hover:text-red-500 bg-[#09090B] border border-[#D4AF37]/30 rounded-md cursor-pointer"
                                    title="حذف المنتج نهائياً"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* ================= TAB 3: ADD NEW PRODUCT (ORGANIZED & CLEAN) ================= */}
        {activeTab === 'add' && (
          <div key="tab-add" className="max-w-3xl mx-auto bg-[#121218] border border-[#D4AF37]/40 rounded-3xl p-6 sm:p-8 space-y-6 animate-mac-tab shadow-xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/20 pb-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-neutral-100 flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-[#1C1A13] text-[#D4AF37] border border-[#D4AF37]/30">
                    <Plus className="w-5 h-5" />
                  </span>
                  <span>إضافة منتج جديد لمعروضات المتجر</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-1">
                  أدخل تفاصيل السلعة، السعر، الصور، والكمية المتوفرة في المخزون لتظهر للزبائن.
                </p>
              </div>
            </div>

            {formSuccess && (
              <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-300 font-bold flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>تم نشر وعرض المنتج في المتجر بنجاح!</span>
              </div>
            )}

            {imageError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-300 font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-500" />
                <span>{imageError}</span>
              </div>
            )}

            <form onSubmit={handleAddSubmit} className="space-y-5 text-xs">
              <div className="bg-[#09090B] p-5 rounded-2xl border border-[#D4AF37]/25 space-y-4">
                <div className="flex items-center gap-2 text-[#E8C96D] font-bold text-sm border-b border-[#D4AF37]/20 pb-2">
                  <span>1️⃣ معلومات المنتج الأساسية</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1.5">
                      اسم المنتج <span className="text-[#D4AF37]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="مثال: ساعة، حقيبة، عطر، جهاز، إلخ..."
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full px-3.5 py-3 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1.5">
                      السعر بالدينار العراقي (د.ع) <span className="text-[#D4AF37]">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      required
                      placeholder="مثال: 25000"
                      value={newPriceInput}
                      onChange={(e) => setNewPriceInput(normalizeDigitsOnly(e.target.value))}
                      className="w-full px-3.5 py-3 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 outline-none font-mono text-base sm:text-xs text-left"
                    />
                    <span className="text-[11px] text-[#E8C96D] mt-1.5 block font-bold">
                      يظهر للزبون: {(Number(newPriceInput) || 0).toLocaleString('en-US')} د.ع
                    </span>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-neutral-300 font-semibold mb-1.5">
                      سعر التكلفة / الشراء عليك (د.ع) <span className="text-neutral-400 font-normal">(اختياري — لا يظهر للزبون)</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      placeholder="مثال: 15000 (اتركه فارغاً إذا لم تحدده بعد)"
                      value={newCostPriceInput}
                      onChange={(e) => setNewCostPriceInput(normalizeDigitsOnly(e.target.value))}
                      className="w-full px-3.5 py-3 bg-[#121218] border border-amber-500/35 focus:border-amber-400 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none font-mono text-base sm:text-xs text-left"
                    />
                    {Number(newCostPriceInput) > 0 ? (
                      <span className="text-[11px] mt-1.5 block font-bold">
                        <span className="text-amber-300">
                          عليك: {Number(newCostPriceInput).toLocaleString('en-US')} د.ع
                        </span>
                        <span className="text-neutral-500 mx-1.5">·</span>
                        <span className={(Number(newPriceInput) || 0) - Number(newCostPriceInput) >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          صافي الربح للقطعة: {((Number(newPriceInput) || 0) - Number(newCostPriceInput)).toLocaleString('en-US')} د.ع
                        </span>
                      </span>
                    ) : (
                      <span className="text-[10px] text-neutral-400 mt-1 block">
                        يُستخدم لحساب صافي الربح والفلوس الدافعها على المنتجات في قسم الأرباح فقط.
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#D4AF37]" />
                    <label className="text-neutral-100 font-bold text-xs">
                      القائمة والقسم التابع لهما هذا المنتج:
                    </label>
                  </div>
                  <span className="text-[11px] text-[#E8C96D] font-semibold">
                    (تضيف المنتج للقسم ➔ والقسم مربوط بالقائمة)
                  </span>
                </div>

                {/* 1. Pick or Link to a List */}
                <div className="space-y-1.5">
                  <label className="block text-neutral-300 font-semibold text-[11px]">
                    1. حدد القائمة التي ترغب بربط المنتج وقسمه بها:
                  </label>
                  {productLists && productLists.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedListIdsForNewProd([])}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                          selectedListIdsForNewProd.length === 0
                            ? 'gold-gradient-bg text-black border-[#D4AF37] font-bold shadow-xs'
                            : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/30 hover:text-[#E8C96D]'
                        }`}
                      >
                        بدون قائمة محددة (معروضات عامة)
                      </button>
                      {productLists.map((list) => {
                        const isSelected = selectedListIdsForNewProd.includes(list.id);
                        return (
                          <button
                            type="button"
                            key={list.id}
                            onClick={() => {
                              setSelectedListIdsForNewProd(isSelected ? [] : [list.id]);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                              isSelected
                                ? 'gold-gradient-bg text-black border-[#D4AF37] font-bold shadow-sm'
                                : 'bg-[#121218] text-neutral-200 border-[#D4AF37]/30 hover:text-[#E8C96D] hover:border-[#D4AF37]'
                            }`}
                          >
                            <span>{isSelected ? '✓' : ''}</span>
                            <span>{list.name}</span>
                            <span className={`text-[10px] font-mono ${isSelected ? 'text-black/75' : 'text-neutral-400'}`}>
                              ({list.categories?.length || 0} أقسام)
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-neutral-400">
                      لم تقم بإنشاء قوائم بعد. يمكنك كتابة اسم القسم بالأسفل، أو إنشاء قائمة فوراً.
                    </p>
                  )}
                </div>

                {/* 2. Choose Category or Enter New Category */}
                <div className="space-y-1.5 pt-2 border-t border-[#D4AF37]/20">
                  <label className="block text-neutral-300 font-semibold text-[11px]">
                    2. القسم أو التصنيف لهذا المنتج:
                  </label>

                  {/* If a list is selected, show its categories as quick one-click chips */}
                  {selectedListIdsForNewProd.length > 0 && (() => {
                    const selList = productLists.find(l => l.id === selectedListIdsForNewProd[0]);
                    const listCats = selList?.categories || [];
                    if (listCats.length > 0) {
                      return (
                        <div className="space-y-1 pb-1">
                          <span className="text-[10px] text-neutral-400 block">
                            الأقسام المتوفرة في قائمة "{selList?.name}":
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {listCats.map(cat => (
                              <button
                                type="button"
                                key={cat}
                                onClick={() => setNewCategory(cat)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                                  newCategory === cat
                                    ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                                    : 'bg-[#121218] text-[#E8C96D] border-[#D4AF37]/35 hover:border-[#D4AF37]'
                                }`}
                              >
                                {cat}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Quick Select from All Store Categories */}
                  {allCategories && allCategories.length > 0 && (
                    <div className="space-y-1 pb-1">
                      <span className="text-[10px] text-neutral-400 block">
                        أقسام المتجر المتوفرة (انقر للاختيار المباشر):
                      </span>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-[#121218] rounded-xl border border-[#D4AF37]/30">
                        {allCategories.map((cat) => (
                          <button
                            type="button"
                            key={cat}
                            onClick={() => setNewCategory(cat)}
                            className={`px-2 py-0.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                              newCategory === cat
                                ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                                : 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37]/35 hover:border-[#D4AF37]'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="أو اكتب اسم قسم جديد (مثال: ساعات، عطور، ملابس، حقائب...)"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none"
                    />
                  </div>
                  <span className="text-[10px] text-neutral-400 block">
                    إذا كتبت اسماً لقسم جديد، سيتم حفظه وربطه تلقائياً بالقائمة المحددة أعلاه.
                  </span>
                </div>

                {/* Quick Add New List Inline */}
                <div className="pt-2 border-t border-[#D4AF37]/20">
                  {isAddingQuickList ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        autoFocus
                        placeholder="اكتب اسم القائمة الجديدة (مثال: أزياء وموضة، عطور وساعات)..."
                        value={quickListNameInput}
                        onChange={(e) => setQuickListNameInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateQuickList();
                          }
                        }}
                        className="flex-1 px-3 py-2 bg-[#121218] border border-[#D4AF37]/50 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleCreateQuickList}
                          disabled={!quickListNameInput.trim()}
                          className="px-3 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-black text-xs font-bold rounded-lg transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>إنشاء وتحديد</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingQuickList(false);
                            setQuickListNameInput('');
                          }}
                          className="px-3 py-2 bg-[#1C1C24] hover:bg-[#22222C] text-neutral-300 text-xs rounded-lg transition-colors cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsAddingQuickList(true)}
                      className="text-xs text-[#E8C96D] hover:text-[#D4AF37] flex items-center gap-1.5 transition-colors cursor-pointer py-1 font-bold"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>+ إنشاء قائمة جديدة وربط هذا المنتج وقسمه بها</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Image Upload & Management */}
              <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/30 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-neutral-100 font-bold block">
                    صور المنتج (يمكنك رفع عدة صور واضحة) <span className="text-[#D4AF37]">*</span>
                  </label>
                  <span className="text-[11px] text-neutral-400">
                    تمت إضافة: <strong className="text-[#E8C96D]">{newImages.length}</strong> صور
                  </span>
                </div>

                {/* Upload inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex items-center justify-center gap-2 p-3 bg-[#121218] hover:bg-[#1C1A13] border border-dashed border-[#D4AF37]/60 rounded-xl cursor-pointer transition-all">
                    {isCompressing ? (
                      <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#D4AF37]" />
                    )}
                    <span className="text-xs font-bold text-neutral-100">
                      {isCompressing ? 'جاري الضغط لأقل حجم ممكن...' : 'رفع من الاستوديو (ضغط تلقائي لأقل مساحة)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleMultipleFilesUpload}
                      disabled={isCompressing}
                      className="hidden"
                    />
                  </label>

                  {/* Add via URL */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="url"
                      dir="ltr"
                      placeholder="أو الصق رابط صورة مباشر https://..."
                      value={imageUrlInput}
                      onChange={(e) => {
                        setImageUrlInput(e.target.value);
                        if (imageError) setImageError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddImageUrl();
                        }
                      }}
                      className="flex-1 px-3 py-2 bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none text-left"
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="px-3 py-2 gold-gradient-bg hover:brightness-105 text-black rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      إضافة
                    </button>
                  </div>
                </div>

                {addCompressionNote && (
                  <div className="p-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{addCompressionNote}</span>
                  </div>
                )}

                {imageError && (
                  <div className="p-2.5 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[11px] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{imageError}</span>
                  </div>
                )}

                {/* Thumbnails Gallery of Added Images */}
                {newImages.length > 0 && (
                  <div className="pt-3 border-t border-[#D4AF37]/20 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-neutral-200">
                          الصور المحددة ({newImages.length}):
                        </span>
                        <span className="text-[11px] text-neutral-400 hidden sm:inline">
                          (الصورة الأولى هي صورة الغلاف الرئيسية)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setNewImages([]);
                          setNewVariantOptions((prev) => prev.map((opt) => ({ ...opt, image: undefined })));
                        }}
                        className="text-[11px] text-red-400 hover:text-white hover:bg-red-600/80 px-2.5 py-1 rounded-lg border border-red-500/30 flex items-center gap-1.5 font-semibold transition-all cursor-pointer"
                        title="حذف جميع الصور المحددة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف كل الصور ({newImages.length})</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
                      {newImages.map((imgUrl, idx) => (
                        <div
                          key={`${imgUrl}-${idx}`}
                          className={`relative rounded-xl overflow-hidden border-2 ${brokenImageUrls[imgUrl] ? 'border-red-500/70' : 'border-[#D4AF37]/40'} bg-[#121218] aspect-square shadow-md flex flex-col justify-between`}
                        >
                          <img
                            src={imgUrl}
                            alt={`صورة ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            onLoad={() => {
                              setImageError(null);
                              if (brokenImageUrls[imgUrl]) {
                                setBrokenImageUrls((prev) => {
                                  const next = { ...prev };
                                  delete next[imgUrl];
                                  return next;
                                });
                              }
                            }}
                            onError={() => {
                              const fallbackUrl = tryFallbackImageUrl(imgUrl);
                              if (fallbackUrl && fallbackUrl !== imgUrl) {
                                setNewImages((prev) => prev.map((u, i) => (i === idx ? fallbackUrl : u)));
                                return;
                              }
                              setBrokenImageUrls((prev) => ({ ...prev, [imgUrl]: true }));
                              setImageError(formatBrokenImageError(imgUrl));
                            }}
                            className="w-full h-full object-contain p-2"
                          />
                          {imgUrl.startsWith('data:image/') && (
                            <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/40 text-[9px] font-mono font-bold text-emerald-300 pointer-events-none z-10">
                              {Math.max(1, Math.round(estimateDataUrlBytes(imgUrl) / 1024))} KB
                            </div>
                          )}
                          {brokenImageUrls[imgUrl] && (
                            <div className="absolute inset-x-1 bottom-1 px-1.5 py-1 rounded bg-red-950/95 border border-red-500/60 text-[9px] font-bold text-red-200 text-center z-10 space-y-0.5">
                              <div className="truncate">فشل تحميل الرابط</div>
                              <div dir="ltr" className="text-[8px] text-neutral-300 truncate opacity-85">
                                {imgUrl.replace(/^https?:\/\//i, '')}
                              </div>
                            </div>
                          )}

                          {/* Always-Visible Delete Button with Touch-Friendly Target */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveImage(idx);
                            }}
                            className="absolute top-1.5 left-1.5 w-7 h-7 bg-red-600 hover:bg-red-700 active:scale-90 text-white rounded-lg flex items-center justify-center shadow-lg border border-red-400/40 z-20 transition-transform cursor-pointer"
                            title="حذف هذه الصورة"
                            aria-label="حذف هذه الصورة"
                          >
                            <Trash2 className="w-4 h-4 text-white" />
                          </button>

                          {/* Primary Cover Badge or Set as Cover Button */}
                          {idx === 0 ? (
                            <span className="absolute top-1.5 right-1.5 bg-[#D4AF37] text-black text-[10px] font-bold px-2 py-0.5 rounded shadow z-10 flex items-center gap-0.5">
                              ★ رئيسية
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetMainImage(idx)}
                              className="absolute top-1.5 right-1.5 bg-black/80 hover:bg-[#D4AF37] text-neutral-300 hover:text-black text-[9px] font-bold px-1.5 py-0.5 rounded border border-[#D4AF37]/40 transition-colors z-10 cursor-pointer"
                              title="تعيين كصورة غلاف رئيسية للمنتج"
                            >
                              تعيين كرئيسية
                            </button>
                          )}

                          {/* Image Index Footer Tag */}
                          <div className="absolute bottom-1 right-1 px-1.5 py-0.5 bg-black/75 rounded text-[10px] font-mono text-neutral-300 pointer-events-none">
                            #{idx + 1}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Product Stock / Inventory Quantity Section */}
              <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#D4AF37]" />
                    <label className="text-neutral-100 font-bold text-xs">
                      الكمية المتوفرة في المخزون (عدد القطع): <span className="text-[#D4AF37]">*</span>
                    </label>
                  </div>
                  <span className="text-[11px] font-bold text-[#E8C96D] bg-[#121218] border border-[#D4AF37]/35 px-2.5 py-0.5 rounded-full">
                    {newVariantOptions.length > 0
                      ? `مجموع مخزون الخانات (${newVariantOptions.reduce((s, v) => s + v.stockCount, 0)} قطعة)`
                      : newStockCount > 0
                      ? `متوفر (${newStockCount} قطعة)`
                      : 'نفذ من المخزون (0)'}
                  </span>
                </div>

                {newVariantOptions.length > 0 ? (
                  <div className="p-3 rounded-xl bg-[#121218] border border-[#D4AF37]/35 text-xs text-[#E8C96D] font-bold flex items-center justify-between">
                    <span>تم تفعيل المخزون المستقل لكل لون/خانة بالأسفل:</span>
                    <span className="font-mono text-sm text-neutral-100">
                      الإجمالي: {newVariantOptions.reduce((s, v) => s + v.stockCount, 0)} قطعة
                    </span>
                  </div>
                ) : (
                  <>
                    <p className="text-[11px] text-neutral-400 leading-relaxed">
                      حدد عدد القطع المتوفرة من هذه البضاعة (أو أضف خانات/ألوان بالأسفل لتحديد مخزون وصورة لكل لون على حدة).
                    </p>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setNewStockCount((prev) => Math.max(0, (Number(prev) || 0) - 1))}
                          className="w-9 h-9 rounded-xl bg-[#121218] hover:bg-[#1C1C24] border border-[#D4AF37]/40 text-neutral-100 font-bold text-base flex items-center justify-center cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          required
                          min={0}
                          step={1}
                          value={newStockCount}
                          onChange={(e) => setNewStockCount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                          className="w-28 px-3 py-2 text-center bg-[#121218] border border-[#D4AF37]/45 focus:border-[#D4AF37] rounded-xl text-neutral-100 font-mono font-bold text-sm outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setNewStockCount((prev) => (Number(prev) || 0) + 1)}
                          className="w-9 h-9 rounded-xl bg-[#121218] hover:bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D] font-bold text-base flex items-center justify-center cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      {/* Quick Stock Presets */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] text-neutral-400 ml-1 font-semibold">تحديد سريع:</span>
                        {[1, 3, 5, 10, 20, 50, 100].map((presetQty) => (
                          <button
                            type="button"
                            key={presetQty}
                            onClick={() => setNewStockCount(presetQty)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer font-mono ${
                              newStockCount === presetQty
                                ? 'gold-gradient-bg text-black border-[#D4AF37] shadow-sm'
                                : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/30 hover:border-[#D4AF37]'
                            }`}
                          >
                            {presetQty} قطعة
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Custom Product Options / Fields with Per-Option Stock & Linked Image */}
              <div className="bg-[#09090B] p-4 rounded-xl border border-[#D4AF37]/40 space-y-3.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-[#D4AF37]" />
                    <label className="text-neutral-100 font-bold text-xs">
                      خانات أو ألوان المنتج مع مخزون وصورة خاصة لكل خانة (اختياري):
                    </label>
                  </div>
                  <span className="text-[10px] font-bold text-[#E8C96D] bg-[#121218] border border-[#D4AF37]/35 px-2.5 py-0.5 rounded-full">
                    {newVariantOptions.length > 0
                      ? `تم تحديد ${newVariantOptions.length} خانات (إجمالي ${newVariantOptions.reduce((s, v) => s + v.stockCount, 0)} قطعة)`
                      : 'اختياري (إذا تركتها فارغة لن تظهر أي خانات للزبون)'}
                  </span>
                </div>

                <p className="text-[11px] text-neutral-400 leading-relaxed">
                  أضف الألوان أو الأقسام (مثل: <strong className="text-neutral-200">أسود، بنفسجي، أبيض</strong>)، وحدد <strong className="text-neutral-200">عدد المخزون</strong> و<strong className="text-neutral-200">الصورة المخصصة</strong> لكل لون. عندما يضغط الزبون على اللون ستظهر له صورته ومخزونه فوراً!
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                      عنوان الخانة (يظهر للزبون):
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: اللون المطلوب / النوع"
                      value={newCustomOptionLabel}
                      onChange={(e) => setNewCustomOptionLabel(e.target.value)}
                      className="w-full px-3 py-2 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                      اسم اللون أو الخانة:
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: أسود، بنفسجي، أزرق..."
                      value={newOptionInput}
                      onChange={(e) => setNewOptionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddNewOptionItems(newOptionInput);
                        }
                      }}
                      className="w-full px-3 py-2 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3 flex gap-1.5 items-end">
                    <div className="w-20">
                      <label className="block text-[10px] text-neutral-300 font-semibold mb-1">
                        المخزون:
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={newOptionStockInput}
                        onChange={(e) => setNewOptionStockInput(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                        className="w-full px-2 py-2 text-center bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-neutral-100 font-mono font-bold text-xs outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddNewOptionItems(newOptionInput)}
                      className="flex-1 py-2 px-3 gold-gradient-bg text-black font-bold rounded-lg text-xs hover:brightness-105 cursor-pointer flex items-center justify-center gap-1 h-[34px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </div>

                {newVariantOptions.length > 0 && (
                  <div className="pt-3 border-t border-[#D4AF37]/20 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-neutral-200 font-bold">
                        الخانات المضافة (حدد مخزون وصورة كل خانة):
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewVariantOptions([])}
                        className="text-[10px] text-red-600 hover:underline font-bold cursor-pointer"
                      >
                        مسح جميع الخانات
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {newVariantOptions.map((opt, idx) => (
                        <div
                          key={opt.name}
                          className="p-3 rounded-xl bg-[#121218] border border-[#D4AF37]/40 shadow-2xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {/* Option Image Preview & Name */}
                            <div className="flex items-center gap-2.5">
                              <div className="w-12 h-12 rounded-lg border border-[#D4AF37]/35 bg-[#09090B] flex items-center justify-center overflow-hidden shrink-0 p-1">
                                {opt.image ? (
                                  <img src={opt.image} alt={opt.name} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                                ) : (
                                  <ImageIcon className="w-5 h-5 text-neutral-400" />
                                )}
                              </div>
                              <div>
                                <div className="text-xs font-extrabold text-neutral-100 flex items-center gap-1.5">
                                  <span>{opt.name}</span>
                                  {opt.image ? (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-bold">
                                      مرتبط بصورة ✓
                                    </span>
                                  ) : (
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950/60 text-amber-300 border border-amber-500/40 font-semibold">
                                      بدون صورة مخصصة
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-neutral-400 block mt-0.5">
                                  عند ضغط الزبون على "{opt.name}" ستظهر له الصورة المحددة هنا
                                </span>
                              </div>
                            </div>

                            {/* Stock Controls & Delete for this Option */}
                            <div className="flex items-center gap-2">
                              <div className="flex items-center gap-1 bg-[#09090B] px-2 py-1 rounded-lg border border-[#D4AF37]/30">
                                <span className="text-[10px] font-bold text-[#E8C96D] ml-1">المخزون:</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNewVariantOptions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, stockCount: Math.max(0, item.stockCount - 1) } : item
                                      )
                                    )
                                  }
                                  className="w-6 h-6 rounded bg-[#121218] border border-[#D4AF37]/35 text-neutral-100 font-bold text-xs flex items-center justify-center cursor-pointer"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  value={opt.stockCount}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                    setNewVariantOptions((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, stockCount: val } : item))
                                    );
                                  }}
                                  className="w-12 h-6 text-center bg-[#121218] border border-[#D4AF37]/35 rounded font-mono font-bold text-xs text-neutral-100 outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNewVariantOptions((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, stockCount: item.stockCount + 1 } : item
                                      )
                                    )
                                  }
                                  className="w-6 h-6 rounded bg-[#121218] border border-[#D4AF37]/35 text-[#E8C96D] font-bold text-xs flex items-center justify-center cursor-pointer"
                                >
                                  +
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setNewVariantOptions((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1.5 rounded-lg bg-red-950/60 hover:bg-red-600 text-red-600 hover:text-white border border-red-500/40 transition-colors cursor-pointer"
                                title="حذف هذه الخانة"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Link Image Bar: Upload directly OR pick from uploaded product images */}
                          <div className="pt-2 border-t border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <label className="px-2.5 py-1 rounded-lg bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/40 text-[#E8C96D] font-bold text-[11px] cursor-pointer flex items-center gap-1.5 transition-colors">
                                <Upload className="w-3 h-3 text-[#D4AF37]" />
                                <span>رفع صورة خاصة لـ ({opt.name})</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => handleUploadNewVariantImage(opt.name, e)}
                                  className="hidden"
                                />
                              </label>

                              {newImages.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] text-neutral-400 font-semibold">
                                    أو اختر من صور المنتج المرفوعة:
                                  </span>
                                  {newImages.map((imgUrl, imgIdx) => {
                                    const isLinked = opt.image === imgUrl;
                                    return (
                                      <button
                                        type="button"
                                        key={imgIdx}
                                        onClick={() =>
                                          setNewVariantOptions((prev) =>
                                            prev.map((item, i) =>
                                              i === idx ? { ...item, image: isLinked ? undefined : imgUrl } : item
                                            )
                                          )
                                        }
                                        className={`w-8 h-8 rounded-lg overflow-hidden border-2 transition-all cursor-pointer p-0.5 bg-[#09090B] ${
                                          isLinked
                                            ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40 scale-105'
                                            : 'border-neutral-700 opacity-70 hover:opacity-100'
                                        }`}
                                        title={`ربط الصورة ${imgIdx + 1} بالخيار ${opt.name}`}
                                      >
                                        <img src={imgUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Description */}
              <div>
                <label className="block text-neutral-300 font-bold mb-1.5">
                  وصف ومواصفات المنتج للزبائن
                </label>
                <textarea
                  rows={3}
                  placeholder="اكتب مواصفات المنتج، الألوان، أو مميزات الخامة..."
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none resize-none"
                />
              </div>

              {/* Featured in Marquee Strip Checkbox */}
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] cursor-pointer transition-all">
                <input
                  type="checkbox"
                  checked={newIsFeaturedInStrip}
                  onChange={(e) => setNewIsFeaturedInStrip(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37] rounded cursor-pointer"
                />
                <span className="text-xs font-bold text-neutral-100 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                  <span>عرض هذا المنتج في الشريط المتحرك التفاعلي بالصفحة الرئيسية</span>
                </span>
              </label>

              <button
                type="submit"
                disabled={isCompressing}
                className="w-full py-3.5 font-bold text-black gold-gradient-bg rounded-xl hover:brightness-110 shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 fill-black" />
                <span>نشر وعرض المنتج في المتجر الآن</span>
              </button>
            </form>
          </div>
        )}

        {/* ================= TAB 4: PRODUCT LISTS & COLLECTIONS ================= */}
        {activeTab === 'lists' && (
          <div key="tab-lists" className="animate-mac-tab">
            <ProductListsManager
              lists={productLists}
              products={products}
              allCategories={allCategories}
              onAddList={onAddList}
              onUpdateList={onUpdateList}
              onDeleteList={onDeleteList}
              onReorderLists={onReorderLists}
              onAddCategories={onAddCategories}
              onDeleteCategory={onDeleteCategory}
              onRenameCategory={onRenameCategory}
            />
          </div>
        )}

        {/* ================= TAB: CUSTOMER ACCOUNTS & BLOCKED USERS ================= */}
        {activeTab === 'accounts' && (
          <div key="tab-accounts" className="space-y-5 text-right animate-mac-tab">
            {/* Top Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="bg-[#121218] border border-[#D4AF37]/30 p-4 rounded-xl flex items-center justify-between shadow-xs">
                <div>
                  <span className="text-[11px] text-neutral-400 font-semibold block mb-1">إجمالي الحسابات المسجلة</span>
                  <span className="text-2xl font-bold text-neutral-100 font-mono">{registeredUsers.length}</span>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/35 flex items-center justify-center text-[#D4AF37]">
                  <Users className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-[#121218] border border-emerald-500/40 p-4 rounded-xl flex items-center justify-between shadow-xs">
                <div>
                  <span className="text-[11px] text-neutral-400 font-semibold block mb-1">حسابات نشطة ومتاحة للشراء</span>
                  <span className="text-2xl font-bold text-emerald-300 font-mono">{activeUsersList.length}</span>
                </div>
                <div className="w-10 h-10 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-center text-emerald-600">
                  <UserCheck className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-[#121218] border border-red-500/40 p-4 rounded-xl flex items-center justify-between shadow-xs">
                <div>
                  <span className="text-[11px] text-neutral-400 font-semibold block mb-1">حسابات محظورة من الطلب</span>
                  <span className="text-2xl font-bold text-red-600 font-mono">{blockedUsersList.length}</span>
                </div>
                <div className="w-10 h-10 rounded-lg bg-red-950/60 border border-red-500/40 flex items-center justify-center text-red-500">
                  <Ban className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {/* Search in customers */}
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    placeholder="ابحث بالاسم، أو رقم الهاتف، أو البريد الإلكتروني..."
                    value={userSearchTerm}
                    onChange={(e) => setUserSearchTerm(e.target.value)}
                    className="w-full pr-9 pl-4 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-xs text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37]"
                  />
                  <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-2.5 pointer-events-none" />
                  {userSearchTerm && (
                    <button
                      onClick={() => setUserSearchTerm('')}
                      className="absolute left-3 top-2.5 text-neutral-400 hover:text-neutral-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Sub-tabs: All / Active / Blocked */}
                <div className="flex items-center gap-1 bg-[#09090B] p-1 rounded-xl border border-[#D4AF37]/25 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setUserFilterTab('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      userFilterTab === 'all'
                        ? 'gold-gradient-bg text-black shadow-xs'
                        : 'text-neutral-400 hover:text-[#E8C96D]'
                    }`}
                  >
                    الكل ({registeredUsers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserFilterTab('active')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      userFilterTab === 'active'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-neutral-400 hover:text-emerald-300'
                    }`}
                  >
                    النشطة ({activeUsersList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserFilterTab('blocked')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      userFilterTab === 'blocked'
                        ? 'bg-red-600 text-white shadow-xs'
                        : 'text-neutral-400 hover:text-red-300'
                    }`}
                  >
                    المحظورين ({blockedUsersList.length})
                  </button>
                </div>
              </div>
            </div>

            {/* Users List */}
            {filteredUsers.length === 0 ? (
              <div className="py-14 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/30 rounded-2xl shadow-xs">
                <Users className="w-12 h-12 text-[#D4AF37] mx-auto" />
                <h4 className="text-base font-bold text-neutral-100">لا توجد حسابات مطابقة للبحث</h4>
                <p className="text-xs text-neutral-400">
                  {userFilterTab === 'blocked' 
                    ? 'لا توجد أي حسابات محظورة حالياً في المتجر. كافة الزبائن لديهم صلاحية الشراء والطلب.' 
                    : 'لم يتم العثور على حسابات مسجلة بهذه البيانات.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredUsers.map((usr) => {
                  const customerOrdersCount = (orders || []).filter(
                    (o) => o?.customer?.phone === usr.phone || o?.customer?.contact === usr.email
                  ).length;

                  return (
                    <div
                      key={usr.id}
                      className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-all shadow-xs ${
                        usr.isBlocked
                          ? 'border-red-300 bg-red-950/60/40'
                          : 'bg-[#121218] border-[#D4AF37]/30 hover:border-[#D4AF37]'
                      }`}
                    >
                      {/* Customer Card Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-bold text-sm ${
                            usr.isBlocked
                              ? 'bg-red-950/60 border border-red-500/40 text-red-300'
                              : 'bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D]'
                          }`}>
                            {usr.name ? usr.name.slice(0, 2).toUpperCase() : 'LC'}
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                              <span>{usr.name}</span>
                              {usr.isBlocked && (
                                <span className="px-2 py-0.5 text-[10px] font-bold text-red-300 bg-red-950/60 border border-red-500/40 rounded-full flex items-center gap-1">
                                  <Ban className="w-3 h-3" />
                                  <span>محظور</span>
                                </span>
                              )}
                            </h4>
                            <span className="text-[11px] text-neutral-400 block font-mono dir-ltr text-right">
                              انضم: {formatDateTime(usr.createdAt)}
                            </span>
                          </div>
                        </div>

                        <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/30 font-mono">
                          {customerOrdersCount} {customerOrdersCount === 1 ? 'طلب' : 'طلبات'}
                        </span>
                      </div>

                      {/* Customer Info Box */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-[#09090B] p-3 rounded-xl border border-[#D4AF37]/20">
                        <div className="flex items-center gap-2 text-neutral-300">
                          <Phone className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span className="font-mono dir-ltr font-bold text-neutral-100">{usr.phone}</span>
                        </div>
                        <div className="flex items-center gap-2 text-neutral-300 truncate">
                          <Mail className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span className="font-mono dir-ltr truncate text-neutral-300" title={usr.email || 'حساب برقم الهاتف'}>
                            {usr.email && usr.email.trim() ? usr.email : 'حساب برقم الهاتف'}
                          </span>
                        </div>
                      </div>

                      {/* Block Reason Note if blocked */}
                      {usr.isBlocked && usr.blockReason && (
                        <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold block text-[11px] text-red-800">سبب الحظر:</span>
                            <span className="text-xs">{usr.blockReason}</span>
                          </div>
                        </div>
                      )}

                      {/* Action Buttons */}
                      <div className="pt-2 border-t border-[#D4AF37]/20 flex items-center justify-between gap-2">
                        {usr.isBlocked ? (
                          <button
                            type="button"
                            onClick={() => handleUnblockUser(usr)}
                            className="flex-1 py-2 px-3 rounded-lg bg-emerald-950/60 hover:bg-emerald-100 text-emerald-300 border border-emerald-500/40 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-4 h-4" />
                            <span>فك الحظر واستعادة الحساب</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setBlockingUser(usr);
                              setBlockReasonInput('عدم الجدية وتكرار إلغاء الطلبات عند التسليم');
                            }}
                            className="flex-1 py-2 px-3 rounded-lg bg-red-950/60 hover:bg-red-100 text-red-300 border border-red-500/40 hover:border-red-300 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                            <span>حظر هذا الحساب من الطلب</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!usr || !usr.id) return;
                            setUserToDelete(usr);
                          }}
                          className="py-2 px-3 rounded-lg bg-red-950/60 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                          title="حذف هذا الحساب نهائياً"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>حذف الحساب</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB: STAFF & MANAGERS MANAGEMENT ================= */}
        {activeTab === 'staff' && (
          <div key="tab-staff" className="space-y-6 animate-mac-tab text-right">
            
            {/* Header with Title and Add Button */}
            <div className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-neutral-100">فريق إدارة وموظفي متجر LC</h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/35">
                    {staffMembers.length} موظف ومدير
                  </span>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  يمكنك تغيير الرمز السري لحسابك بشرط إدخال الرمز القديم. كما يمكن للمدير العام إضافة موظفين، وتعديل رموزهم، وحذف حساباتهم.
                </p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setSelfOldPin('');
                    setSelfNewPin('');
                    setSelfConfirmPin('');
                    setSelfPinError(null);
                    setIsSelfChangePinOpen(true);
                  }}
                  className="py-2.5 px-4 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs active:scale-95 transition-all shadow-xs flex items-center gap-2 cursor-pointer shrink-0"
                >
                  <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                  <span>تغيير رمز حسابي الحالي 🔑</span>
                </button>

                {isMainAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewStaffName('');
                      setNewStaffPin('');
                      setNewStaffConfirmPin('');
                      setNewStaffRole('manager');
                      setIsAddStaffModalOpen(true);
                    }}
                    className="py-2.5 px-4 rounded-xl gold-gradient-bg text-black font-bold text-xs hover:brightness-110 active:scale-95 transition-all shadow-md flex items-center gap-2 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-4 h-4 text-black" />
                    <span>إضافة مدير أو موظف جديد +</span>
                  </button>
                )}
              </div>
            </div>

            {/* Active Session & Device Push Notifications Info Box */}
            <div className="bg-[#121218] border border-[#D4AF37]/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1 text-right">
                <div className="flex items-center gap-2 flex-wrap">
                  <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
                  <span className="text-sm font-bold text-neutral-100">
                    أنت مسجل حالياً باسم: <span className="text-[#E8C96D] font-mono">{currentStaffSession?.name || 'المدير العام'}</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-bold">
                    جلسة نشطة ومحفوظة ✓
                  </span>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  الجلسة محفوظة دائماً على هذا الجهاز. يمكنك تغيير رمز المرور السري الخاص بحسابك في أي وقت بالضغط على الزر بالأعلى.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelfOldPin('');
                    setSelfNewPin('');
                    setSelfConfirmPin('');
                    setSelfPinError(null);
                    setIsSelfChangePinOpen(true);
                  }}
                  className="px-3.5 py-2 bg-[#1C1A13] border border-[#D4AF37]/45 text-[#E8C96D] hover:bg-[#242430] active:scale-95 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                >
                  <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                  <span>تغيير رمزي السري</span>
                </button>

                <button
                  type="button"
                  disabled={bgPushBusy}
                  onClick={handleEnableBackgroundPush}
                  className={`px-3.5 py-2 border active:scale-95 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs disabled:opacity-50 ${
                    bgPushState.subscribed
                      ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-300 hover:bg-emerald-900/60'
                      : 'bg-[#1C1A13] border-[#D4AF37]/45 text-[#E8C96D] hover:bg-[#242430]'
                  }`}
                >
                  {bgPushBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
                  <span>{bgPushState.subscribed ? 'إشعارات الخلفية مفعّلة' : 'تفعيل إشعارات الخلفية'}</span>
                </button>

                <button
                  type="button"
                  disabled={bgPushBusy}
                  onClick={async () => {
                    if (bgPushState.subscribed && bgPushState.serverConfigured) {
                      await handleTestBackgroundPush();
                      return;
                    }
                    const granted = await requestNotificationPermission();
                    if (granted) {
                      await sendDeviceNotification('🛍️ طلب جديد تجريبي لمتجر LC!', {
                        body: 'طلب جديد بقيمة 115,000 د.ع من الزبون (علي الكرخي) - بغداد، الكرادة.',
                        type: 'order_new'
                      });
                      showToast('تم إرسال إشعار تجريبي لهاتفك بنجاح 🔔');
                    } else {
                      showToast('يرجى السماح بالإشعارات من إعدادات المتصفح');
                    }
                  }}
                  className="px-3.5 py-2 bg-[#09090B] border border-[#D4AF37]/35 text-neutral-300 hover:text-[#E8C96D] hover:bg-[#1C1A13] active:scale-95 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs disabled:opacity-50"
                >
                  <Smartphone className="w-4 h-4 text-[#D4AF37]" />
                  <span>اختبار رنة الإشعار</span>
                </button>
              </div>
            </div>

            {/* Staff Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {staffMembers.map((member) => {
                const isCurrent =
                  currentStaffSession &&
                  (currentStaffSession.id === member.id ||
                    currentStaffSession.name.trim().toLowerCase() === member.name.trim().toLowerCase());

                return (
                  <div
                    key={member.id}
                    className={`p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-4 bg-[#121218] ${
                      isCurrent
                        ? 'border-2 border-[#D4AF37] shadow-md'
                        : 'border-[#D4AF37]/30 hover:border-[#D4AF37] shadow-xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-[#1C1A13] border border-[#D4AF37]/45 flex items-center justify-center text-lg font-bold text-[#E8C96D] shadow-xs shrink-0">
                          {member.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-neutral-100">{member.name}</h3>
                            {isCurrent && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#D4AF37] text-black font-extrabold shadow-xs">
                                أنت
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#E8C96D] font-bold">
                            {member.role === 'admin' ? 'مدير عام (صلاحيات كاملة)' : 'مشرف إدارة ومبيعات'}
                          </span>
                        </div>
                      </div>

                      {/* Action Buttons based on Role & Current Session */}
                      <div className="flex items-center gap-1.5">
                        {/* If current member, show Change My PIN button */}
                        {isCurrent && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelfOldPin('');
                              setSelfNewPin('');
                              setSelfConfirmPin('');
                              setSelfPinError(null);
                              setIsSelfChangePinOpen(true);
                            }}
                            title="تغيير الرمز السري لحسابي"
                            className="px-2.5 py-1.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] text-xs font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95 shadow-xs"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                            <span>تغيير رمزي</span>
                          </button>
                        )}

                        {/* If Main Admin and NOT current member, show Admin Reset PIN & Delete buttons */}
                        {isMainAdmin && !isCurrent && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminResetMember(member);
                                setAdminNewPinInput('');
                                setAdminConfirmPinInput('');
                                setAdminResetPinError(null);
                              }}
                              title="تغيير وإعادة تعيين رمز هذا الموظف"
                              className="p-2 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[#E8C96D] transition-all cursor-pointer active:scale-95 shadow-xs"
                            >
                              <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setStaffToDelete(member)}
                              title="حذف هذا الموظف"
                              className="p-2 rounded-xl bg-red-950/60 border border-red-500/40 text-red-600 hover:bg-red-600 hover:text-white transition-all cursor-pointer active:scale-95"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#D4AF37]/20 text-[11px] text-neutral-400 space-y-1">
                      <div className="flex items-center justify-between">
                        <span>تاريخ الإضافة:</span>
                        <span className="text-neutral-200 font-mono font-semibold">
                          {new Date(member.createdAt).toLocaleDateString('ar-IQ')}
                        </span>
                      </div>
                      {member.lastLoginAt && (
                        <div className="flex items-center justify-between">
                          <span>آخر تسجيل دخول:</span>
                          <span className="text-neutral-200 font-mono font-semibold">
                            {new Date(member.lastLoginAt).toLocaleDateString('ar-IQ')} {new Date(member.lastLoginAt).toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

          </div>
        )}

        {/* ================= TAB: IMMUTABLE STAFF & MANAGER ORDER AUDIT LOG ================= */}
        {activeTab === 'audit' && (() => {
          const actorOptions = Array.from(
            new Set([
              ...staffMembers.map((m) => m.name).filter(Boolean),
              ...auditLogs.map((l) => l.actorName).filter(Boolean)
            ])
          );

          const filteredAuditLogs = auditLogs.filter((log) => {
            if (auditActionFilter !== 'all' && log.action !== auditActionFilter) return false;
            if (auditActorFilter !== 'all' && log.actorName.trim() !== auditActorFilter.trim()) return false;
            if (auditSearchTerm.trim()) {
              const q = auditSearchTerm.trim().toLowerCase();
              const hay = `${log.orderNumber} ${log.actorName} ${log.customerName} ${log.customerPhone} ${log.itemsSummary} ${log.note || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          const getActionMeta = (action: OrderAuditAction) => {
            switch (action) {
              case 'approved':
                return {
                  label: 'موافقة على الطلب',
                  badgeClass: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40',
                  icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                };
              case 'rejected':
                return {
                  label: 'رفض الطلب',
                  badgeClass: 'bg-red-950/60 text-red-300 border-red-500/40',
                  icon: <XCircle className="w-3.5 h-3.5 text-red-400" />
                };
              case 'returned':
                return {
                  label: 'تم الإرجاع للمخزون',
                  badgeClass: 'bg-orange-950/60 text-orange-300 border-orange-500/40',
                  icon: <RotateCcw className="w-3.5 h-3.5 text-orange-400" />
                };
              case 'deleted':
                return {
                  label: 'حذف الطلب',
                  badgeClass: 'bg-rose-950/70 text-rose-300 border-rose-500/50',
                  icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                };
              case 'delivered':
                return {
                  label: 'تم التوصيل واستلام الكاش',
                  badgeClass: 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37]/50',
                  icon: <Banknote className="w-3.5 h-3.5 text-[#D4AF37]" />
                };
              case 'price_adjusted':
                return {
                  label: 'تعديل سعر الطلب',
                  badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
                  icon: <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                };
            }
          };

          return (
            <div key="tab-audit" className="space-y-5 animate-mac-tab text-right">
              {/* Security Banner Header */}
              <div className="bg-[#121218] border border-[#D4AF37]/40 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold text-neutral-100">سجل رقابة الموظفين والمدير</h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/60 text-emerald-300 border border-emerald-500/40">
                      <Lock className="w-3 h-3" />
                      <span>محمي ولا يمكن تعديله أو حذفه</span>
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400 leading-relaxed max-w-2xl">
                    توثيق آلي غير قابل للتلاعب لكل طلب يتم قبولُه أو رفضه أو حذفه أو تسليمه أو تعديل سعره مع اسم الموظف أو المدير. يتم تحميل السجل عند فتح الخانة فقط (25 سجلاً في كل صفحة) بدون استهلاك مساحة كاش المتجر.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={loadAuditLogsInitial}
                  disabled={auditLogsLoading}
                  className="py-2.5 px-4 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs active:scale-95 transition-all shadow-xs flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <RotateCcw className={`w-4 h-4 text-[#D4AF37] ${auditLogsLoading ? 'animate-spin' : ''}`} />
                  <span>{auditLogsLoading ? 'جاري التحميل...' : 'تحديث السجل'}</span>
                </button>
              </div>

              {/* Filters & Search Bar */}
              <div className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-4 space-y-3 shadow-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Search */}
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="ابحث برقم الطلب أو اسم الموظف أو الزبون..."
                      value={auditSearchTerm}
                      onChange={(e) => setAuditSearchTerm(e.target.value)}
                      className="w-full pr-9 pl-4 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-xs text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37]"
                    />
                    <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-2.5 pointer-events-none" />
                    {auditSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setAuditSearchTerm('')}
                        className="absolute left-3 top-2.5 text-neutral-400 hover:text-neutral-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Actor / Staff Filter */}
                  <div>
                    <select
                      value={auditActorFilter}
                      onChange={(e) => setAuditActorFilter(e.target.value)}
                      className="w-full bg-[#09090B] border border-[#D4AF37]/35 rounded-xl px-3 py-2 text-xs text-neutral-100 font-semibold outline-none focus:border-[#D4AF37] cursor-pointer"
                    >
                      <option value="all" className="bg-[#121218] text-neutral-100">جميع الموظفين والمدير</option>
                      {actorOptions.map((actorName) => (
                        <option key={actorName} value={actorName} className="bg-[#121218] text-neutral-100">
                          {actorName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between md:justify-end text-xs text-neutral-400 px-1">
                    <span>
                      المعروض: <strong className="text-[#E8C96D] font-mono">{filteredAuditLogs.length}</strong> من أصل <strong className="text-neutral-200 font-mono">{auditLogs.length}</strong> محمّل
                    </span>
                  </div>
                </div>

                {/* Action Type Pills */}
                <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#D4AF37]/20">
                  {[
                    { id: 'all', label: 'كافة الحركات' },
                    { id: 'approved', label: 'الموافقات' },
                    { id: 'rejected', label: 'الرفض' },
                    { id: 'returned', label: 'تم الإرجاع' },
                    { id: 'deleted', label: 'الحذف' },
                    { id: 'delivered', label: 'التسليم والكاش' },
                    { id: 'price_adjusted', label: 'تعديل الأسعار' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAuditActionFilter(tab.id as 'all' | OrderAuditAction)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        auditActionFilter === tab.id
                          ? 'gold-gradient-bg text-black border border-[#D4AF37] shadow-xs'
                          : 'bg-[#09090B] text-neutral-300 hover:text-[#E8C96D] border border-[#D4AF37]/25'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Error State */}
              {auditLogsError && (
                <div className="p-4 rounded-xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs font-bold flex items-center justify-between gap-2">
                  <span>{auditLogsError}</span>
                  <button
                    type="button"
                    onClick={loadAuditLogsInitial}
                    className="px-3 py-1 rounded-lg bg-red-600 text-white text-[11px] cursor-pointer"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              )}

              {/* Loading State */}
              {auditLogsLoading ? (
                <div className="py-16 text-center space-y-3 bg-[#121218] border border-[#D4AF37]/30 rounded-2xl">
                  <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin mx-auto" />
                  <p className="text-xs text-neutral-300 font-semibold">جاري جلب سجل حركات الموظفين والمدير مباشرة...</p>
                </div>
              ) : filteredAuditLogs.length === 0 ? (
                <div className="py-14 text-center space-y-2.5 bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-6">
                  <ShieldCheck className="w-10 h-10 text-[#D4AF37]/60 mx-auto" />
                  <h4 className="text-sm font-bold text-neutral-100">لا توجد حركات مسجلة مطابقة حالياً</h4>
                  <p className="text-xs text-neutral-400 max-w-md mx-auto">
                    أي طلب تتم الموافقة عليه أو رفضه أو حذفه من الآن فصاعداً سيتوثق هنا تلقائياً باسم الموظف أو المدير ولا يمكن لأي شخص تغييره أو مسحه.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredAuditLogs.map((log) => {
                    const meta = getActionMeta(log.action);
                    return (
                      <div
                        key={log.id}
                        className="bg-[#121218] border border-[#D4AF37]/30 rounded-2xl p-4 space-y-2.5 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#D4AF37]/15">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${meta.badgeClass}`}>
                              {meta.icon}
                              <span>{meta.label}</span>
                            </span>

                            <span className="font-mono text-xs font-bold text-[#E8C96D] bg-[#1C1A13] border border-[#D4AF37]/35 px-2.5 py-1 rounded-lg dir-ltr">
                              #{log.orderNumber}
                            </span>

                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#09090B] border border-[#D4AF37]/40 text-xs font-bold text-neutral-100">
                              <span>👤</span>
                              <span>{log.actorName}</span>
                              <span className={`text-[10px] px-1.5 py-0.2 rounded ${
                                log.actorRole === 'admin'
                                  ? 'bg-[#D4AF37]/20 text-[#E8C96D]'
                                  : 'bg-sky-950/60 text-sky-300'
                              }`}>
                                {log.actorRole === 'admin' ? 'مدير' : 'موظف'}
                              </span>
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                            <Clock className="w-3.5 h-3.5 text-[#D4AF37]/70" />
                            <span>{formatDateTime(log.createdAt)}</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <div className="text-neutral-300">
                            <span className="text-neutral-500">الزبون: </span>
                            <strong className="text-neutral-100">{log.customerName || 'غير محدد'}</strong>
                            {log.customerPhone && (
                              <span className="text-[#E8C96D] font-mono mr-2 dir-ltr">({log.customerPhone})</span>
                            )}
                          </div>
                          <div className="text-neutral-300 truncate" title={log.itemsSummary}>
                            <span className="text-neutral-500">المنتجات: </span>
                            <span className="text-neutral-200">{log.itemsSummary}</span>
                          </div>
                          <div className="text-left sm:text-left">
                            <span className="text-neutral-500 ml-1">القيمة:</span>
                            <strong className="font-mono text-[#E8C96D]">
                              {formatPrice(log.totalIQD, 'IQD')}
                            </strong>
                          </div>
                        </div>

                        {log.note && (
                          <div className="text-[11px] bg-[#09090B] border border-[#D4AF37]/20 rounded-xl px-3 py-2 text-neutral-300">
                            <span className="text-[#E8C96D] font-bold ml-1">التفاصيل / السبب:</span>
                            <span>{log.note}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Pagination Load More */}
                  {auditLogsHasMore && (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={loadMoreAuditLogs}
                        disabled={auditLogsLoadingMore}
                        className="px-6 py-2.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs transition-all cursor-pointer disabled:opacity-50 inline-flex items-center gap-2"
                      >
                        {auditLogsLoadingMore && <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />}
                        <span>{auditLogsLoadingMore ? 'جاري تحميل أقدم السجلات...' : 'عرض 25 سجل أقدم'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

      </div>

      {/* Modal: Add New Staff Member */}
      {isAddStaffModalOpen && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65 overflow-y-auto"
          onClick={() => setIsAddStaffModalOpen(false)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-[#D4AF37]/45 rounded-2xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#D4AF37]" />
                <span>إضافة مدير أو موظف جديد للإدارة</span>
              </h3>
              <button
                onClick={() => setIsAddStaffModalOpen(false)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddNewStaff} className="space-y-3.5 text-xs text-right">
              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  اسم الموظف / المدير <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثال: أحمد حميد"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  الرمز السري للدخول (PIN) <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  placeholder="أدخل رمز سري من 4 أرقام أو حروف"
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  تأكيد الرمز السري <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  placeholder="أعد كتابة الرمز للتأكيد"
                  value={newStaffConfirmPin}
                  onChange={(e) => setNewStaffConfirmPin(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  نوع الصلاحية
                </label>
                <select
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value as 'admin' | 'manager')}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 outline-none focus:border-[#D4AF37]"
                >
                  <option value="manager" className="bg-[#121218] text-neutral-100">مشرف مبيعات وتجهيز طلبات</option>
                  <option value="admin" className="bg-[#121218] text-neutral-100">مدير عام (كامل الصلاحيات)</option>
                </select>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddStaffModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/30 text-neutral-300 hover:text-neutral-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isStaffActionLoading}
                  className="px-5 py-2.5 rounded-xl gold-gradient-bg text-black font-bold shadow-md hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  {isStaffActionLoading ? 'جاري الحفظ...' : 'حفظ وإضافة الموظف'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Confirm Delete Staff Member */}
      {staffToDelete && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65"
          onClick={() => setStaffToDelete(null)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-red-500/40 rounded-2xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-red-950/60 border border-red-500/40 flex items-center justify-center text-red-600 mx-auto">
              <UserMinus className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-base font-bold text-neutral-100">
                تأكيد حذف حساب الموظف ({staffToDelete.name})
              </h3>
              <p className="text-xs text-neutral-400 leading-relaxed">
                هل أنت متأكد من رغبتك في حذف هذا الحساب؟ سيتم إلغاء صلاحياته فوراً وإخراجه من لوحة التحكم، ولن يتمكن من الدخول مجدداً إلا بعد إنشاء حساب جديد له.
              </p>
            </div>

            <div className="pt-3 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setStaffToDelete(null)}
                className="px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/30 text-neutral-300 hover:text-neutral-100 text-xs font-semibold cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={isStaffActionLoading}
                onClick={handleConfirmDeleteStaff}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-lg transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                {isStaffActionLoading ? 'جاري الحذف...' : 'تأكيد الحذف نهائياً'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Employee Self Change PIN (Requires Old PIN) */}
      {isSelfChangePinOpen && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65 overflow-y-auto"
          onClick={() => setIsSelfChangePinOpen(false)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-[#D4AF37]/45 rounded-2xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                <span>تغيير الرمز السري لحسابي ({currentStaffSession?.name || 'المدير'})</span>
              </h3>
              <button
                onClick={() => setIsSelfChangePinOpen(false)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-neutral-400 leading-relaxed">
              يشترط إدخال الرمز السري القديم المعتمد حالياً، ثم كتابة الرمز السري الجديد وتأكيده بالمثل.
            </p>

            {selfPinError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{selfPinError}</span>
              </div>
            )}

            <form onSubmit={handleSelfChangePin} className="space-y-3.5 text-xs text-right">
              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  الرمز السري القديم / الحالي <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type={showSelfPins ? 'text' : 'password'}
                  required
                  placeholder="أدخل الرمز السري القديم"
                  value={selfOldPin}
                  onChange={(e) => setSelfOldPin(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono tracking-wider"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  الرمز السري الجديد (4 أرقام أو أكثر) <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type={showSelfPins ? 'text' : 'password'}
                  required
                  minLength={4}
                  placeholder="أدخل الرمز السري الجديد"
                  value={selfNewPin}
                  onChange={(e) => setSelfNewPin(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono tracking-wider"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  تأكيد الرمز السري الجديد <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type={showSelfPins ? 'text' : 'password'}
                  required
                  minLength={4}
                  placeholder="أعد كتابة الرمز الجديد للتأكيد"
                  value={selfConfirmPin}
                  onChange={(e) => setSelfConfirmPin(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono tracking-wider"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="show-self-pins-toggle"
                  checked={showSelfPins}
                  onChange={(e) => setShowSelfPins(e.target.checked)}
                  className="rounded accent-[#D4AF37] cursor-pointer"
                />
                <label htmlFor="show-self-pins-toggle" className="text-neutral-400 text-[11px] cursor-pointer">
                  إظهار الأرقام أثناء الكتابة
                </label>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsSelfChangePinOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/30 text-neutral-300 hover:text-neutral-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isStaffActionLoading}
                  className="px-5 py-2.5 rounded-xl gold-gradient-bg text-black font-bold shadow-md hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isStaffActionLoading && <Loader2 className="w-4 h-4 animate-spin text-black" />}
                  <span>{isStaffActionLoading ? 'جاري التحديث...' : 'حفظ وتأكيد الرمز الجديد 🔑'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Main Admin Reset Employee PIN directly */}
      {adminResetMember && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65 overflow-y-auto"
          onClick={() => setAdminResetMember(null)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-[#D4AF37]/45 rounded-2xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                <span>تعديل الرمز السري للموظف ({adminResetMember.name})</span>
              </h3>
              <button
                onClick={() => setAdminResetMember(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/35 text-xs text-[#E8C96D]">
              بصفتك المدير العام، يمكنك تعيين رمز سري جديد مباشر لـ <strong>{adminResetMember.name}</strong> ليستخدمه في تسجيل الدخول القادم.
            </div>

            {adminResetPinError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{adminResetPinError}</span>
              </div>
            )}

            <form onSubmit={handleAdminResetStaffPin} className="space-y-3.5 text-xs text-right">
              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  الرمز السري الجديد للموظف <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  placeholder="أدخل رمز سري جديد للموظف"
                  value={adminNewPinInput}
                  onChange={(e) => setAdminNewPinInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono tracking-wider"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-bold mb-1">
                  تأكيد الرمز السري الجديد <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  placeholder="أعد كتابة الرمز للتأكيد"
                  value={adminConfirmPinInput}
                  onChange={(e) => setAdminConfirmPinInput(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-[#D4AF37] font-mono tracking-wider"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdminResetMember(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/30 text-neutral-300 hover:text-neutral-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isStaffActionLoading}
                  className="px-5 py-2.5 rounded-xl gold-gradient-bg text-black font-bold shadow-md hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isStaffActionLoading && <Loader2 className="w-4 h-4 animate-spin text-black" />}
                  <span>{isStaffActionLoading ? 'جاري التحديث...' : 'تحديث رمز الموظف سحابياً 🔑'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Edit Product Modal - Rendered via Portal on document.body so it ALWAYS opens fixed in the center of the user's screen viewport */}
      {editingProduct && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65"
          onClick={() => setEditingProduct(null)}
        >
          <div 
            className="w-full max-w-lg bg-[#121218] border-2 border-[#D4AF37]/55 rounded-2xl p-5 sm:p-6 text-right space-y-4 shadow-2xl max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20 sticky top-0 bg-[#121218] z-10">
              <h3 className="text-sm font-bold text-neutral-100">تعديل بيانات ومخزون وصور المنتج</h3>
              <button
                onClick={() => setEditingProduct(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditProduct} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1">اسم المنتج</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full px-3 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-lg text-neutral-100 outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">السعر بالدينار العراقي (د.ع)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  required
                  placeholder="مثال: 25000"
                  value={editPriceInput}
                  onChange={(e) => setEditPriceInput(normalizeDigitsOnly(e.target.value))}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-lg text-neutral-100 font-mono text-base sm:text-xs text-left outline-none focus:border-[#D4AF37]"
                />
                <span className="text-[10px] text-[#E8C96D] font-bold block mt-1">
                  يظهر للزبون: {(Number(editPriceInput) || 0).toLocaleString('en-US')} د.ع
                </span>
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">
                  سعر التكلفة / الشراء عليك (د.ع) <span className="text-neutral-400 font-normal">(اختياري — لا يظهر للزبون)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="مثال: 15000 (اختياري)"
                  value={editCostPriceInput}
                  onChange={(e) => setEditCostPriceInput(normalizeDigitsOnly(e.target.value))}
                  className="w-full px-3 py-2.5 bg-[#09090B] border border-amber-500/35 rounded-lg text-neutral-100 font-mono text-base sm:text-xs text-left outline-none focus:border-amber-400"
                />
                {Number(editCostPriceInput) > 0 ? (
                  <span className="text-[10px] font-bold block mt-1">
                    <span className="text-amber-300">
                      عليك: {Number(editCostPriceInput).toLocaleString('en-US')} د.ع
                    </span>
                    <span className="text-neutral-500 mx-1.5">·</span>
                    <span className={(Number(editPriceInput) || 0) - Number(editCostPriceInput) >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                      صافي الربح للقطعة: {((Number(editPriceInput) || 0) - Number(editCostPriceInput)).toLocaleString('en-US')} د.ع
                    </span>
                  </span>
                ) : (
                  <span className="text-[10px] text-neutral-400 block mt-1">
                    يُستخدم لحساب صافي الربح والفلوس الدافعها في قسم الأرباح فقط.
                  </span>
                )}
              </div>

              {/* Lists & Category Selection in edit modal */}
              <div className="bg-[#09090B] p-3 rounded-xl border border-[#D4AF37]/25 space-y-3">
                {/* 1. Product Lists */}
                <div className="space-y-1.5">
                  <label className="block text-neutral-300 font-semibold">القوائم والمجموعات لهذا المنتج:</label>
                  {productLists && productLists.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {productLists.map((list) => {
                        const isIncluded = list.productIds.includes(editingProduct.id);
                        return (
                          <button
                            type="button"
                            key={list.id}
                            onClick={() => {
                              if (isIncluded) {
                                onUpdateList({
                                  ...list,
                                  productIds: list.productIds.filter((id) => id !== editingProduct.id)
                                });
                              } else {
                                onUpdateList({
                                  ...list,
                                  productIds: [...list.productIds, editingProduct.id]
                                });
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                              isIncluded
                                ? 'gold-gradient-bg text-black border-[#D4AF37] font-bold'
                                : 'bg-[#121218] text-neutral-300 border-[#D4AF37]/30 hover:text-[#E8C96D]'
                            }`}
                          >
                            <span>{isIncluded ? '✓' : '+'}</span>
                            <span>{list.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-neutral-400">
                      لا توجد قوائم مضافة حالياً. يمكنك إنشاء قوائم من تبويب (الأقسام والقوائم).
                    </p>
                  )}
                </div>

                {/* 2. Product Category Selector & Custom Input */}
                <div className="space-y-1.5 pt-2.5 border-t border-[#D4AF37]/20">
                  <label className="block text-neutral-300 font-semibold">القسم أو التصنيف لهذا المنتج:</label>

                  {/* Categories linked to the lists this product belongs to */}
                  {(() => {
                    const linkedLists = (productLists || []).filter((l) =>
                      l.productIds.includes(editingProduct.id)
                    );
                    const linkedListCats = Array.from(
                      new Set(linkedLists.flatMap((l) => l.categories || []).filter(Boolean))
                    );
                    if (linkedListCats.length === 0) return null;
                    return (
                      <div className="space-y-1 pb-1">
                        <span className="text-[10px] text-neutral-400 block">
                          أقسام القوائم المحددة للمنتج:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {linkedListCats.map((cat) => (
                            <button
                              type="button"
                              key={`linked-${cat}`}
                              onClick={() => setEditCategoryInput(cat)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                                editCategoryInput.trim() === cat
                                  ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                                  : 'bg-[#121218] text-[#E8C96D] border-[#D4AF37]/35 hover:border-[#D4AF37]'
                              }`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* All Store Categories */}
                  {allCategories && allCategories.length > 0 && (
                    <div className="space-y-1 pb-1">
                      <span className="text-[10px] text-neutral-400 block">
                        أقسام المتجر المتوفرة (انقر للاختيار المباشر):
                      </span>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-[#121218] rounded-xl border border-[#D4AF37]/30">
                        {allCategories.map((cat) => (
                          <button
                            type="button"
                            key={`edit-cat-${cat}`}
                            onClick={() => setEditCategoryInput(cat)}
                            className={`px-2 py-0.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                              editCategoryInput.trim() === cat
                                ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                                : 'bg-[#1C1A13] text-[#E8C96D] border-[#D4AF37]/35 hover:border-[#D4AF37]'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <input
                    type="text"
                    maxLength={100}
                    placeholder="أو اكتب اسم قسم جديد أو معدل للمنتج..."
                    value={editCategoryInput}
                    onChange={(e) => setEditCategoryInput(e.target.value)}
                    className="w-full px-3 py-2 bg-[#121218] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none"
                  />
                </div>
              </div>

              {/* Edit Images List */}
              <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/30 space-y-3">
                {(() => {
                  const editImagesList =
                    editingProduct.images && editingProduct.images.length > 0
                      ? editingProduct.images
                      : editingProduct.image && editingProduct.image !== '/icon.svg' && editingProduct.image !== '/icon-light.svg'
                      ? [editingProduct.image]
                      : [];

                  return (
                    <>
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <label className="text-neutral-200 font-bold text-xs flex items-center gap-1.5">
                          <ImageIcon className="w-4 h-4 text-[#D4AF37]" />
                          <span>صور المنتج ({editImagesList.length}):</span>
                        </label>
                        {editImagesList.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct({
                                ...editingProduct,
                                image: '',
                                images: [],
                                variantOptions: (editingProduct.variantOptions || []).map((v) => ({ ...v, image: undefined }))
                              });
                            }}
                            className="text-[11px] text-red-400 hover:text-white hover:bg-red-600/80 px-2.5 py-1 rounded-lg border border-red-500/30 flex items-center gap-1 font-semibold transition-all cursor-pointer"
                            title="حذف جميع صور هذا المنتج"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>حذف كل الصور ({editImagesList.length})</span>
                          </button>
                        )}
                      </div>

                      {/* Inputs to add more images */}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <label className="flex-1 py-2 px-3 bg-[#121218] hover:bg-[#1C1A13] rounded-lg text-center cursor-pointer text-xs font-semibold text-neutral-100 border border-[#D4AF37]/40 flex items-center justify-center gap-1.5 transition-colors">
                          {isEditCompressing ? <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" /> : <Upload className="w-4 h-4 text-[#D4AF37]" />}
                          <span>{isEditCompressing ? 'جاري الضغط لأقل حجم...' : 'رفع من الاستوديو (ضغط فائق)'}</span>
                          <input
                            type="file"
                            multiple
                            accept="image/*"
                            onChange={handleEditFilesUpload}
                            disabled={isEditCompressing}
                            className="hidden"
                          />
                        </label>

                        <div className="flex-1 flex gap-1.5">
                          <input
                            type="text"
                            inputMode="url"
                            dir="ltr"
                            placeholder="أو الصق رابط صورة مباشر https://..."
                            value={editImageUrlInput}
                            onChange={(e) => {
                              setEditImageUrlInput(e.target.value);
                              if (editImageError) setEditImageError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddEditImageUrl();
                              }
                            }}
                            className="flex-1 px-3 py-2 bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-xs text-neutral-100 placeholder-neutral-400 outline-none text-left"
                          />
                          <button
                            type="button"
                            onClick={handleAddEditImageUrl}
                            className="px-3 py-2 gold-gradient-bg hover:brightness-105 text-black rounded-lg text-xs font-bold cursor-pointer transition-colors shrink-0"
                          >
                            إضافة
                          </button>
                        </div>
                      </div>

                      {editCompressionNote && (
                        <div className="p-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-[11px] font-semibold flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>{editCompressionNote}</span>
                        </div>
                      )}

                      {editImageError && (
                        <div className="p-2 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[11px] flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>{editImageError}</span>
                        </div>
                      )}

                      {/* Grid of Existing Images */}
                      {editImagesList.length === 0 ? (
                        <div className="p-4 rounded-xl bg-[#121218] border border-dashed border-neutral-700 text-center text-xs text-neutral-400">
                          لا توجد صور لهذا المنتج حالياً. اضغط على "رفع صور إضافية" أو أدخل رابط لإضافة صورة.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                          {editImagesList.map((img, idx) => (
                            <div
                              key={`${img}-${idx}`}
                              className={`relative rounded-xl overflow-hidden border-2 ${brokenImageUrls[img] ? 'border-red-500/70' : 'border-[#D4AF37]/40'} bg-[#121218] aspect-square shadow flex flex-col justify-between`}
                            >
                              <img
                                src={img}
                                alt=""
                                referrerPolicy="no-referrer"
                                onLoad={() => {
                                  setEditImageError(null);
                                  if (brokenImageUrls[img]) {
                                    setBrokenImageUrls((prev) => {
                                      const next = { ...prev };
                                      delete next[img];
                                      return next;
                                    });
                                  }
                                }}
                                onError={() => {
                                  const fallbackUrl = tryFallbackImageUrl(img);
                                  if (fallbackUrl && fallbackUrl !== img && editingProduct) {
                                    const updatedList = editImagesList.map((u, i) => (i === idx ? fallbackUrl : u));
                                    setEditingProduct({
                                      ...editingProduct,
                                      image: updatedList[0] || editingProduct.image,
                                      images: updatedList
                                    });
                                    return;
                                  }
                                  setBrokenImageUrls((prev) => ({ ...prev, [img]: true }));
                                  setEditImageError(formatBrokenImageError(img));
                                }}
                                className="w-full h-full object-contain p-2"
                              />
                              {img.startsWith('data:image/') && (
                                <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/40 text-[9px] font-mono font-bold text-emerald-300 pointer-events-none z-10">
                                  {Math.max(1, Math.round(estimateDataUrlBytes(img) / 1024))} KB
                                </div>
                              )}
                              {brokenImageUrls[img] && (
                                <div className="absolute inset-x-1 bottom-6 px-1 py-0.5 rounded bg-red-950/95 border border-red-500/60 text-[9px] font-bold text-red-200 text-center z-10 space-y-0.5">
                                  <div className="truncate">فشل تحميل الرابط</div>
                                  <div dir="ltr" className="text-[8px] text-neutral-300 truncate opacity-85">
                                    {img.replace(/^https?:\/\//i, '')}
                                  </div>
                                </div>
                              )}

                              {/* Always-Visible Delete Button with Touch-Friendly Target */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveEditImage(idx);
                                }}
                                className="absolute top-1.5 left-1.5 w-7 h-7 bg-red-600 hover:bg-red-700 active:scale-90 text-white rounded-lg flex items-center justify-center shadow-lg border border-red-400/40 z-20 transition-transform cursor-pointer"
                                title="حذف هذه الصورة"
                                aria-label="حذف هذه الصورة"
                              >
                                <Trash2 className="w-4 h-4 text-white" />
                              </button>

                              {/* Primary Cover Badge or Set as Cover */}
                              {idx === 0 ? (
                                <span className="absolute top-1.5 right-1.5 bg-[#D4AF37] text-black text-[9px] font-bold px-1.5 py-0.5 rounded shadow z-10 flex items-center gap-0.5">
                                  ★ رئيسية
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSetEditMainImage(idx)}
                                  className="absolute top-1.5 right-1.5 bg-black/80 hover:bg-[#D4AF37] text-neutral-300 hover:text-black text-[9px] font-semibold px-1.5 py-0.5 rounded border border-[#D4AF37]/40 transition-colors z-10 cursor-pointer"
                                  title="تعيين كصورة رئيسية للمنتج"
                                >
                                  تعيين كرئيسية
                                </button>
                              )}

                              {/* Index tag */}
                              <div className="absolute bottom-1 right-1 px-1.5 py-0.5 bg-black/75 rounded text-[9px] font-mono text-neutral-300 pointer-events-none">
                                #{idx + 1}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">وصف المنتج</label>
                <textarea
                  rows={2}
                  value={editingProduct.description}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value, shortDesc: e.target.value })}
                  className="w-full px-3 py-2 bg-[#09090B] border border-[#D4AF37]/35 rounded-lg text-neutral-100 outline-none resize-none focus:border-[#D4AF37]"
                />
              </div>

              {/* Edit Product Stock / Inventory Section */}
              {(() => {
                const editVariants = getProductVariants(editingProduct);
                const editImages =
                  editingProduct.images && editingProduct.images.length > 0
                    ? editingProduct.images
                    : [editingProduct.image].filter(Boolean);

                return (
                  <>
                    <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/30 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Package className="w-4 h-4 text-[#D4AF37]" />
                          <label className="text-neutral-100 font-bold text-xs">
                            الكمية المتوفرة في المخزون (عدد القطع):
                          </label>
                        </div>
                        <span className="text-[11px] font-bold text-[#E8C96D]">
                          {editVariants.length > 0
                            ? `مجموع مخزون الخانات (${editVariants.reduce((s, v) => s + v.stockCount, 0)} قطعة)`
                            : (editingProduct.stockCount ?? 10) > 0
                            ? `متوفر (${editingProduct.stockCount ?? 10} قطعة)`
                            : 'نفذ من المخزون (0)'}
                        </span>
                      </div>

                      {editVariants.length > 0 ? (
                        <div className="p-2.5 rounded-lg bg-[#121218] border border-[#D4AF37]/30 text-[11px] text-[#E8C96D] font-bold flex items-center justify-between">
                          <span>يتم حساب المخزون الكلي تلقائياً من مجموع مخزون الألوان/الخانات بالأسفل</span>
                          <span className="font-mono text-xs text-neutral-100">
                            {editVariants.reduce((s, v) => s + v.stockCount, 0)} قطعة
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const cur = typeof editingProduct.stockCount === 'number' ? editingProduct.stockCount : 10;
                              const next = Math.max(0, cur - 1);
                              setEditingProduct({ ...editingProduct, stockCount: next, inStock: next > 0 });
                            }}
                            className="w-8 h-8 rounded-lg bg-[#121218] border border-[#D4AF37]/35 text-neutral-100 font-bold flex items-center justify-center cursor-pointer"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={typeof editingProduct.stockCount === 'number' ? editingProduct.stockCount : 10}
                            onChange={(e) => {
                              const next = Math.max(0, Math.floor(Number(e.target.value) || 0));
                              setEditingProduct({ ...editingProduct, stockCount: next, inStock: next > 0 });
                            }}
                            className="w-24 px-3 py-1.5 text-center bg-[#121218] border border-[#D4AF37]/40 rounded-lg text-neutral-100 font-mono font-bold text-xs outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const cur = typeof editingProduct.stockCount === 'number' ? editingProduct.stockCount : 10;
                              const next = cur + 1;
                              setEditingProduct({ ...editingProduct, stockCount: next, inStock: true });
                            }}
                            className="w-8 h-8 rounded-lg bg-[#121218] border border-[#D4AF37]/35 text-[#E8C96D] font-bold flex items-center justify-center cursor-pointer"
                          >
                            +
                          </button>

                          <div className="flex flex-wrap gap-1 mr-auto">
                            {[0, 5, 10, 25, 50].map((qty) => (
                              <button
                                type="button"
                                key={qty}
                                onClick={() => setEditingProduct({ ...editingProduct, stockCount: qty, inStock: qty > 0 })}
                                className="px-2 py-1 rounded bg-[#121218] border border-[#D4AF37]/30 hover:border-[#D4AF37] text-[10px] font-mono font-bold text-neutral-300 cursor-pointer"
                              >
                                {qty}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Edit Custom Product Options / Variants with Per-Option Stock & Image */}
                    <div className="bg-[#09090B] p-3.5 rounded-xl border border-[#D4AF37]/40 space-y-2.5">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <div className="flex items-center gap-1.5">
                          <Sliders className="w-4 h-4 text-[#D4AF37]" />
                          <label className="text-neutral-100 font-bold text-xs">
                            خانات / ألوان المنتج مع صورة ومخزون كل لون:
                          </label>
                        </div>
                        <span className="text-[10px] text-[#E8C96D] font-bold">
                          {editVariants.length > 0
                            ? `${editVariants.length} خانات مفعلة`
                            : 'لا توجد خانات (لن تظهر للزبون)'}
                        </span>
                      </div>

                      <div>
                        <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                          عنوان الخانة (مثال: اللون المطلوب / النوع):
                        </label>
                        <input
                          type="text"
                          placeholder="اللون / النوع المطلوب"
                          value={editingProduct.customOptionLabel ?? 'اللون / النوع المطلوب'}
                          onChange={(e) =>
                            setEditingProduct({
                              ...editingProduct,
                              customOptionLabel: e.target.value
                            })
                          }
                          className="w-full px-3 py-1.5 bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none focus:border-[#D4AF37]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                          إضافة خيار أو لون جديد مع تحديد مخزونه:
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="اسم اللون (مثال: أسود، بنفسجي...)"
                            value={editOptionInput}
                            onChange={(e) => setEditOptionInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddEditOptionItems(editOptionInput);
                              }
                            }}
                            className="flex-1 px-3 py-1.5 bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-neutral-100 placeholder-neutral-400 text-xs outline-none focus:border-[#D4AF37]"
                          />
                          <input
                            type="number"
                            min={0}
                            title="مخزون هذا اللون"
                            value={editOptionStockInput}
                            onChange={(e) => setEditOptionStockInput(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                            className="w-16 px-2 py-1.5 text-center bg-[#121218] border border-[#D4AF37]/35 rounded-lg text-neutral-100 font-mono font-bold text-xs outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddEditOptionItems(editOptionInput)}
                            className="px-3 py-1.5 gold-gradient-bg text-black font-bold rounded-lg text-xs cursor-pointer shrink-0 flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة</span>
                          </button>
                        </div>
                      </div>

                      {editVariants.length > 0 && (
                        <div className="pt-2 border-t border-[#D4AF37]/20 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-neutral-300 font-bold">
                              الخانات الحالية (اضغط على الصورة لربطها باللون أو عدّل المخزون):
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingProduct({
                                  ...editingProduct,
                                  variantOptions: [],
                                  customOptions: []
                                })
                              }
                              className="text-[10px] text-red-600 hover:underline font-bold cursor-pointer"
                            >
                              حذف جميع الخانات
                            </button>
                          </div>

                          <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                            {editVariants.map((opt, idx) => (
                              <div
                                key={opt.name}
                                className="p-2.5 rounded-xl bg-[#121218] border border-[#D4AF37]/35 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <div className="w-10 h-10 rounded-lg border border-[#D4AF37]/30 bg-[#09090B] flex items-center justify-center overflow-hidden shrink-0 p-0.5">
                                      {opt.image ? (
                                        <img src={opt.image} alt={opt.name} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                                      ) : (
                                        <ImageIcon className="w-4 h-4 text-neutral-400" />
                                      )}
                                    </div>
                                    <div>
                                      <span className="text-xs font-extrabold text-neutral-100 block">
                                        {opt.name}
                                      </span>
                                      <span className="text-[10px] text-[#E8C96D] font-semibold">
                                        {opt.image ? 'مرتبط بصورة مخصصة ✓' : 'اختر صورة لهذا اللون بالأسفل'}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <div className="flex items-center gap-1 bg-[#09090B] px-1.5 py-0.5 rounded-lg border border-[#D4AF37]/30">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = editVariants.map((v, i) =>
                                            i === idx ? { ...v, stockCount: Math.max(0, v.stockCount - 1) } : v
                                          );
                                          const total = next.reduce((s, v) => s + v.stockCount, 0);
                                          setEditingProduct({
                                            ...editingProduct,
                                            variantOptions: next,
                                            customOptions: next.map((v) => v.name),
                                            stockCount: total,
                                            inStock: total > 0
                                          });
                                        }}
                                        className="w-5 h-5 rounded bg-[#121218] border border-[#D4AF37]/35 text-neutral-100 font-bold text-xs flex items-center justify-center cursor-pointer"
                                      >
                                        -
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        value={opt.stockCount}
                                        onChange={(e) => {
                                          const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                                          const next = editVariants.map((v, i) =>
                                            i === idx ? { ...v, stockCount: val } : v
                                          );
                                          const total = next.reduce((s, v) => s + v.stockCount, 0);
                                          setEditingProduct({
                                            ...editingProduct,
                                            variantOptions: next,
                                            customOptions: next.map((v) => v.name),
                                            stockCount: total,
                                            inStock: total > 0
                                          });
                                        }}
                                        className="w-10 h-5 text-center bg-[#121218] border border-[#D4AF37]/35 rounded font-mono font-bold text-[11px] text-neutral-100 outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = editVariants.map((v, i) =>
                                            i === idx ? { ...v, stockCount: v.stockCount + 1 } : v
                                          );
                                          const total = next.reduce((s, v) => s + v.stockCount, 0);
                                          setEditingProduct({
                                            ...editingProduct,
                                            variantOptions: next,
                                            customOptions: next.map((v) => v.name),
                                            stockCount: total,
                                            inStock: total > 0
                                          });
                                        }}
                                        className="w-5 h-5 rounded bg-[#121218] border border-[#D4AF37]/35 text-[#E8C96D] font-bold text-xs flex items-center justify-center cursor-pointer"
                                      >
                                        +
                                      </button>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = editVariants.filter((_, i) => i !== idx);
                                        const total = next.reduce((s, v) => s + v.stockCount, 0);
                                        setEditingProduct({
                                          ...editingProduct,
                                          variantOptions: next,
                                          customOptions: next.map((v) => v.name),
                                          stockCount: next.length > 0 ? total : editingProduct.stockCount
                                        });
                                      }}
                                      className="p-1 text-red-500 hover:text-red-300 cursor-pointer"
                                      title="حذف هذه الخانة"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {/* Image Picker Row for this option */}
                                <div className="pt-1.5 border-t border-[#D4AF37]/20 flex items-center gap-2 flex-wrap">
                                  <label className="px-2 py-1 rounded bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/35 text-[#E8C96D] font-bold text-[10px] cursor-pointer flex items-center gap-1">
                                    <Upload className="w-3 h-3 text-[#D4AF37]" />
                                    <span>رفع صورة لـ ({opt.name})</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => handleUploadEditVariantImage(opt.name, e)}
                                      className="hidden"
                                    />
                                  </label>

                                  {editImages.length > 0 && (
                                    <div className="flex items-center gap-1 flex-wrap">
                                      <span className="text-[10px] text-neutral-400">أو اختر من الصور:</span>
                                      {editImages.map((imgUrl, imgIdx) => {
                                        const isLinked = opt.image === imgUrl;
                                        return (
                                          <button
                                            type="button"
                                            key={imgIdx}
                                            onClick={() => {
                                              const next = editVariants.map((v, i) =>
                                                i === idx ? { ...v, image: isLinked ? undefined : imgUrl } : v
                                              );
                                              setEditingProduct({
                                                ...editingProduct,
                                                variantOptions: next
                                              });
                                            }}
                                            className={`w-7 h-7 rounded overflow-hidden border-2 transition-all cursor-pointer p-0.5 bg-[#09090B] ${
                                              isLinked
                                                ? 'border-[#D4AF37] scale-105'
                                                : 'border-neutral-700 opacity-65 hover:opacity-100'
                                            }`}
                                          >
                                            <img src={imgUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

              {/* Edit Featured in Strip Toggle */}
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] cursor-pointer transition-all">
                <input
                  type="checkbox"
                  checked={editingProduct.isFeaturedInStrip ?? false}
                  onChange={(e) => setEditingProduct({ ...editingProduct, isFeaturedInStrip: e.target.checked })}
                  className="w-4 h-4 accent-[#D4AF37] rounded cursor-pointer"
                />
                <span className="text-xs font-semibold text-neutral-100 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                  <span>عرض هذا المنتج في الشريط المتحرك التفاعلي بالصفحة الرئيسية</span>
                </span>
              </label>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#D4AF37]/20 sticky bottom-0 bg-[#121218]">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2 text-neutral-400 hover:text-neutral-100 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 font-bold text-black gold-gradient-bg rounded-lg hover:brightness-110 cursor-pointer"
                >
                  حفظ التعديلات
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Printable Delivery Waybill Modal */}
      {waybillOrder && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65 overflow-y-auto"
          onClick={() => setWaybillOrder(null)}
        >
          <div 
            className="w-full max-w-xl bg-[#121218] text-black rounded-2xl p-6 sm:p-8 space-y-5 shadow-2xl text-right"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-center border-b pb-4 border-neutral-700">
              <div className="text-left font-mono text-xs">
                <div>رقم البوليصة: <strong>{waybillOrder.orderNumber}</strong></div>
                <div>التاريخ: {formatDateTime(waybillOrder.createdAt)}</div>
              </div>
              <div>
                <div className="text-2xl font-bold font-brand tracking-wider">متجر LC</div>
                <div className="text-xs text-neutral-400">بوليصة توصيل واستلام كاش (يداً بيد)</div>
              </div>
            </div>

            {/* Customer Details Box */}
            <div className="bg-[#181820] p-4 rounded-xl border border-neutral-700 space-y-2 text-xs">
              <div className="text-sm font-bold text-neutral-100 border-b border-neutral-700 pb-1">
                بيانات المستلم وعنوان التوصيل:
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-neutral-400 block">اسم الزبون:</span>
                  <span className="font-bold text-sm text-neutral-100">{waybillOrder.customer?.name}</span>
                </div>
                <div>
                  <span className="text-neutral-400 block">رقم هاتف الزبون:</span>
                  <span className="font-bold font-mono text-base text-neutral-100 dir-ltr">{waybillOrder.customer?.phone}</span>
                </div>
              </div>
              <div>
                <span className="text-neutral-400 block">عنوان التوصيل الدقيق:</span>
                <span className="font-semibold text-neutral-200">{waybillOrder.customer?.address}</span>
              </div>
              {waybillOrder.customer?.notes && (
                <div className="bg-amber-950/60 border border-amber-500/40 p-2 rounded text-amber-300 font-medium">
                  ملاحظات إضافية من الزبون: {waybillOrder.customer.notes}
                </div>
              )}
            </div>

            {/* Products List */}
            <div className="space-y-2 text-xs">
              <div className="font-bold border-b pb-1">المنتجات المطلوب تسليمها:</div>
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b text-neutral-400">
                    <th className="py-1">المنتج</th>
                    <th className="py-1 text-center">الكمية</th>
                    <th className="py-1 text-left">السعر</th>
                  </tr>
                </thead>
                <tbody>
                  {(waybillOrder.items || []).map((item, i) => (
                    <tr key={i} className="border-b border-neutral-800">
                      <td className="py-2 font-medium">
                        <div className="font-bold text-neutral-100">{item?.product?.name}</div>
                        {item?.selectedOption && (
                          <div className="text-[11px] font-bold text-[#7A5912] mt-0.5">
                            {item.selectedOptionLabel || item.product?.customOptionLabel || 'الخانة المحددة'}: {item.selectedOption}
                          </div>
                        )}
                      </td>
                      <td className="py-2 text-center font-bold">× {item?.quantity || 1}</td>
                      <td className="py-2 text-left font-mono">{formatPrice((item?.product?.priceUSD || 0) * (item?.quantity || 1), waybillOrder.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Total to Collect */}
            <div className="bg-[#181820] p-4 rounded-xl border-2 border-[#D4AF37] space-y-2">
              {(() => {
                const waybillProductsSubtotal = getOrderProductsSubtotalIQD(waybillOrder);
                const isWaybillFreeShipping = waybillOrder.isFreeShipping !== undefined
                  ? waybillOrder.isFreeShipping
                  : (freeShippingConfig.enabled && waybillProductsSubtotal >= (freeShippingConfig.minOrderAmountIQD || 50000));
                const grandTotal = isWaybillFreeShipping ? waybillProductsSubtotal : waybillProductsSubtotal + 5000;
                return (
                  <>
                    <div className="flex items-center justify-between text-xs border-b border-[#D4AF37]/30 pb-1.5">
                      <span className="text-neutral-300 font-semibold">أجور التوصيل:</span>
                      {isWaybillFreeShipping ? (
                        <span className="font-bold text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-300">
                          توصيل مجاني 🎉 (0 د.ع)
                        </span>
                      ) : (
                        <span className="font-bold font-mono text-neutral-200">5,000 د.ع</span>
                      )}
                    </div>
                    <div className="flex justify-between items-center pt-1">
                      <div>
                        <div className="text-xs text-neutral-200 font-bold">المبلغ الكلي المطلوب استلامه نقداً (كاش):</div>
                        <div className="text-[11px] text-neutral-400">الدفع نقداً عند الاستلام يداً بيد</div>
                      </div>
                      <div className="text-2xl font-black font-mono text-neutral-100">
                        {formatPrice(grandTotal, waybillOrder.currency)}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Action buttons */}
            <div className="flex justify-between items-center pt-3 border-t">
              <button
                onClick={() => setWaybillOrder(null)}
                className="px-4 py-2 text-xs text-neutral-400 hover:text-black font-medium cursor-pointer"
              >
                إغلاق
              </button>

              <button
                onClick={() => window.print()}
                className="px-6 py-2.5 gold-gradient-bg text-black text-xs font-bold rounded-lg hover:brightness-110 flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة البوليصة الآن</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Block Customer Confirmation Modal */}
      {blockingUser && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65"
          onClick={() => setBlockingUser(null)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-red-500/40 rounded-2xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                <Ban className="w-5 h-5" />
                <span>تأكيد حظر حساب الزبون</span>
              </div>
              <button
                onClick={() => setBlockingUser(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-neutral-300 leading-relaxed">
                أنت على وشك حظر حساب الزبون <strong className="text-neutral-100 font-bold">{blockingUser.name}</strong> (رقم: {blockingUser.phone}).
                عند الحظر، لن يتمكن الزبون من تثبيت أي طلبات جديدة في المتجر.
              </p>

              <div>
                <label className="block text-neutral-300 font-bold mb-1.5">
                  سبب الحظر (سيظهر للإدارة وملاحظات الحظر):
                </label>
                <textarea
                  rows={2}
                  value={blockReasonInput}
                  onChange={(e) => setBlockReasonInput(e.target.value)}
                  placeholder="مثال: تكرار عدم استلام الطلبات، رقم غير متاح، إلخ..."
                  className="w-full p-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 outline-none focus:border-red-500 resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#D4AF37]/20">
                <button
                  type="button"
                  onClick={() => setBlockingUser(null)}
                  className="px-4 py-2 text-neutral-400 hover:text-neutral-100 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={isBlockingAction}
                  onClick={handleConfirmBlock}
                  className="px-5 py-2 font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors shadow-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Ban className="w-4 h-4" />
                  <span>{isBlockingAction ? 'جاري الحظر...' : 'تأكيد الحظر الآن'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete User Account Confirmation Modal */}
      {userToDelete && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65"
          onClick={() => setUserToDelete(null)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border border-red-500/40 rounded-3xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                <Trash2 className="w-5 h-5" />
                <span>تأكيد حذف حساب الزبون نهائياً</span>
              </div>
              <button
                onClick={() => setUserToDelete(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-neutral-300 leading-relaxed">
                أنت على وشك حذف حساب الزبون <strong className="text-neutral-100 font-bold">{userToDelete.name || userToDelete.email || userToDelete.phone}</strong> نهائياً من قاعدة بيانات المتجر.
              </p>
              <p className="text-[11px] text-red-300 bg-red-950/60 p-2.5 rounded-xl border border-red-500/40 font-semibold">
                ⚠️ تحذير: لا يمكن التراجع عن هذه الخطوة بعد إتمامها.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#D4AF37]/20">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 text-neutral-400 hover:text-neutral-100 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={async () => {
                  if (!userToDelete || !userToDelete.id) return;
                  setIsDeletingUser(true);
                  try {
                    await deleteUserAccountFromFirestore(userToDelete.id).catch(() => {});
                  } catch {
                    // Ignore
                  }
                  setRegisteredUsers((prev) => prev.filter((u) => u.id !== userToDelete.id));
                  showToast(`تم حذف الحساب بنجاح`);
                  setUserToDelete(null);
                  setIsDeletingUser(false);
                }}
                className="px-5 py-2.5 font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors shadow-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50 text-xs"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeletingUser ? 'جاري الحذف...' : 'تأكيد الحذف نهائياً'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Order Rejection Confirmation Modal */}
      {orderToReject && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/65"
          onClick={() => setOrderToReject(null)}
        >
          <div 
            className="w-full max-w-md bg-[#121218] border-2 border-red-500/40 rounded-3xl p-6 text-right space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#D4AF37]/20">
              <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 text-red-500" />
                <span>تأكيد رفض الطلب وإلغاؤه</span>
              </div>
              <button
                onClick={() => setOrderToReject(null)}
                className="p-1 rounded-full text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Order Details Brief Card */}
            <div className="p-3.5 rounded-2xl bg-[#09090B] border border-[#D4AF37]/25 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">رقم الطلب:</span>
                <span className="font-mono font-bold text-[#E8C96D] dir-ltr">{orderToReject.orderNumber}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">اسم المشتري:</span>
                <span className="font-bold text-neutral-100">{orderToReject.customer?.name || 'الزبون'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">رقم الهاتف:</span>
                <span className="font-mono text-neutral-300 dir-ltr">{orderToReject.customer?.phone || 'غير محدد'}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#D4AF37]/20">
                <span className="text-neutral-400">سعر المنتجات في الطلب:</span>
                <span className="font-mono font-bold text-red-600 text-sm">{formatPrice(getOrderProductsSubtotalIQD(orderToReject), orderToReject.currency)}</span>
              </div>
            </div>

            {/* Rejection Reason Selection */}
            <div className="space-y-2 text-xs">
              <label className="block text-neutral-300 font-bold">
                حدد سبب رفض الطلب:
              </label>
              
              <div className="space-y-1.5">
                {[
                  'طلب راجع من شركة التوصيل (لم يستلم الزبون)',
                  'الزبون ألغى الطلب أو غيّر رأيه',
                  'الزبون لا يجيب على اتصالات المندوب (مغلق)',
                  'العنوان غير صحيح أو تعذر الوصول إليه',
                  'سبب آخر...'
                ].map((reason) => (
                  <button
                    type="button"
                    key={reason}
                    onClick={() => {
                      setRejectReason(reason);
                      if (reason !== 'سبب آخر...') {
                        setCustomRejectReason('');
                      }
                    }}
                    className={`w-full text-right p-2.5 rounded-xl border text-xs font-medium transition-all flex items-center justify-between cursor-pointer ${
                      rejectReason === reason
                        ? 'bg-red-950/60 text-red-300 border-red-300 font-bold shadow-xs'
                        : 'bg-[#09090B] text-neutral-300 border-[#D4AF37]/25 hover:text-neutral-100 hover:border-[#D4AF37]/50'
                    }`}
                  >
                    <span>{reason}</span>
                    {rejectReason === reason && <Check className="w-4 h-4 text-red-600" />}
                  </button>
                ))}
              </div>

              {rejectReason === 'سبب آخر...' && (
                <div className="pt-1">
                  <textarea
                    rows={2}
                    placeholder="اكتب سبب الرفض هنا..."
                    value={customRejectReason}
                    onChange={(e) => setCustomRejectReason(e.target.value)}
                    className="w-full p-2.5 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl text-neutral-100 placeholder-neutral-400 text-xs outline-none focus:border-red-500 resize-none"
                  />
                </div>
              )}
            </div>

            {/* Warning Message */}
            <p className="text-[11px] text-amber-200 leading-relaxed bg-amber-950/50 p-2.5 rounded-xl border border-amber-500/40">
              عند التأكيد، سيتم نقل الطلب إلى قسم <strong>"مرفوضة"</strong> ولن ترجع الكمية للمخزون إلا بعد ما يوصلك الطلب من التوصيل وتضغط زر <strong>"تم الإرجاع"</strong> لينتقل إلى قسم <strong>"تم الإرجاع"</strong>.
            </p>

            {/* Confirmation & Cancel Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#D4AF37]/20">
              <button
                type="button"
                onClick={() => setOrderToReject(null)}
                className="px-4 py-2.5 rounded-xl bg-[#09090B] hover:bg-[#1C1C24] border border-[#D4AF37]/30 text-neutral-300 hover:text-neutral-100 text-xs font-semibold transition cursor-pointer"
              >
                تراجع / إلغاء
              </button>
              
              <button
                type="button"
                disabled={isRejectingOrder}
                onClick={async () => {
                  if (!orderToReject) return;
                  setIsRejectingOrder(true);
                  try {
                    const chosenReason = rejectReason === 'سبب آخر...' && customRejectReason.trim() 
                      ? customRejectReason.trim() 
                      : rejectReason;
                    onUpdateOrderStatus(orderToReject.id, 'rejected', chosenReason);
                    showToast(`تم رفض الطلب #${orderToReject.orderNumber} بنجاح (${chosenReason})`);
                    setOrderToReject(null);
                  } catch (e) {
                    alert('حدث خطأ أثناء رفض الطلب');
                  } finally {
                    setIsRejectingOrder(false);
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-lg transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95"
              >
                <XCircle className="w-4 h-4" />
                <span>{isRejectingOrder ? 'جاري الرفض...' : 'تأكيد رفض الطلب الآن'}</span>
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Notification Center Modal for Admin */}
      <NotificationCenterModal
        isOpen={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        isAdmin={true}
      />

    </div>
  );
};
