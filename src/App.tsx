/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Sparkles, Package, X, Clock, ShieldCheck, Lock, Layers, Database, Tag } from 'lucide-react';
import { Product, CartItem, User, Order, OrderAuditAction, ProfitSettlement, ProductList, FreeShippingConfig, AdminAuthSession, getProductVariants, isProductInStock, doesProductBelongToList, sortProductLists } from './types';
import { INITIAL_PRODUCTS } from './data/initialProducts';
import { 
  testConnection, 
  subscribeToProducts, 
  subscribeToProductLists, 
  subscribeToOrders,
  subscribeToCustomerOrders,
  saveProductToFirestore,
  updateProductStockInFirestore,
  deleteProductFromFirestore,
  saveProductListToFirestore,
  saveProductListsOrderToFirestore,
  deleteProductListFromFirestore,
  saveOrderToFirestore,
  updateOrderStatusInFirestore,
  updateOrderPricingInFirestore,
  updateOrderItemsInFirestore,
  deleteOrderFromFirestore,
  deleteDeliveredOrdersBatchFromFirestore,
  saveProfitSettlementAndClearDeliveredOrders,
  appendOrderAuditLog,
  subscribeToStoreCategories,
  saveStoreCategoriesToFirestore,
  subscribeToFreeShippingConfig,
  saveFreeShippingConfigToFirestore,
  fetchProductsFromServer,
  fetchProductListsFromServer,
  fetchOrdersFromServer,
  fetchCustomerOrdersFromServer,
  fetchCatalogMetaFromServer,
  fetchStoreCategoriesFromServer,
  fetchFreeShippingConfigFromServer,
  onFirebaseAuthChanged,
  getUserProfileByUid,
  signOutFirebase,
  isQuotaExceededInSession,
  clearQuotaExceededFlag,
  fetchPublicCatalogFromCdn
} from './lib/firebase';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { OrderSuccessModal } from './components/OrderSuccessModal';
import { MyOrdersModal } from './components/MyOrdersModal';
import { AdminPortal } from './components/AdminPortal';
import { FeaturedMarqueeStrip } from './components/FeaturedMarqueeStrip';
import { Footer } from './components/Footer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus, FullOfflineScreen } from './components/OfflineIndicator';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import { SplashScreen } from './components/SplashScreen';
import { sendDeviceNotification, sendOrderPushNotificationToServer } from './lib/notifications';
import { formatPrice, toIQD, getOrderProductsSubtotalIQD } from './utils/formatters';
import { searchProductsSmart } from './utils/smartSearch';
import { idbGet, idbSet } from './utils/idbCache';
import { fitProductForFirestore } from './utils/imageCompressor';
import {
  encryptLocalJson,
  decryptLocalJson,
  sealLocalStorageSync,
  unsealLocalStorageSync,
  clearEncryptedLocalStorage,
  verifyOrderIntegrity,
  enforceCatalogPricesOnCart,
  sanitizeInput
} from './utils/security';

const PENDING_PRODUCT_SAVES_KEY = 'lc_pending_product_saves';
const PENDING_PRODUCT_DELETES_KEY = 'lc_pending_product_deletes';
const CATALOG_META_VERSION_KEY = 'lc_catalog_meta_version';
const CATALOG_CACHED_AT_KEY = 'lc_catalog_cached_at';
const MAX_LOCALSTORAGE_PRODUCTS_CHARS = 1_800_000;

function readNumericStorage(key: string): number {
  try {
    const val = Number(localStorage.getItem(key) || '0');
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function writeCatalogMetaLocal(version: number | null, cachedAt: number) {
  if (version !== null && Number.isFinite(version)) {
    idbSet(CATALOG_META_VERSION_KEY, version).catch(() => {});
    try {
      localStorage.setItem(CATALOG_META_VERSION_KEY, String(version));
    } catch {
      // ignore
    }
  }
  idbSet(CATALOG_CACHED_AT_KEY, cachedAt).catch(() => {});
  try {
    localStorage.setItem(CATALOG_CACHED_AT_KEY, String(cachedAt));
  } catch {
    // ignore
  }
}

function persistProductsToLocalCaches(list: Product[]) {
  idbSet('lc_real_products', list).catch(() => {});
  try {
    const serialized = JSON.stringify(list);
    if (serialized.length <= MAX_LOCALSTORAGE_PRODUCTS_CHARS) {
      localStorage.setItem('lc_real_products', serialized);
    } else {
      // Keep localStorage under quota so pending saves, cart, and sessions never fail silently
      localStorage.removeItem('lc_real_products');
    }
  } catch {
    try {
      localStorage.removeItem('lc_real_products');
    } catch {
      // ignore
    }
  }
}

function readPendingProductSaves(): Record<string, Product> {
  try {
    const raw = localStorage.getItem(PENDING_PRODUCT_SAVES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function writePendingProductSaves(map: Record<string, Product>) {
  idbSet(PENDING_PRODUCT_SAVES_KEY, map).catch(() => {});
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(PENDING_PRODUCT_SAVES_KEY);
    } else {
      const serialized = JSON.stringify(map);
      if (serialized.length <= 1_000_000) {
        localStorage.setItem(PENDING_PRODUCT_SAVES_KEY, serialized);
      } else {
        localStorage.removeItem(PENDING_PRODUCT_SAVES_KEY);
      }
    }
  } catch {
    // ignore
  }
}

function readPendingProductDeletes(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_PRODUCT_DELETES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
    }
  } catch {
    // ignore
  }
  return [];
}

function writePendingProductDeletes(ids: string[]) {
  idbSet(PENDING_PRODUCT_DELETES_KEY, ids).catch(() => {});
  try {
    if (ids.length === 0) {
      localStorage.removeItem(PENDING_PRODUCT_DELETES_KEY);
    } else {
      localStorage.setItem(PENDING_PRODUCT_DELETES_KEY, JSON.stringify(ids));
    }
  } catch {
    // ignore
  }
}

function getSeededProductWeight(id: string, seed: number): number {
  let hash = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  return hash >>> 0;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Math.floor(Math.random() * 2147483647) + 1);
  const refreshShuffleSeed = useCallback(() => {
    setShuffleSeed(Math.floor(Math.random() * 2147483647) + 1);
  }, []);
  // Navigation View: Retain view on browser refresh via hash / sessionStorage
  const [currentView, setCurrentView] = useState<'store' | 'admin'>(() => {
    try {
      if (typeof window !== 'undefined') {
        if (window.location.hash === '#admin') return 'admin';
        const savedView = sessionStorage.getItem('lc_current_view');
        if (savedView === 'admin') return 'admin';
      }
    } catch {
      // ignore
    }
    return 'store';
  });

  const [hasPlayedIntro, setHasPlayedIntro] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        return sessionStorage.getItem('lc_has_played_intro') === 'true';
      }
    } catch {
      // ignore
    }
    return false;
  });

  const handleSplashFinish = useCallback(() => {
    setHasPlayedIntro(true);
    try {
      sessionStorage.setItem('lc_has_played_intro', 'true');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const preloader = document.getElementById('lc-preloader');
    if (preloader) {
      preloader.remove();
    }
  }, []);

  const [isFirebaseConnected, setIsFirebaseConnected] = useState<boolean>(true);

  // Store Products (Real products added by the owner only)
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const saved = localStorage.getItem('lc_real_products');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string');
        }
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_PRODUCTS;
  });
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(() => products.length === 0);
  const [visibleProductCount, setVisibleProductCount] = useState<number>(12);

  const [cart, setCart] = useState<CartItem[]>(() => {
    const parsed = unsealLocalStorageSync<CartItem[]>('lc_cart', []);
    if (Array.isArray(parsed)) {
      return parsed.filter((item) => item && item.product && typeof item.product.id === 'string');
    }
    return [];
  });

  const [adminSession, setAdminSession] = useState<AdminAuthSession | null>(null);
  const isAdminVerified = Boolean(adminSession);
  const isAdminVerifiedRef = useRef<boolean>(false);
  useEffect(() => {
    isAdminVerifiedRef.current = isAdminVerified;
  }, [isAdminVerified]);

  // Restore AES-256-GCM encrypted admin unlock session on page reload until explicitly locked
  useEffect(() => {
    let cancelled = false;
    decryptLocalJson<AdminAuthSession>('lc_admin_unlocked_session')
      .then((saved) => {
        if (cancelled || !saved || !saved.staff?.id || !saved.staff?.name) return;
        setAdminSession((prev) => prev || saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [siteTheme, setSiteTheme] = useState<'dark' | 'light'>(() => {
    try {
      return (localStorage.getItem('lc_site_theme') as 'dark' | 'light') || 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    if (siteTheme === 'light') {
      document.documentElement.classList.add('theme-light');
      document.body.classList.add('theme-light');
      try {
        localStorage.setItem('lc_site_theme', 'light');
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute('content', '#FAF8F5');
      } catch {}
    } else {
      document.documentElement.classList.remove('theme-light');
      document.body.classList.remove('theme-light');
      try {
        localStorage.setItem('lc_site_theme', 'dark');
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute('content', '#09090B');
      } catch {}
    }
  }, [siteTheme]);

  const toggleSiteTheme = useCallback(() => {
    setSiteTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (next === 'light') {
        document.documentElement.classList.add('theme-light');
        document.body.classList.add('theme-light');
      } else {
        document.documentElement.classList.remove('theme-light');
        document.body.classList.remove('theme-light');
      }
      try {
        localStorage.setItem('lc_site_theme', next);
      } catch {}
      return next;
    });
  }, []);

  const [user, setUser] = useState<User | null>(() => {
    const parsed = unsealLocalStorageSync<User | null>('lc_user_session', null);
    if (parsed && typeof parsed === 'object' && parsed.id && parsed.uid) {
      return parsed;
    }
    return null;
  });

  const [orders, setOrders] = useState<Order[]>(() => {
    const parsed = unsealLocalStorageSync<Order[]>('lc_orders', []);
    if (Array.isArray(parsed)) {
      return parsed.filter((o) => o && typeof o === 'object' && typeof o.id === 'string');
    }
    return [];
  });

  // Hydrate AES-256-GCM encrypted local stores on mount & sync Firebase Auth session
  useEffect(() => {
    let cancelled = false;
    try {
      localStorage.removeItem('lc_admin_active_session');
      localStorage.removeItem('lc_admin_pin');
      localStorage.removeItem('lc_admin_staff');
      localStorage.removeItem('lc_registered_users');
    } catch {
      // ignore
    }

    Promise.all([
      decryptLocalJson<CartItem[]>('lc_cart'),
      decryptLocalJson<User | null>('lc_user_session'),
      decryptLocalJson<Order[]>('lc_orders'),
    ]).then(([encCart, encUser, encOrders]) => {
      if (cancelled) return;
      if (Array.isArray(encCart)) {
        setCart((prev) => (prev.length > 0 ? prev : encCart.filter((item) => item?.product?.id)));
      }
      if (encUser && typeof encUser === 'object' && (encUser.id || encUser.uid)) {
        setUser((prev) => prev || encUser);
        const targetId = encUser.uid || encUser.id;
        getUserProfileByUid(targetId)
          .then((profile) => {
            if (cancelled) return;
            if (profile?.isBlocked) {
              clearEncryptedLocalStorage('lc_user_session');
              setUser(null);
            } else if (profile) {
              setUser((prev) =>
                prev
                  ? {
                      ...prev,
                      name: profile.name || prev.name,
                      phone: profile.phone || prev.phone,
                      contactType: profile.contactType || prev.contactType || 'phone',
                      contactValue: profile.phone || prev.contactValue,
                    }
                  : prev
              );
            }
          })
          .catch(() => {});
      }
      if (Array.isArray(encOrders) && encOrders.length > 0) {
        setOrders((prev) => (prev.length > 0 ? prev : encOrders.filter((o) => o?.id)));
      }
    }).catch(() => {});

    const unsubAuth = onFirebaseAuthChanged(async (fbUser) => {
      if (cancelled || !fbUser) return;
      try {
        const profile = await getUserProfileByUid(fbUser.uid);
        if (cancelled) return;
        if (profile && !profile.isBlocked) {
          setUser({
            id: profile.id,
            uid: profile.uid,
            name: profile.name,
            email: profile.email || '',
            phone: profile.phone,
            contactType: profile.contactType || (profile.email ? 'email' : 'phone'),
            contactValue: profile.phone || profile.email || '',
            joinedAt: profile.createdAt,
            isBlocked: false
          });
        } else if (profile?.isBlocked) {
          await signOutFirebase().catch(() => {});
          clearEncryptedLocalStorage('lc_user_session');
          setUser(null);
        }
      } catch {
        // Keep current session if offline
      }
    });

    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, []);

  // Custom Product Lists managed by the Admin
  const [productLists, setProductLists] = useState<ProductList[]>(() => {
    try {
      const saved = localStorage.getItem('lc_product_lists');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return sortProductLists(
            parsed.filter((l) => l && typeof l === 'object' && typeof l.id === 'string' && typeof l.name === 'string')
          );
        }
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  // Master Store Categories Pool (Unlimited & Persistent)
  const [storeCategories, setStoreCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('lc_master_categories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter((c) => typeof c === 'string' && c.trim());
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  const handleAddStoreCategories = (newCats: string[]) => {
    setStoreCategories((prev) => {
      const set = new Set(prev);
      newCats.forEach((c) => {
        const trimmed = c.trim();
        if (trimmed) set.add(trimmed);
      });
      const updated = Array.from(set);
      localStorage.setItem('lc_master_categories', JSON.stringify(updated));
      saveStoreCategoriesToFirestore(updated).catch(console.warn);
      return updated;
    });
    showToast(`تمت إضافة الأقسام بنجاح`);
  };

  // Free Shipping Promotion Config (Synced across devices via Firestore - Price threshold in IQD)
  const [freeShippingConfig, setFreeShippingConfig] = useState<FreeShippingConfig>(() => {
    try {
      const saved = localStorage.getItem('lc_free_shipping_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.enabled === 'boolean') {
          const rawAmount = typeof parsed.minOrderAmountIQD === 'number' ? parsed.minOrderAmountIQD : 50000;
          return {
            enabled: parsed.enabled,
            minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount))
          };
        }
      }
    } catch (e) {
      console.error(e);
    }
    return { enabled: true, minOrderAmountIQD: 50000 };
  });

  const handleUpdateFreeShippingConfig = (newConfig: FreeShippingConfig) => {
    const sanitized: FreeShippingConfig = {
      enabled: Boolean(newConfig.enabled),
      minOrderAmountIQD: Math.max(1000, Math.floor(Number(newConfig.minOrderAmountIQD) || 50000))
    };
    setFreeShippingConfig(sanitized);
    try {
      localStorage.setItem('lc_free_shipping_config', JSON.stringify(sanitized));
    } catch (e) {
      console.warn(e);
    }
    saveFreeShippingConfigToFirestore(sanitized).catch((err) => {
      console.warn('Failed to persist free shipping config:', err);
      showToast('تعذر حفظ إعدادات التوصيل المجاني في السحابة — تأكد من الاتصال وحاول مجدداً');
    });
  };

  const [lightboxState, setLightboxState] = useState<{
    isOpen: boolean;
    images: string[];
    initialIndex: number;
    title: string;
  }>({ isOpen: false, images: [], initialIndex: 0, title: '' });

  const handleDeleteStoreCategory = (catToDelete: string) => {
    setStoreCategories((prev) => {
      const updated = prev.filter((c) => c !== catToDelete);
      localStorage.setItem('lc_master_categories', JSON.stringify(updated));
      saveStoreCategoriesToFirestore(updated).catch(console.warn);
      return updated;
    });
    // Also remove from any product lists
    setProductLists((prev) =>
      prev.map((l) => {
        if (l.categories?.includes(catToDelete)) {
          const updatedList = { ...l, categories: l.categories.filter((c) => c !== catToDelete) };
          saveProductListToFirestore(updatedList).catch(console.warn);
          return updatedList;
        }
        return l;
      })
    );
    showToast(`تم حذف قسم "${catToDelete}"`);
  };

  const handleRenameStoreCategory = (oldCat: string, newCat: string) => {
    const cleanOld = oldCat.trim();
    const cleanNew = sanitizeInput(newCat.trim(), 100);
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
    const oldNorm = cleanOld.toLowerCase();

    setStoreCategories((prev) => {
      const updated = Array.from(
        new Set(
          prev
            .map((c) => (c.trim().toLowerCase() === oldNorm ? cleanNew : c.trim()))
            .filter(Boolean)
        )
      );
      if (!updated.includes(cleanNew)) updated.push(cleanNew);
      try {
        localStorage.setItem('lc_master_categories', JSON.stringify(updated));
      } catch {
        // ignore
      }
      saveStoreCategoriesToFirestore(updated).catch(console.warn);
      return updated;
    });

    setProductLists((prev) =>
      prev.map((l) => {
        const hasOld = (l.categories || []).some((c) => c.trim().toLowerCase() === oldNorm);
        if (!hasOld) return l;
        const updatedCats = Array.from(
          new Set(
            (l.categories || []).map((c) => (c.trim().toLowerCase() === oldNorm ? cleanNew : c.trim()))
          )
        );
        const updatedList = { ...l, categories: updatedCats };
        saveProductListToFirestore(updatedList).catch(console.warn);
        return updatedList;
      })
    );

    const newCatSlug = cleanNew.toLowerCase().replace(/\s+/g, '-');
    const updatedProductsToSync: Product[] = [];
    setProducts((prev) => {
      const next = prev.map((p) => {
        const pLabel = (p.categoryLabel || '').trim().toLowerCase();
        const pCat = (p.category || '').trim().toLowerCase();
        if (pLabel === oldNorm || pCat === oldNorm) {
          const updatedProd: Product = {
            ...p,
            categoryLabel: cleanNew,
            category: newCatSlug,
          };
          updatedProductsToSync.push(updatedProd);
          return updatedProd;
        }
        return p;
      });
      persistProductsToLocalCaches(next);
      return next;
    });

    if (updatedProductsToSync.length > 0) {
      setTimeout(() => {
        updatedProductsToSync.forEach((prod) => {
          saveProductToFirestore(prod).catch(console.warn);
        });
      }, 0);
    }

    setActiveCategory((prev) => (prev.trim().toLowerCase() === oldNorm ? cleanNew : prev));
    showToast(`تم تعديل اسم القسم إلى "${cleanNew}" وتحديث المنتجات المرتبطة`);
  };

  // Extract all categories in existence (from products, lists, and master pool)
  const allMasterCategories = useMemo(() => {
    const set = new Set<string>();
    storeCategories.forEach((c) => { if (c?.trim()) set.add(c.trim()); });
    products.forEach((p) => { if (p?.categoryLabel?.trim()) set.add(p.categoryLabel.trim()); });
    productLists.forEach((l) => {
      (l.categories || []).forEach((c) => { if (c?.trim()) set.add(c.trim()); });
    });
    return Array.from(set);
  }, [storeCategories, products, productLists]);

  const [activeListId, setActiveListId] = useState<string>('all');
  const [currency] = useState<'IQD' | 'USD'>('IQD');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');

  useEffect(() => {
    setVisibleProductCount(6);
  }, [activeCategory, activeListId, deferredSearchQuery, sortBy]);

  // Customer Modals
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | undefined>();
  const [pendingCheckoutAfterAuth, setPendingCheckoutAfterAuth] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [latestOrder, setLatestOrder] = useState<Order | null>(null);
  const [isOrderSuccessOpen, setIsOrderSuccessOpen] = useState(false);
  const [isMyOrdersOpen, setIsMyOrdersOpen] = useState(false);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [returnToProductOnCancel, setReturnToProductOnCancel] = useState<Product | null>(null);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  // Keep View & URL Hash in sync across page reloads
  useEffect(() => {
    try {
      if (currentView === 'admin') {
        if (window.location.hash !== '#admin') {
          window.location.hash = 'admin';
        }
        sessionStorage.setItem('lc_current_view', 'admin');
      } else {
        if (window.location.hash === '#admin') {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        sessionStorage.setItem('lc_current_view', 'store');
      }
    } catch {
      // Ignore
    }
  }, [currentView]);

  useEffect(() => {
    const handleHashChange = () => {
      try {
        if (window.location.hash === '#admin') {
          setCurrentView('admin');
        } else {
          setCurrentView('store');
        }
      } catch {
        // Fallback
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const ordersRef = useRef<Order[]>(orders);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  const userRef = useRef<User | null>(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const currentViewRef = useRef<'store' | 'admin'>(currentView);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  const pendingSavesRef = useRef<Record<string, Product>>(readPendingProductSaves());
  const pendingDeletesRef = useRef<string[]>(readPendingProductDeletes());
  const hasReceivedServerProductsRef = useRef<boolean>(false);
  const productsRef = useRef<Product[]>(products);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);
  const catalogMetaVersionRef = useRef<number>(readNumericStorage(CATALOG_META_VERSION_KEY));
  const catalogCachedAtRef = useRef<number>(readNumericStorage(CATALOG_CACHED_AT_KEY));

  const applyRemoteProducts = useCallback((remoteProducts: Product[]) => {
    if (!Array.isArray(remoteProducts)) return;
    hasReceivedServerProductsRef.current = true;
    setIsLoadingCatalog(false);

    const pendingSaves = pendingSavesRef.current;
    const pendingDeletes = new Set(pendingDeletesRef.current);

    const mergedMap = new Map<string, Product>();
    remoteProducts.forEach((rp) => {
      if (rp && rp.id && !pendingDeletes.has(rp.id)) {
        mergedMap.set(rp.id, rp);
      }
    });

    Object.values(pendingSaves).forEach((sp) => {
      if (sp && sp.id && !pendingDeletes.has(sp.id)) {
        mergedMap.set(sp.id, sp);
      }
    });

    const merged = Array.from(mergedMap.values());
    setProducts(merged);
    persistProductsToLocalCaches(merged);

    setSelectedProduct((prev) => (prev && !mergedMap.has(prev.id) ? null : prev));
  }, []);

  const flushPendingProductOps = useCallback(async () => {
    const pendingDeletes = [...pendingDeletesRef.current];
    if (pendingDeletes.length > 0) {
      const remainingDeletes: string[] = [];
      for (const delId of pendingDeletes) {
        try {
          await deleteProductFromFirestore(delId);
        } catch {
          remainingDeletes.push(delId);
        }
      }
      pendingDeletesRef.current = remainingDeletes;
      writePendingProductDeletes(remainingDeletes);
    }

    const saveEntries = Object.values(pendingSavesRef.current);
    if (saveEntries.length > 0) {
      const remainingSaves: Record<string, Product> = {};
      for (const prod of saveEntries) {
        try {
          const fitted = await fitProductForFirestore(prod);
          await saveProductToFirestore(fitted);
        } catch {
          remainingSaves[prod.id] = prod;
        }
      }
      pendingSavesRef.current = remainingSaves;
      writePendingProductSaves(remainingSaves);
    }
  }, []);

  const isSyncingRef = useRef(false);
  const lastHiddenAtRef = useRef<number>(0);

  const isAdminSessionActive = useCallback(() => {
    return currentViewRef.current === 'admin' && isAdminVerifiedRef.current;
  }, []);

  // Smart lightweight sync for Storefront visitors:
  // 1) Try CDN-cached /api/catalog first (0 Firestore read units on cache hit!)
  // 2) Fall back to direct Firestore version gate only if CDN endpoint is unavailable
  const smartSyncStorefrontCatalog = useCallback(async (forceFull = false) => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      const hasCachedCatalog = productsRef.current.length > 0;
      const now = Date.now();

      // Skip network read if local cache was synced within the last 10 minutes
      if (
        !forceFull &&
        hasCachedCatalog &&
        catalogCachedAtRef.current > 0 &&
        now - catalogCachedAtRef.current < 10 * 60 * 1000
      ) {
        hasReceivedServerProductsRef.current = true;
        setIsLoadingCatalog(false);
        return;
      }

      const cdnBundle = await fetchPublicCatalogFromCdn();
      if (cdnBundle && 'quotaExceeded' in cdnBundle) {
        setIsLoadingCatalog(false);
        return;
      }
      if (cdnBundle && Array.isArray(cdnBundle.products) && cdnBundle.products.length > 0) {
        applyRemoteProducts(cdnBundle.products);
        const nextVer = cdnBundle.catalogMeta?.version || catalogMetaVersionRef.current || null;
        if (nextVer) catalogMetaVersionRef.current = nextVer;
        catalogCachedAtRef.current = now;
        writeCatalogMetaLocal(nextVer, now);

        if (Array.isArray(cdnBundle.productLists)) {
          const sortedLists = sortProductLists(cdnBundle.productLists);
          setProductLists(sortedLists);
          idbSet('lc_product_lists', sortedLists).catch(() => {});
          try {
            localStorage.setItem('lc_product_lists', JSON.stringify(sortedLists));
          } catch (e) {
            console.warn(e);
          }
        }
        if (cdnBundle.categories && cdnBundle.categories.length > 0) {
          setStoreCategories(cdnBundle.categories);
          try {
            localStorage.setItem('lc_master_categories', JSON.stringify(cdnBundle.categories));
          } catch {
            // ignore
          }
        }
        if (cdnBundle.freeShipping && typeof cdnBundle.freeShipping.enabled === 'boolean') {
          setFreeShippingConfig(cdnBundle.freeShipping);
          try {
            localStorage.setItem('lc_free_shipping_config', JSON.stringify(cdnBundle.freeShipping));
          } catch {
            // ignore
          }
        }
        return;
      }

      // Fallback to direct Firestore (only if /api/catalog is unreachable)
      const serverMeta = await fetchCatalogMetaFromServer();
      const versionMatches =
        !forceFull &&
        hasCachedCatalog &&
        serverMeta !== null &&
        catalogMetaVersionRef.current > 0 &&
        serverMeta.version === catalogMetaVersionRef.current;

      const freshWithinWindow =
        !forceFull &&
        hasCachedCatalog &&
        serverMeta === null &&
        catalogCachedAtRef.current > 0 &&
        now - catalogCachedAtRef.current < 2 * 60 * 60 * 1000;

      if (versionMatches || freshWithinWindow) {
        hasReceivedServerProductsRef.current = true;
        setIsLoadingCatalog(false);
        return;
      }

      if (isQuotaExceededInSession()) {
        setIsLoadingCatalog(false);
        return;
      }

      const [remoteProducts, remoteLists, remoteCats, remoteShipping] = await Promise.all([
        fetchProductsFromServer(),
        fetchProductListsFromServer(),
        fetchStoreCategoriesFromServer(),
        fetchFreeShippingConfigFromServer(),
      ]);

      if (remoteProducts) {
        applyRemoteProducts(remoteProducts);
        const nextVer = serverMeta ? serverMeta.version : catalogMetaVersionRef.current || null;
        if (nextVer) catalogMetaVersionRef.current = nextVer;
        catalogCachedAtRef.current = now;
        writeCatalogMetaLocal(nextVer, now);
      } else {
        setIsLoadingCatalog(false);
      }

      if (remoteLists) {
        const sortedLists = sortProductLists(remoteLists);
        setProductLists(sortedLists);
        idbSet('lc_product_lists', sortedLists).catch(() => {});
        try {
          localStorage.setItem('lc_product_lists', JSON.stringify(sortedLists));
        } catch (e) {
          console.warn(e);
        }
      }

      if (remoteCats && remoteCats.length > 0) {
        setStoreCategories(remoteCats);
        try {
          localStorage.setItem('lc_master_categories', JSON.stringify(remoteCats));
        } catch {
          // ignore
        }
      }

      if (remoteShipping && typeof remoteShipping.enabled === 'boolean') {
        setFreeShippingConfig(remoteShipping);
        try {
          localStorage.setItem('lc_free_shipping_config', JSON.stringify(remoteShipping));
        } catch {
          // ignore
        }
      }
    } catch (e) {
      console.warn('Smart storefront sync error:', e);
      setIsLoadingCatalog(false);
    } finally {
      isSyncingRef.current = false;
    }
  }, [applyRemoteProducts]);

  const syncAllFromServer = useCallback(async () => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      await flushPendingProductOps();
      const adminActive = isAdminSessionActive();
      const activeUserId = userRef.current?.id;

      const [remoteProducts, remoteLists, remoteOrders, remoteCats, remoteShipping, serverMeta] = await Promise.all([
        fetchProductsFromServer(),
        fetchProductListsFromServer(),
        adminActive
          ? fetchOrdersFromServer()
          : activeUserId
          ? fetchCustomerOrdersFromServer(activeUserId)
          : Promise.resolve(null),
        fetchStoreCategoriesFromServer(),
        fetchFreeShippingConfigFromServer(),
        fetchCatalogMetaFromServer(),
      ]);

      const now = Date.now();
      if (remoteProducts) {
        applyRemoteProducts(remoteProducts);
        const nextVer = serverMeta ? serverMeta.version : catalogMetaVersionRef.current || null;
        if (nextVer) catalogMetaVersionRef.current = nextVer;
        catalogCachedAtRef.current = now;
        writeCatalogMetaLocal(nextVer, now);
      } else {
        setIsLoadingCatalog(false);
      }
      if (remoteLists) {
        const sortedLists = sortProductLists(remoteLists);
        setProductLists(sortedLists);
        idbSet('lc_product_lists', sortedLists).catch(() => {});
        try {
          localStorage.setItem('lc_product_lists', JSON.stringify(sortedLists));
        } catch (e) {
          console.warn(e);
        }
      }
      if (remoteOrders) {
        let deletedSet = new Set<string>();
        try {
          const savedDeleted = localStorage.getItem('lc_deleted_order_ids');
          if (savedDeleted) {
            const parsed = JSON.parse(savedDeleted);
            if (Array.isArray(parsed)) deletedSet = new Set(parsed);
          }
        } catch {
          // ignore
        }
        const visibleOrders = deletedSet.size > 0
          ? remoteOrders.filter((o) => o && !deletedSet.has(o.id))
          : remoteOrders;
        setOrders(visibleOrders);
        sealLocalStorageSync('lc_orders', visibleOrders);
        encryptLocalJson('lc_orders', visibleOrders).catch(() => {});
      }
      if (remoteCats && remoteCats.length > 0) {
        setStoreCategories(remoteCats);
        try {
          localStorage.setItem('lc_master_categories', JSON.stringify(remoteCats));
        } catch {
          // ignore
        }
      }
      if (remoteShipping && typeof remoteShipping.enabled === 'boolean') {
        setFreeShippingConfig(remoteShipping);
        try {
          localStorage.setItem('lc_free_shipping_config', JSON.stringify(remoteShipping));
        } catch {
          // ignore
        }
      }
    } catch (e) {
      console.warn('Server sync error:', e);
      setIsLoadingCatalog(false);
    } finally {
      isSyncingRef.current = false;
    }
  }, [applyRemoteProducts, flushPendingProductOps, isAdminSessionActive]);

  // Helper to process order snapshots & dispatch role-appropriate notifications
  const handleOrdersSnapshot = useCallback(
    (
      remoteOrders: Order[],
      changes?: { type: 'added' | 'modified' | 'removed'; order: Order }[],
      isInitial?: boolean
    ) => {
      if (!remoteOrders || !Array.isArray(remoteOrders)) return;
      let deletedSet = new Set<string>();
      try {
        const savedDeleted = localStorage.getItem('lc_deleted_order_ids');
        if (savedDeleted) {
          const parsed = JSON.parse(savedDeleted);
          if (Array.isArray(parsed)) deletedSet = new Set(parsed);
        }
      } catch {
        // ignore
      }
      const visibleOrders = deletedSet.size > 0
        ? remoteOrders.filter((o) => o && !deletedSet.has(o.id))
        : remoteOrders;
      setOrders(visibleOrders);
      sealLocalStorageSync('lc_orders', visibleOrders);
      encryptLocalJson('lc_orders', visibleOrders).catch(() => {});

      try {
        const isAdminDevice = isAdminVerifiedRef.current;
        const notifiedIds = new Set<string>(
          JSON.parse(localStorage.getItem('lc_notified_orders_set') || '[]')
        );

        const isMyCustomerOrder = (o: Order) => {
          const activeUser = userRef.current;
          if (!activeUser) return false;
          const phoneMatch =
            activeUser.phone && o.customer?.phone && activeUser.phone.trim() === o.customer.phone.trim();
          const emailMatch =
            activeUser.email &&
            o.customer?.contact &&
            activeUser.email.trim().toLowerCase() === o.customer.contact.trim().toLowerCase();
          const idMatch = o.userId && o.userId === activeUser.id;
          return !!(phoneMatch || emailMatch || idMatch);
        };

        if (isInitial && isAdminDevice) {
          remoteOrders.forEach((o) => {
            if (o && o.status === 'pending') {
              const orderTime = o.createdAt ? new Date(o.createdAt).getTime() : 0;
              const isRecent = Date.now() - orderTime < 30 * 60 * 1000;
              if (isRecent && !notifiedIds.has(o.id)) {
                notifiedIds.add(o.id);
                sendDeviceNotification('🛍️ طلب جديد وارد لمتجر LC!', {
                  body: `طلب جديد بقيمة ${formatPrice(o.totalUSD, o.currency)} من الزبون (${o.customer?.name || 'زبون جديد'}) في ${o.customer?.city || 'العراق'}.`,
                  type: 'order_new',
                  orderId: o.id,
                }).catch(() => {});
              }
            }
          });
        }

        if (!isInitial && changes && changes.length > 0) {
          changes.forEach((ch) => {
            const o = ch.order;
            if (ch.type === 'added' && o.status === 'pending') {
              if (isAdminDevice && !notifiedIds.has(o.id)) {
                notifiedIds.add(o.id);
                sendDeviceNotification('🛍️ طلب جديد وارد لمتجر LC!', {
                  body: `طلب جديد بقيمة ${formatPrice(o.totalUSD, o.currency)} من الزبون (${o.customer?.name || 'زبون جديد'}) في ${o.customer?.city || 'العراق'}.`,
                  type: 'order_new',
                  orderId: o.id,
                }).catch(() => {});
              }
            } else if (ch.type === 'modified') {
              if (isMyCustomerOrder(o)) {
                const refNum = o.orderNumber || o.id.slice(0, 8).toUpperCase();
                if (o.status === 'approved') {
                  sendDeviceNotification('✨ تم قبول وتجهيز طلبك!', {
                    body: `طلبك رقم #${refNum} قيد التجهيز بعناية في متجر LC وسيتم تسليمه لشركة الشحن قريباً.`,
                    type: 'order_accepted',
                    orderId: o.id,
                  }).catch(() => {});
                } else if (o.status === 'delivered') {
                  sendDeviceNotification('🎉 تم تسليم طلبك بنجاح!', {
                    body: `شكراً لتسوقك من متجر LC، تم تسليم طلبك رقم #${refNum} بنجاح. نسعد بخدمتك دائماً.`,
                    type: 'order_delivered',
                    orderId: o.id,
                  }).catch(() => {});
                } else if (o.status === 'rejected' || o.status === 'returned') {
                  sendDeviceNotification('⚠️ تحديث بخصوص طلبك', {
                    body: `تم إلغاء الطلب رقم #${refNum}. يرجى مراجعة قائمة طلباتي لمزيد من التفاصيل.`,
                    type: 'order_cancelled',
                    orderId: o.id,
                  }).catch(() => {});
                }
              }
            }
          });
        }

        localStorage.setItem('lc_notified_orders_set', JSON.stringify(Array.from(notifiedIds).slice(-100)));
      } catch {
        // Ignore cache errors
      }
    },
    []
  );

  // Keep local catalog_meta version synchronized immediately after local Admin writes
  useEffect(() => {
    const handleLocalBump = (ev: Event) => {
      const detail = (ev as CustomEvent<{ version?: number }>).detail;
      if (detail && typeof detail.version === 'number' && detail.version > 0) {
        catalogMetaVersionRef.current = detail.version;
        const now = Date.now();
        catalogCachedAtRef.current = now;
        writeCatalogMetaLocal(detail.version, now);
      }
    };
    window.addEventListener('lc-catalog-meta-bumped', handleLocalBump);
    return () => window.removeEventListener('lc-catalog-meta-bumped', handleLocalBump);
  }, []);

  // Sync with Firestore Cloud Database (Ultra-light versioned cache for products; real-time snapshots strictly for orders)
  useEffect(() => {
    try {
      localStorage.removeItem('lc_deleted_product_ids');
    } catch {
      // ignore
    }

    let unsubOrders = () => {};
    let isDisposed = false;

    testConnection().then((ok) => {
      if (!isDisposed) setIsFirebaseConnected(ok);
    });

    // Hydrate IndexedDB cache immediately before network checks
    Promise.all([
      idbGet<Product[]>('lc_real_products'),
      idbGet<ProductList[]>('lc_product_lists'),
      idbGet<Record<string, Product>>(PENDING_PRODUCT_SAVES_KEY),
      idbGet<string[]>(PENDING_PRODUCT_DELETES_KEY),
      idbGet<number>(CATALOG_META_VERSION_KEY),
      idbGet<number>(CATALOG_CACHED_AT_KEY),
    ])
      .then(([cachedProducts, cachedLists, cachedPendingSaves, cachedPendingDeletes, cachedMetaVer, cachedAt]) => {
        if (isDisposed) return;

        if (typeof cachedMetaVer === 'number' && cachedMetaVer > 0) {
          catalogMetaVersionRef.current = cachedMetaVer;
        }
        if (typeof cachedAt === 'number' && cachedAt > 0) {
          catalogCachedAtRef.current = cachedAt;
        }
        if (cachedPendingSaves && typeof cachedPendingSaves === 'object') {
          pendingSavesRef.current = { ...cachedPendingSaves, ...pendingSavesRef.current };
        }
        if (Array.isArray(cachedPendingDeletes) && cachedPendingDeletes.length > 0) {
          pendingDeletesRef.current = Array.from(
            new Set([...cachedPendingDeletes, ...pendingDeletesRef.current])
          );
        }
        if (Array.isArray(cachedLists) && cachedLists.length > 0) {
          setProductLists(sortProductLists(cachedLists));
        }
        if (Array.isArray(cachedProducts) && cachedProducts.length > 0 && !hasReceivedServerProductsRef.current) {
          const validCached = cachedProducts.filter(
            (p) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string'
          );
          if (validCached.length > 0) {
            productsRef.current = validCached;
            setProducts(validCached);
            setIsLoadingCatalog(false);
          }
        }

        if (isAdminVerified) {
          flushPendingProductOps().catch(console.warn);
        }
        // Single 100-byte catalog_meta check before any catalog download (saves massive Enterprise read units)
        smartSyncStorefrontCatalog(false).catch(console.warn);
      })
      .catch(() => {
        if (isDisposed) return;
        if (isAdminVerified) {
          flushPendingProductOps().catch(console.warn);
        }
        smartSyncStorefrontCatalog(false).catch(console.warn);
      });

    if (isAdminVerified) {
      // Real-time orders listener for verified Admin devices (lightweight text docs only)
      unsubOrders = subscribeToOrders((remoteOrders, changes, isInitial) => {
        handleOrdersSnapshot(remoteOrders, changes, isInitial);
      });
    } else if (user?.uid || user?.id) {
      // Logged-in customer: listen ONLY to their own orders (max 50), zero reads of other customers' orders
      unsubOrders = subscribeToCustomerOrders(user.uid || user.id, (remoteOrders, changes, isInitial) => {
        handleOrdersSnapshot(remoteOrders, changes, isInitial);
      });
    }

    const handleQuotaExceededEvent = () => {
      console.warn('Quota exceeded event caught! Immediately unsubscribing all Firestore snapshot listeners.');
      try {
        unsubOrders();
      } catch (e) {
        console.warn('Error unsubscribing on quota exceeded:', e);
      }
    };
    window.addEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
        return;
      }

      if (document.visibilityState === 'visible') {
        const hiddenDuration = lastHiddenAtRef.current > 0 ? Date.now() - lastHiddenAtRef.current : 0;
        const hasPendingOps =
          Object.keys(pendingSavesRef.current).length > 0 || pendingDeletesRef.current.length > 0;

        if (isAdminSessionActive() && hasPendingOps) {
          flushPendingProductOps().catch(console.warn);
        } else if (hiddenDuration > 180000 || !hasReceivedServerProductsRef.current) {
          // Checks only 1 tiny catalog_meta doc (~100B) unless admin updated products from another device
          smartSyncStorefrontCatalog(false).catch(console.warn);
        }

        // Reshuffle storefront display order if user was away for > 1 minute
        if (hiddenDuration > 60000 && currentViewRef.current === 'store') {
          refreshShuffleSeed();
        }

        const activeAdmin = isAdminVerifiedRef.current;
        const latestOrders = ordersRef.current;
        if (activeAdmin && latestOrders && latestOrders.length > 0) {
          try {
            const notifiedIds = new Set<string>(
              JSON.parse(localStorage.getItem('lc_notified_orders_set') || '[]')
            );
            latestOrders.forEach((o) => {
              if (o && o.status === 'pending') {
                const orderTime = o.createdAt ? new Date(o.createdAt).getTime() : 0;
                const isRecent = Date.now() - orderTime < 30 * 60 * 1000;
                if (isRecent && !notifiedIds.has(o.id)) {
                  notifiedIds.add(o.id);
                  sendDeviceNotification('🛍️ طلب جديد وارد لمتجر LC!', {
                    body: `طلب جديد بقيمة ${formatPrice(o.totalUSD, o.currency)} من الزبون (${o.customer?.name || 'زبون جديد'}) في ${o.customer?.city || 'العراق'}.`,
                    type: 'order_new',
                    orderId: o.id
                  }).catch(() => {});
                }
              }
            });
            localStorage.setItem('lc_notified_orders_set', JSON.stringify(Array.from(notifiedIds).slice(-100)));
          } catch {
            // ignore
          }
        }
      }
    };

    const handleOnlineSync = () => {
      if (isAdminSessionActive()) {
        flushPendingProductOps().catch(console.warn);
      }
      smartSyncStorefrontCatalog(false).catch(console.warn);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnlineSync);

    return () => {
      isDisposed = true;
      unsubOrders();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnlineSync);
      window.removeEventListener('firestore-quota-exceeded', handleQuotaExceededEvent);
    };
  }, [
    isAdminVerified,
    user?.id,
    user?.uid,
    flushPendingProductOps,
    handleOrdersSnapshot,
    isAdminSessionActive,
    refreshShuffleSeed,
    smartSyncStorefrontCatalog,
  ]);

  // Sync to IndexedDB (unlimited) + LocalStorage (only when < 1.8MB) cleanly
  useEffect(() => {
    persistProductsToLocalCaches(products);
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem('lc_product_lists', JSON.stringify(productLists));
    } catch (e) {
      console.warn('Could not persist product lists to localStorage:', e);
    }
  }, [productLists]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      sealLocalStorageSync('lc_cart', cart);
      encryptLocalJson('lc_cart', cart).catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [cart]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      sealLocalStorageSync('lc_orders', orders);
      encryptLocalJson('lc_orders', orders).catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [orders]);

  useEffect(() => {
    if (user) {
      const timer = window.setTimeout(() => {
        sealLocalStorageSync('lc_user_session', user);
        encryptLocalJson('lc_user_session', user).catch(() => {});
      }, 0);
      return () => window.clearTimeout(timer);
    } else {
      clearEncryptedLocalStorage('lc_user_session');
    }
  }, [user]);

  // Global handler for Firestore Quota Exceeded events
  useEffect(() => {
    const handleQuotaExceeded = () => {
      showToast('⚠️ المتجر يعمل بنظام النسخ الاحتياطي المحلي حالياً بسبب الضغط العالي على الخادم. مشترياتك وطلباتك محفوظة بأمان على جهازك!');
    };
    window.addEventListener('firestore-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('firestore-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  // Centralized body scroll lock without clamping body height to 100dvh (prevents scroll jump & lighting flash when opening modals)
  const isAnyModalOpen = Boolean(
    selectedProduct || 
    isCartOpen || 
    isAuthOpen || 
    isMyOrdersOpen || 
    isCheckoutOpen || 
    isOrderSuccessOpen ||
    isNotificationCenterOpen ||
    lightboxState.isOpen
  );

  useEffect(() => {
    if (!isAnyModalOpen) return;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;
    const prevOverflow = document.body.style.overflow;
    const prevPosition = document.body.style.position;
    const prevTop = document.body.style.top;
    const prevLeft = document.body.style.left;
    const prevRight = document.body.style.right;
    const prevWidth = document.body.style.width;

    // iOS-safe scroll lock: prevents background rubber-banding and keeps exact scroll offset on close
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.position = prevPosition;
      document.body.style.top = prevTop;
      document.body.style.left = prevLeft;
      document.body.style.right = prevRight;
      document.body.style.width = prevWidth;
      window.scrollTo({ top: savedScrollY, behavior: 'auto' });
    };
  }, [isAnyModalOpen]);

  // Customer-visible store catalog: completely exclude products whose total inventory is 0
  const inStockStoreProducts = useMemo(() => {
    return products.filter((p) => isProductInStock(p));
  }, [products]);

  // Dynamic Categories filtered by the active List (Hierarchical 2-tier structure)
  const dynamicCategories = useMemo(() => {
    if (activeListId !== 'all') {
      const activeList = productLists.find((l) => l.id === activeListId);
      if (activeList) {
        const unique = new Map<string, string>();
        
        // Include categories assigned directly to this list
        (activeList.categories || []).forEach((c) => {
          if (c && c.trim()) {
            unique.set(c.trim(), c.trim());
          }
        });

        // Also include categories of available products that belong to this list
        const listProducts = inStockStoreProducts.filter((p) =>
          doesProductBelongToList(p, activeList, productLists)
        );

        listProducts.forEach((p) => {
          if (p.categoryLabel && p.categoryLabel.trim()) {
            unique.set(p.categoryLabel.trim(), p.categoryLabel.trim());
          }
        });

        const list = [{ id: 'all', label: `كافة أقسام (${activeList.name})` }];
        unique.forEach((label, id) => {
          list.push({ id, label });
        });
        return list;
      }
    }

    // Default: categories across available products in the store
    const list = [{ id: 'all', label: 'كافة الأقسام' }];
    const unique = new Map<string, string>();
    inStockStoreProducts.forEach((p) => {
      if (p && p.categoryLabel && p.categoryLabel.trim()) {
        unique.set(p.categoryLabel.trim(), p.categoryLabel.trim());
      }
    });
    productLists.forEach((l) => {
      (l.categories || []).forEach((c) => {
        if (c && c.trim()) {
          unique.set(c.trim(), c.trim());
        }
      });
    });

    unique.forEach((label, id) => {
      list.push({ id, label });
    });
    return list;
  }, [inStockStoreProducts, activeListId, productLists]);

  // Helper to get effective available stock count for a product (or a specific variant option)
  const getProductStock = (p: Product, selectedOption?: string): number => {
    if (!p) return 0;
    const variants = getProductVariants(p);
    if (variants.length > 0) {
      if (selectedOption) {
        const matched = variants.find((v) => v.name === selectedOption.trim());
        if (matched) return Math.max(0, matched.stockCount);
      }
      const firstAvail = variants.find((v) => v.stockCount > 0) || variants[0];
      return Math.max(0, firstAvail?.stockCount || 0);
    }
    if (p.inStock === false) return 0;
    return typeof p.stockCount === 'number' ? Math.max(0, p.stockCount) : 10;
  };

  // Cart operations
  const handleAddToCart = (product: Product, quantity = 1, selectedOption?: string) => {
    if (!product || !product.id) return;
    const variants = getProductVariants(product);
    const firstAvailVariant = variants.find((v) => v.stockCount > 0) || variants[0];
    const effectiveOption = selectedOption?.trim() || (variants.length > 0 ? firstAvailVariant?.name : undefined);
    const matchedVariant = effectiveOption ? variants.find((v) => v.name === effectiveOption) : undefined;
    const availableStock = getProductStock(product, effectiveOption);

    if (availableStock <= 0) {
      showToast(
        effectiveOption
          ? `عذراً، الخيار (${effectiveOption}) من "${product.name}" نفذ من المخزون حالياً`
          : `عذراً، المنتج "${product.name}" نفذ من المخزون حالياً`
      );
      return;
    }

    const effectiveOptionLabel = effectiveOption
      ? (product.customOptionLabel?.trim() || 'الخانة المحددة')
      : undefined;
    const effectiveOptionImage = matchedVariant?.image || undefined;

    setCart((prev) => {
      const existing = prev.find(
        (item) =>
          item?.product?.id === product.id &&
          (item?.selectedOption || '') === (effectiveOption || '')
      );
      if (existing) {
        const nextQty = Math.min(availableStock, (existing.quantity || 1) + quantity);
        return prev.map((item) =>
          item?.product?.id === product.id &&
          (item?.selectedOption || '') === (effectiveOption || '')
            ? {
                ...item,
                product,
                quantity: nextQty,
                selectedOption: effectiveOption,
                selectedOptionLabel: effectiveOptionLabel,
                ...(effectiveOptionImage ? { selectedOptionImage: effectiveOptionImage } : {})
              }
            : item
        );
      }
      const initialQty = Math.min(availableStock, Math.max(1, quantity));
      return [
        ...prev,
        {
          product,
          quantity: initialQty,
          ...(effectiveOption ? { selectedOption: effectiveOption, selectedOptionLabel: effectiveOptionLabel } : {}),
          ...(effectiveOptionImage ? { selectedOptionImage: effectiveOptionImage } : {})
        }
      ];
    });
    showToast(
      effectiveOption
        ? `تمت إضافة "${product.name}" (${effectiveOption}) إلى السلة`
        : `تمت إضافة "${product.name || 'المنتج'}" إلى السلة`
    );
  };

  const handleUpdateQuantity = (productId: string, quantity: number, selectedOption?: string) => {
    if (quantity <= 0) {
      handleRemoveItem(productId, selectedOption);
      return;
    }
    const storeProduct = products.find((p) => p.id === productId);
    const maxStock = storeProduct ? getProductStock(storeProduct, selectedOption) : 999;
    if (quantity > maxStock) {
      showToast('عذراً، هذا هو الحد الأقصى المسموح به للطلب حالياً');
    }
    const clampedQty = Math.max(1, Math.min(quantity, maxStock || 1));

    setCart((prev) =>
      prev.map((item) =>
        item?.product?.id === productId &&
        (selectedOption === undefined || (item?.selectedOption || '') === (selectedOption || ''))
          ? { ...item, quantity: clampedQty }
          : item
      )
    );
  };

  const handleRemoveItem = (productId: string, selectedOption?: string) => {
    setCart((prev) =>
      prev.filter(
        (item) =>
          !(
            item?.product?.id === productId &&
            (selectedOption === undefined || (item?.selectedOption || '') === (selectedOption || ''))
          )
      )
    );
  };

  // Buy Now flow
  const handleBuyNow = (product: Product, quantity = 1, selectedOption?: string) => {
    if (!product || !product.id) return;
    const variants = getProductVariants(product);
    const firstAvailVariant = variants.find((v) => v.stockCount > 0) || variants[0];
    const effectiveOption = selectedOption?.trim() || (variants.length > 0 ? firstAvailVariant?.name : undefined);
    const matchedVariant = effectiveOption ? variants.find((v) => v.name === effectiveOption) : undefined;
    const availableStock = getProductStock(product, effectiveOption);

    if (availableStock <= 0) {
      showToast(
        effectiveOption
          ? `عذراً، الخيار (${effectiveOption}) من "${product.name}" نفذ من المخزون حالياً`
          : `عذراً، المنتج "${product.name}" نفذ من المخزون حالياً`
      );
      return;
    }
    const clampedQty = Math.min(availableStock, Math.max(1, quantity));

    const effectiveOptionLabel = effectiveOption
      ? (product.customOptionLabel?.trim() || 'الخانة المحددة')
      : undefined;
    const effectiveOptionImage = matchedVariant?.image || undefined;

    setCart((prev) => {
      const existing = prev.find(
        (item) =>
          item?.product?.id === product.id &&
          (item?.selectedOption || '') === (effectiveOption || '')
      );
      if (existing) {
        return prev.map((item) =>
          item?.product?.id === product.id &&
          (item?.selectedOption || '') === (effectiveOption || '')
            ? {
                ...item,
                product,
                quantity: clampedQty,
                selectedOption: effectiveOption,
                selectedOptionLabel: effectiveOptionLabel,
                ...(effectiveOptionImage ? { selectedOptionImage: effectiveOptionImage } : {})
              }
            : item
        );
      }
      return [
        ...prev,
        {
          product,
          quantity: clampedQty,
          ...(effectiveOption ? { selectedOption: effectiveOption, selectedOptionLabel: effectiveOptionLabel } : {}),
          ...(effectiveOptionImage ? { selectedOptionImage: effectiveOptionImage } : {})
        }
      ];
    });

    if (!userRef.current) {
      setAuthReason('لتأكيد عملية الشراء والتوصيل لموقعك، يرجى تسجيل الدخول برقم هاتفك أولاً');
      setPendingCheckoutAfterAuth(true);
      setIsAuthOpen(true);
    } else {
      setIsCheckoutOpen(true);
    }
  };

  // Stable refs + callbacks so React.memo(ProductCard) avoids re-rendering unchanged cards on keystrokes/toasts/modals
  const handleAddToCartRef = useRef(handleAddToCart);
  handleAddToCartRef.current = handleAddToCart;
  const handleBuyNowRef = useRef(handleBuyNow);
  handleBuyNowRef.current = handleBuyNow;

  const handleQuickViewCard = useCallback((p: Product) => {
    setSelectedProduct(p);
  }, []);

  const handleAddToCartCard = useCallback((p: Product, selectedOption?: string) => {
    handleAddToCartRef.current(p, 1, selectedOption);
  }, []);

  const handleBuyNowCard = useCallback((p: Product, selectedOption?: string) => {
    handleBuyNowRef.current(p, 1, selectedOption);
  }, []);

  const handleOpenZoomCard = useCallback((images: string[], initialIndex: number, title: string) => {
    setLightboxState({
      isOpen: true,
      images,
      initialIndex,
      title
    });
  }, []);

  // User auth
  const handleLoginSuccess = (loggedInUser: User) => {
    setUser(loggedInUser);
    showToast(`أهلاً بك يا ${loggedInUser.name}`);
    if (pendingCheckoutAfterAuth) {
      setPendingCheckoutAfterAuth(false);
      setIsCheckoutOpen(true);
    }
  };

  const handleLogout = async () => {
    await signOutFirebase().catch(() => {});
    clearEncryptedLocalStorage('lc_user_session');
    clearEncryptedLocalStorage('lc_orders');
    setUser(null);
    setOrders([]);
    showToast('تم تسجيل الخروج بأمان');
  };

  const handleProceedToCheckoutFromCart = () => {
    setIsCartOpen(false);
    if (!user) {
      setAuthReason('يرجى تسجيل الدخول لتحديد موقع التوصيل واستلام الطلب كاش');
      setPendingCheckoutAfterAuth(true);
      setIsAuthOpen(true);
    } else {
      setIsCheckoutOpen(true);
    }
  };

  const handleOrderPlaced = async (newOrder: Order) => {
    // Re-enforce authoritative catalog prices & sanitize customer fields at root boundary
    const enforced = enforceCatalogPricesOnCart(newOrder.items || [], productsRef.current);
    const integrity = verifyOrderIntegrity(enforced.items, productsRef.current);
    const authoritativeSubtotal = integrity.correctSubtotalUSD;
    const isFreeShipping = freeShippingConfig.enabled && authoritativeSubtotal >= freeShippingConfig.minOrderAmountIQD;
    const verifiedShipping = isFreeShipping ? 0 : Math.max(0, Number(newOrder.shippingUSD) || 0);
    const compactItems = enforced.items.map((item) => {
      if (!item?.product) return item;
      const { images: _dropImages, description: _dropDesc, ...compactProduct } = item.product;
      return { ...item, product: compactProduct as Product };
    });
    const verifiedOrder: Order = {
      ...newOrder,
      ownerUid: newOrder.ownerUid || user?.uid || user?.id,
      userId: newOrder.userId || user?.id,
      items: compactItems,
      subtotalUSD: authoritativeSubtotal,
      shippingUSD: verifiedShipping,
      totalUSD: authoritativeSubtotal,
      isFreeShipping,
      customer: {
        ...newOrder.customer,
        name: sanitizeInput(newOrder.customer?.name || '', 80),
        phone: sanitizeInput(newOrder.customer?.phone || '', 30),
        city: sanitizeInput(newOrder.customer?.city || '', 50),
        address: sanitizeInput(newOrder.customer?.address || '', 250),
        notes: newOrder.customer?.notes ? sanitizeInput(newOrder.customer.notes, 300) : '',
      }
    };

    setOrders((prev) => [verifiedOrder, ...prev]);
    setCart([]);
    setIsCheckoutOpen(false); // Close checkout modal
    setIsCartOpen(false);     // Close cart drawer
    setSelectedProduct(null); // Close any active product modal
    setReturnToProductOnCancel(null); // Clear return product state
    setLatestOrder(verifiedOrder);
    setIsOrderSuccessOpen(true);
    showToast(`تم استلام طلبك بنجاح! رقم الطلب: ${verifiedOrder.orderNumber}`);

    // If an admin or staff member is verified on this device, fire admin notification
    if (isAdminVerifiedRef.current) {
      try {
        const notifiedIds = new Set<string>(
          JSON.parse(localStorage.getItem('lc_notified_orders_set') || '[]')
        );
        if (!notifiedIds.has(verifiedOrder.id)) {
          notifiedIds.add(verifiedOrder.id);
          localStorage.setItem('lc_notified_orders_set', JSON.stringify(Array.from(notifiedIds).slice(-100)));

          sendDeviceNotification('🛍️ طلب جديد وارد لمتجر LC!', {
            body: `طلب جديد بقيمة ${formatPrice(verifiedOrder.totalUSD, verifiedOrder.currency)} من الزبون (${verifiedOrder.customer?.name || 'زبون جديد'}) في ${verifiedOrder.customer?.city || 'العراق'}.`,
            type: 'order_new',
            orderId: verifiedOrder.id
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
    }

    // Persist to Firebase Cloud Firestore
    try {
      await saveOrderToFirestore(verifiedOrder);
      // Trigger real background Web Push to all registered admin devices (non-blocking)
      sendOrderPushNotificationToServer(verifiedOrder.id).catch(() => {});
    } catch (e) {
      console.warn('Firebase order sync error:', e);
    }
  };

  // Admin Portal Actions
  const handleAddProduct = async (newProduct: Product, targetListIds?: string[]) => {
    // 1. Fit product cleanly under Firestore's 1MB document limit before persisting anywhere
    const preparedProduct = await fitProductForFirestore(newProduct);

    // 2. Track in memory + IndexedDB pending save queue so 5MB localStorage limit never drops new products
    pendingDeletesRef.current = pendingDeletesRef.current.filter((id) => id !== preparedProduct.id);
    writePendingProductDeletes(pendingDeletesRef.current);
    pendingSavesRef.current = {
      ...pendingSavesRef.current,
      [preparedProduct.id]: preparedProduct,
    };
    writePendingProductSaves(pendingSavesRef.current);

    // 3. Instantly update products state and persist to IndexedDB
    setProducts((prev) => {
      const updated = [preparedProduct, ...prev.filter((p) => p && p.id !== preparedProduct.id)];
      persistProductsToLocalCaches(updated);
      return updated;
    });

    if (targetListIds && targetListIds.length > 0) {
      setProductLists((prev) => {
        const updatedLists = prev.map((list) => {
          if (targetListIds.includes(list.id)) {
            const listCats = list.categories || [];
            const hasCat = preparedProduct.categoryLabel && listCats.includes(preparedProduct.categoryLabel);
            const updatedCats = preparedProduct.categoryLabel && !hasCat ? [...listCats, preparedProduct.categoryLabel] : listCats;
            const updatedIds = !list.productIds.includes(preparedProduct.id)
              ? [...list.productIds, preparedProduct.id]
              : list.productIds;
            const updated = { ...list, categories: updatedCats, productIds: updatedIds };
            saveProductListToFirestore(updated).catch(console.warn);
            return updated;
          }
          return list;
        });
        try {
          localStorage.setItem('lc_product_lists', JSON.stringify(updatedLists));
        } catch {}
        return updatedLists;
      });
    }
    showToast(`تم نشر "${preparedProduct.name}" في المتجر بنجاح`);

    // 4. Sync to Firestore
    try {
      await saveProductToFirestore(preparedProduct);
      const nextSaves = { ...pendingSavesRef.current };
      delete nextSaves[preparedProduct.id];
      pendingSavesRef.current = nextSaves;
      writePendingProductSaves(nextSaves);
    } catch (e) {
      console.warn('Firebase product save error:', e);
      const msg = e instanceof Error ? e.message.toLowerCase() : '';
      if (msg.includes('exceeds the maximum') || msg.includes('invalid-argument') || msg.includes('too large')) {
        const nextSaves = { ...pendingSavesRef.current };
        delete nextSaves[preparedProduct.id];
        pendingSavesRef.current = nextSaves;
        writePendingProductSaves(nextSaves);
        showToast('تعذر رفع المنتج للسحابة لكبر حجم الصور — قلل عدد الصور وحاول مجدداً');
      } else if (msg.includes('permission')) {
        showToast('تعذر الحفظ بالسحابة بسبب صلاحيات أو طول اسم المنتج (أقل من 200 حرف)');
      }
    }
  };

  const handleUpdateProduct = async (
    updated: Product,
    targetListIds?: string[],
    options?: { skipBumpMeta?: boolean; silent?: boolean }
  ) => {
    const preparedProduct = await fitProductForFirestore(updated);

    pendingDeletesRef.current = pendingDeletesRef.current.filter((id) => id !== preparedProduct.id);
    writePendingProductDeletes(pendingDeletesRef.current);
    pendingSavesRef.current = {
      ...pendingSavesRef.current,
      [preparedProduct.id]: preparedProduct,
    };
    writePendingProductSaves(pendingSavesRef.current);

    setProducts((prev) => {
      const next = prev.map((p) => (p.id === preparedProduct.id ? preparedProduct : p));
      if (!options?.silent) {
        persistProductsToLocalCaches(next);
      }
      return next;
    });
    if (targetListIds) {
      setProductLists((prev) =>
        prev.map((list) => {
          const shouldInclude = targetListIds.includes(list.id);
          const listCats = list.categories || [];
          const hasCat = preparedProduct.categoryLabel && listCats.includes(preparedProduct.categoryLabel);
          
          if (shouldInclude) {
            const updatedCats = preparedProduct.categoryLabel && !hasCat ? [...listCats, preparedProduct.categoryLabel] : listCats;
            const updatedIds = !list.productIds.includes(preparedProduct.id) ? [...list.productIds, preparedProduct.id] : list.productIds;
            const updatedList = { ...list, categories: updatedCats, productIds: updatedIds };
            saveProductListToFirestore(updatedList).catch(console.warn);
            return updatedList;
          } else {
            const isCurrentlyIncluded = list.productIds.includes(preparedProduct.id);
            if (isCurrentlyIncluded) {
              const updatedList = { ...list, productIds: list.productIds.filter((id) => id !== preparedProduct.id) };
              saveProductListToFirestore(updatedList).catch(console.warn);
              return updatedList;
            }
          }
          return list;
        })
      );
    }
    if (!options?.silent) {
      showToast(`تم حفظ تعديلات "${preparedProduct.name}"`);
    }

    // Sync to Firestore
    try {
      await saveProductToFirestore(preparedProduct, { skipBumpMeta: options?.skipBumpMeta });
      const nextSaves = { ...pendingSavesRef.current };
      delete nextSaves[preparedProduct.id];
      pendingSavesRef.current = nextSaves;
      writePendingProductSaves(nextSaves);
    } catch (e) {
      console.warn('Firebase product update error:', e);
      const msg = e instanceof Error ? e.message.toLowerCase() : '';
      if (msg.includes('exceeds the maximum') || msg.includes('invalid-argument') || msg.includes('too large')) {
        const nextSaves = { ...pendingSavesRef.current };
        delete nextSaves[preparedProduct.id];
        pendingSavesRef.current = nextSaves;
        writePendingProductSaves(nextSaves);
        showToast('تعذر حفظ التعديل بالسحابة لكبر حجم الصور — قلل عدد الصور وحاول مجدداً');
      }
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    // 1. Remove any pending save for this product and queue pending delete until server confirms
    if (pendingSavesRef.current[productId]) {
      const nextSaves = { ...pendingSavesRef.current };
      delete nextSaves[productId];
      pendingSavesRef.current = nextSaves;
      writePendingProductSaves(nextSaves);
    }
    if (!pendingDeletesRef.current.includes(productId)) {
      pendingDeletesRef.current = [...pendingDeletesRef.current, productId];
      writePendingProductDeletes(pendingDeletesRef.current);
    }

    setProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      persistProductsToLocalCaches(next);
      return next;
    });
    setSelectedProduct((prev) => (prev && prev.id === productId ? null : prev));
    setCart((prev) => prev.filter((c) => c?.product?.id !== productId));
    setProductLists((prev) =>
      prev.map((list) => {
        if (list.productIds.includes(productId)) {
          const updated = {
            ...list,
            productIds: list.productIds.filter((id) => id !== productId)
          };
          saveProductListToFirestore(updated).catch(console.warn);
          return updated;
        }
        return list;
      })
    );
    showToast('تم حذف المنتج من المتجر');

    // 2. Delete from Firestore and clear from pending delete queue once confirmed
    try {
      await deleteProductFromFirestore(productId);
      pendingDeletesRef.current = pendingDeletesRef.current.filter((id) => id !== productId);
      writePendingProductDeletes(pendingDeletesRef.current);
    } catch (e) {
      console.warn('Firebase product delete error:', e);
    }
  };

  const handleAddList = async (newList: ProductList) => {
    const listWithOrder: ProductList = {
      ...newList,
      sortOrder: typeof newList.sortOrder === 'number' ? newList.sortOrder : productLists.length,
    };
    setProductLists((prev) => sortProductLists([...prev, listWithOrder]));
    showToast(`تم إنشاء قائمة "${listWithOrder.name}" بنجاح`);

    try {
      await saveProductListToFirestore(listWithOrder);
    } catch (e) {
      console.warn('Firebase list save error:', e);
    }
  };

  const handleUpdateList = async (updatedList: ProductList) => {
    setProductLists((prev) =>
      sortProductLists(prev.map((l) => (l.id === updatedList.id ? updatedList : l)))
    );
    showToast(`تم حفظ تعديلات قائمة "${updatedList.name}"`);

    try {
      await saveProductListToFirestore(updatedList);
    } catch (e) {
      console.warn('Firebase list update error:', e);
    }
  };

  const handleReorderLists = async (reorderedLists: ProductList[]) => {
    const normalized = reorderedLists.map((list, idx) => ({
      ...list,
      sortOrder: idx,
    }));
    setProductLists(normalized);
    idbSet('lc_product_lists', normalized).catch(() => {});
    try {
      localStorage.setItem('lc_product_lists', JSON.stringify(normalized));
    } catch (e) {
      console.warn(e);
    }
    showToast('تم حفظ تسلسل ترتيب القوائم بنجاح ✓');

    try {
      await saveProductListsOrderToFirestore(normalized);
    } catch (e) {
      console.warn('Firebase lists reorder error:', e);
    }
  };

  const handleDeleteList = async (listId: string) => {
    // Save to locally deleted list IDs list
    try {
      const saved = localStorage.getItem('lc_deleted_list_ids');
      const list = saved ? JSON.parse(saved) : [];
      if (!list.includes(listId)) {
        list.push(listId);
        localStorage.setItem('lc_deleted_list_ids', JSON.stringify(list));
      }
    } catch (e) {
      console.warn(e);
    }

    setProductLists((prev) => prev.filter((l) => l.id !== listId));
    if (activeListId === listId) {
      setActiveListId('all');
    }
    showToast('تم حذف القائمة');

    try {
      await deleteProductListFromFirestore(listId);
    } catch (e) {
      console.warn('Firebase list delete error:', e);
    }
  };

  // Helper to adjust stock quantities for an order's items (+1 to restore, -1 to deduct)
  // Computes updates synchronously from productsRef so React batching can never drop Firestore syncs,
  // and persists via targeted updateDoc on stock fields only.
  const adjustStockForOrderItems = async (
    orderItems: CartItem[],
    direction: 'deduct' | 'restore'
  ): Promise<{ updatedCount: number; failedCount: number; summary: string[] }> => {
    if (!orderItems || orderItems.length === 0) {
      return { updatedCount: 0, failedCount: 0, summary: [] };
    }

    // Group ordered items by productId -> array of { option, qty }
    const itemsByProductId = new Map<string, Array<{ option?: string; qty: number }>>();
    orderItems.forEach((item) => {
      const pid = String(item?.product?.id || '').trim();
      const qty = Math.max(1, Math.floor(Number(item?.quantity) || 1));
      if (pid) {
        const list = itemsByProductId.get(pid) || [];
        const rawOpt = item.selectedOption?.trim() || item.selectedSize?.trim() || '';
        list.push({ option: rawOpt || undefined, qty });
        itemsByProductId.set(pid, list);
      }
    });

    if (itemsByProductId.size === 0) {
      return { updatedCount: 0, failedCount: 0, summary: [] };
    }

    const summary: string[] = [];

    const applyStockDeltaToProduct = (p: Product, recordSummary: boolean): Product => {
      const entries = itemsByProductId.get(String(p.id || '').trim());
      if (!entries || entries.length === 0) return p;

      const variants = getProductVariants(p);
      if (variants.length > 0) {
        const updatedVariants = variants.map((v) => ({ ...v }));
        entries.forEach(({ option, qty }) => {
          const normOpt = (option || '').trim().toLowerCase();
          let targetIdx = normOpt
            ? updatedVariants.findIndex((v) => v.name.trim().toLowerCase() === normOpt)
            : 0;
          if (targetIdx === -1 && normOpt) {
            targetIdx = updatedVariants.findIndex(
              (v) =>
                v.name.trim().toLowerCase().includes(normOpt) ||
                normOpt.includes(v.name.trim().toLowerCase())
            );
          }
          if (targetIdx === -1) targetIdx = 0;
          if (updatedVariants[targetIdx]) {
            const cur = Math.max(0, Math.floor(Number(updatedVariants[targetIdx].stockCount) || 0));
            const nextVal = direction === 'deduct' ? Math.max(0, cur - qty) : cur + qty;
            updatedVariants[targetIdx].stockCount = nextVal;
            if (recordSummary) {
              summary.push(`${p.name} (${updatedVariants[targetIdx].name}) × ${qty}`);
            }
          }
        });
        const newTotalStock = updatedVariants.reduce(
          (sum, v) => sum + Math.max(0, Math.floor(Number(v.stockCount) || 0)),
          0
        );
        return {
          ...p,
          variantOptions: updatedVariants,
          customOptions: updatedVariants.map((v) => v.name),
          stockCount: newTotalStock,
          inStock: newTotalStock > 0
        };
      }

      const totalDelta = entries.reduce((sum, e) => sum + e.qty, 0);
      const currentStock =
        typeof p.stockCount === 'number'
          ? Math.max(0, Math.floor(p.stockCount))
          : p.inStock === false
          ? 0
          : 10;
      const newStock =
        direction === 'deduct' ? Math.max(0, currentStock - totalDelta) : currentStock + totalDelta;
      if (recordSummary) {
        summary.push(`${p.name} × ${totalDelta}`);
      }
      return {
        ...p,
        stockCount: newStock,
        inStock: newStock > 0
      };
    };

    const currentProducts = Array.isArray(productsRef.current) ? productsRef.current : products;
    const updatedProductsToSync: Product[] = [];
    const nextProducts = currentProducts.map((p) => {
      if (!p || !itemsByProductId.has(String(p.id || '').trim())) return p;
      const updatedProd = applyStockDeltaToProduct(p, true);
      updatedProductsToSync.push(updatedProd);
      return updatedProd;
    });

    if (updatedProductsToSync.length === 0) {
      return { updatedCount: 0, failedCount: 0, summary: [] };
    }

    productsRef.current = nextProducts;
    setProducts(nextProducts);
    persistProductsToLocalCaches(nextProducts);

    // Also keep selectedProduct in sync if currently viewing it
    setSelectedProduct((prevSelected) => {
      if (!prevSelected || !itemsByProductId.has(String(prevSelected.id || '').trim())) {
        return prevSelected;
      }
      return applyStockDeltaToProduct(prevSelected, false);
    });

    // Persist updated stock directly to Firestore via targeted updateDoc
    const results = await Promise.allSettled(
      updatedProductsToSync.map((prod) => updateProductStockInFirestore(prod))
    );
    const failedCount = results.filter((r) => r.status === 'rejected').length;
    if (failedCount > 0) {
      console.warn(`Failed to sync stock update for ${failedCount} product(s) to Firestore`);
    }

    return { updatedCount: updatedProductsToSync.length, failedCount, summary };
  };

  const buildOrderItemsSummary = (items: CartItem[] | undefined): string => {
    const safeItems = Array.isArray(items) ? items : [];
    const shown = safeItems
      .slice(0, 4)
      .map((it) => `${it?.product?.name || 'منتج'} × ${it?.quantity || 1}`)
      .join('، ');
    const extraCount = safeItems.length > 4 ? ` (+${safeItems.length - 4})` : '';
    return `${shown}${extraCount}`.slice(0, 290) || 'طلب متجر';
  };

  const recordOrderActionAudit = (
    targetOrder: Order | undefined,
    action: OrderAuditAction,
    note?: string
  ) => {
    if (!targetOrder) return;
    const actor = adminSession?.staff;
    const actorId = actor?.id || 'admin-master';
    const actorName = actor?.name || 'المدير العام';
    const actorRole: 'admin' | 'manager' = actor?.role === 'admin' ? 'admin' : 'manager';

    appendOrderAuditLog({
      orderId: targetOrder.id,
      orderNumber: targetOrder.orderNumber || targetOrder.id,
      action,
      actorId,
      actorName,
      actorRole,
      customerName: targetOrder.customer?.name || 'زبون',
      customerPhone: targetOrder.customer?.phone || '',
      totalIQD: getOrderProductsSubtotalIQD(targetOrder),
      itemsSummary: buildOrderItemsSummary(targetOrder.items),
      ...(note ? { note } : {})
    }).catch((err) => {
      console.warn('Order audit log write error:', err);
    });
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    newStatus: 'pending' | 'approved' | 'rejected' | 'returned' | 'delivered',
    note?: string
  ) => {
    const currentOrders = Array.isArray(ordersRef.current) ? ordersRef.current : orders;
    const targetOrder = currentOrders.find((o) => o.id === orderId);
    const wasStockDeducted = targetOrder
      ? typeof targetOrder.stockDeducted === 'boolean'
        ? targetOrder.stockDeducted
        : targetOrder.status === 'approved' || targetOrder.status === 'delivered'
      : false;

    // IMPORTANT: Rejecting an order does NOT restore stock yet — stock only returns when moved to 'returned' (تم الإرجاع).
    let nextStockDeducted = wasStockDeducted;
    let effectiveNote = note;
    let stockResult: { updatedCount: number; failedCount: number; summary: string[] } | null = null;

    if (newStatus === 'approved' || newStatus === 'delivered') {
      nextStockDeducted = true;
      if (targetOrder && !wasStockDeducted) {
        stockResult = await adjustStockForOrderItems(targetOrder.items, 'deduct');
      }
    } else if (newStatus === 'returned' || newStatus === 'pending') {
      nextStockDeducted = false;
      if (targetOrder && wasStockDeducted) {
        stockResult = await adjustStockForOrderItems(targetOrder.items, 'restore');
        if (newStatus === 'returned') {
          if (stockResult.failedCount > 0) {
            effectiveNote = 'تم الإرجاع — تعذر حفظ تعديل المخزون في السحابة، يرجى المحاولة مرة أخرى';
          } else if (stockResult.updatedCount === 0) {
            effectiveNote = 'تم نقل الطلب إلى تم الإرجاع (المنتج غير موجود حالياً بالمخزون)';
          } else {
            effectiveNote = 'تم الإرجاع من شركة التوصيل — رجعت الكمية للمخزون';
          }
        }
      } else if (newStatus === 'returned') {
        effectiveNote = 'تم نقل الطلب إلى تم الإرجاع (لم تكن الكمية مخصومة من المخزون)';
      }
    }

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: newStatus,
              stockDeducted: nextStockDeducted,
              ...(effectiveNote ? { adminNotes: effectiveNote } : {})
            }
          : o
      )
    );
    if (newStatus === 'approved') {
      showToast(
        stockResult && stockResult.failedCount > 0
          ? 'تمت الموافقة على الطلب لكن تعذر حفظ خصم المخزون في السحابة'
          : 'تمت الموافقة على الطلب وخصم الكمية من المخزون'
      );
    }
    if (newStatus === 'rejected') showToast('تم نقل الطلب إلى قسم المرفوضة (بدون إرجاع للمخزون حتى تضغط تم الإرجاع)');
    if (newStatus === 'returned') {
      if (stockResult && stockResult.failedCount > 0) {
        showToast('تعذر حفظ زيادة المخزون في السحابة — جرب إعادة المحاولة');
      } else if (stockResult && stockResult.updatedCount > 0) {
        showToast(`تم إرجاع الكمية للمخزون بنجاح: ${stockResult.summary.join('، ')}`);
      } else if (!wasStockDeducted) {
        showToast('تم نقل الطلب إلى تم الإرجاع (الكمية لم تكن مخصومة سابقاً)');
      } else {
        showToast('تم نقل الطلب إلى تم الإرجاع لكن المنتج غير موجود حالياً بالمخزون');
      }
    }
    if (newStatus === 'delivered') showToast('تم تأكيد تسليم الطلب واستلام المبلغ كاش');

    if (
      targetOrder &&
      (newStatus === 'approved' || newStatus === 'rejected' || newStatus === 'returned' || newStatus === 'delivered')
    ) {
      recordOrderActionAudit(targetOrder, newStatus, effectiveNote);
    }

    try {
      await updateOrderStatusInFirestore(orderId, newStatus, {
        stockDeducted: nextStockDeducted,
        ...(effectiveNote ? { adminNotes: effectiveNote } : {})
      });
    } catch (e) {
      console.warn('Firebase order status update error:', e);
    }
  };

  const handleRestoreReturnedOrderStock = async (orderId: string, forceRestore = false) => {
    const currentOrders = Array.isArray(ordersRef.current) ? ordersRef.current : orders;
    const targetOrder = currentOrders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    if (!forceRestore && targetOrder.status === 'returned' && targetOrder.stockDeducted === false) {
      showToast('هذا الطلب موجود في قسم تم الإرجاع مسبقاً');
      return;
    }

    const wasStockDeducted =
      typeof targetOrder.stockDeducted === 'boolean'
        ? targetOrder.stockDeducted
        : targetOrder.status === 'approved' || targetOrder.status === 'delivered';

    const shouldRestore = forceRestore || wasStockDeducted;
    let returnNote = 'تم نقل الطلب إلى تم الإرجاع (لم تكن الكمية مخصومة من المخزون)';
    let stockResult: { updatedCount: number; failedCount: number; summary: string[] } | null = null;

    if (shouldRestore) {
      stockResult = await adjustStockForOrderItems(targetOrder.items, 'restore');
      if (stockResult.failedCount > 0) {
        returnNote = 'تم الإرجاع — تعذر حفظ تعديل المخزون في السحابة، يرجى المحاولة مرة أخرى';
      } else if (stockResult.updatedCount === 0) {
        returnNote = 'تم نقل الطلب إلى تم الإرجاع (المنتج غير موجود حالياً بالمخزون)';
      } else {
        returnNote = 'تم الإرجاع من شركة التوصيل — رجعت الكمية للمخزون';
      }
    }

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'returned', stockDeducted: false, adminNotes: returnNote }
          : o
      )
    );

    if (shouldRestore) {
      if (stockResult && stockResult.failedCount > 0) {
        showToast(`تعذر حفظ إرجاع مخزون الطلب #${targetOrder.orderNumber} في السحابة — جرب مرة ثانية`);
      } else if (stockResult && stockResult.updatedCount > 0) {
        showToast(
          `تم إرجاع كمية الطلب #${targetOrder.orderNumber} للمخزون بنجاح: ${stockResult.summary.join('، ')}`
        );
      } else {
        showToast(`تم نقل الطلب #${targetOrder.orderNumber} إلى تم الإرجاع (المنتج غير موجود حالياً بالمخزون)`);
      }
    } else {
      showToast(
        `تم نقل الطلب #${targetOrder.orderNumber} إلى تم الإرجاع (لم تكن الكمية مخصومة — تگدر تضيفها يدوياً من داخل الطلب)`
      );
    }

    recordOrderActionAudit(targetOrder, 'returned', returnNote);

    try {
      await updateOrderStatusInFirestore(orderId, 'returned', {
        stockDeducted: false,
        adminNotes: returnNote
      });
    } catch (e) {
      console.warn('Firebase return-stock update error:', e);
    }
  };

  const handleUpdateOrderPricing = async (orderId: string, updatedItems: CartItem[]) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const oldTotalIQD = getOrderProductsSubtotalIQD(targetOrder);

    const sanitizedItems: CartItem[] = (updatedItems || []).map((it) => {
      const rawPrice = Number(it?.product?.priceUSD ?? 0);
      const unitPriceIQD = Number.isFinite(rawPrice) ? Math.max(0, Math.round(rawPrice)) : 0;
      return {
        ...it,
        product: {
          ...it.product,
          priceUSD: unitPriceIQD,
          priceIQD: unitPriceIQD
        }
      };
    });

    const newSubtotalIQD = sanitizedItems.reduce((sum, it) => {
      const unitPrice = Math.max(0, Math.round(Number(it?.product?.priceUSD ?? 0) || 0));
      return sum + unitPrice * (it?.quantity || 1);
    }, 0);

    const minAmountIQD = freeShippingConfig?.minOrderAmountIQD || 50000;
    const nextIsFreeShipping = Boolean(
      freeShippingConfig?.enabled
        ? minAmountIQD > 0 && newSubtotalIQD >= minAmountIQD
        : targetOrder.isFreeShipping
    );
    const nextShippingUSD = nextIsFreeShipping ? 0 : 5000;

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              items: sanitizedItems,
              subtotalUSD: newSubtotalIQD,
              shippingUSD: nextShippingUSD,
              totalUSD: newSubtotalIQD,
              isFreeShipping: nextIsFreeShipping
            }
          : o
      )
    );

    showToast('تم تعديل سعر المنتج وتحديث إجمالي الطلب بنجاح ✅');

    if (oldTotalIQD !== newSubtotalIQD) {
      recordOrderActionAudit(
        {
          ...targetOrder,
          items: sanitizedItems,
          subtotalUSD: newSubtotalIQD,
          totalUSD: newSubtotalIQD
        },
        'price_adjusted',
        `تعديل مجموع المنتجات من ${oldTotalIQD.toLocaleString('ar-IQ')} د.ع إلى ${newSubtotalIQD.toLocaleString('ar-IQ')} د.ع`
      );
    }

    try {
      await updateOrderPricingInFirestore(orderId, {
        items: sanitizedItems,
        subtotalUSD: newSubtotalIQD,
        shippingUSD: nextShippingUSD,
        totalUSD: newSubtotalIQD,
        isFreeShipping: nextIsFreeShipping
      });
    } catch (e) {
      console.warn('Firebase order pricing update error:', e);
      showToast('تعذر حفظ تعديل السعر في السحابة، يرجى التحقق من الاتصال.');
    }
  };

  const handleUpdateDeliveredItemCost = async (params: {
    orderIds: string[];
    matchId?: string;
    matchName?: string;
    costPriceIQD: number;
  }) => {
    const cleanCost = Math.max(0, Math.round(Number(params.costPriceIQD) || 0));
    if (cleanCost <= 0 || !params.orderIds.length) return;
    const normalizedMatchName = (params.matchName || '').trim().toLowerCase();
    const orderIdSet = new Set(params.orderIds);

    const updatedOrdersToPersist: Order[] = [];

    const nextOrders = orders.map((o) => {
      if (!orderIdSet.has(o.id)) return o;
      let changed = false;
      const nextItems = (o.items || []).map((it) => {
        const isMatch = params.matchId
          ? it?.product?.id === params.matchId
          : normalizedMatchName !== '' && (it?.product?.name || '').trim().toLowerCase() === normalizedMatchName;
        if (!isMatch) return it;
        changed = true;
        return {
          ...it,
          product: {
            ...it.product,
            costPriceIQD: cleanCost
          }
        };
      });
      if (!changed) return o;
      const updatedOrder = { ...o, items: nextItems };
      updatedOrdersToPersist.push(updatedOrder);
      return updatedOrder;
    });

    if (updatedOrdersToPersist.length === 0) return;

    setOrders(nextOrders);

    try {
      await Promise.all(
        updatedOrdersToPersist.map((o) => updateOrderItemsInFirestore(o.id, o.items))
      );
      showToast('تم حفظ سعر الشراء وتحديث صافي الربح بنجاح');
    } catch (e) {
      console.warn('Firebase delivered item cost update error:', e);
      showToast('تعذر حفظ سعر الشراء في السحابة، يرجى التحقق من الاتصال.');
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    // If the deleted order had already deducted stock (approved or delivered), restore its quantities to inventory
    if (targetOrder && (targetOrder.status === 'approved' || targetOrder.status === 'delivered')) {
      adjustStockForOrderItems(targetOrder.items, 'restore');
    }

    if (targetOrder) {
      recordOrderActionAudit(
        targetOrder,
        'deleted',
        targetOrder.status === 'approved' || targetOrder.status === 'delivered'
          ? 'حذف طلب مفعّل مع إرجاع الكمية للمخزون'
          : undefined
      );
    }

    // Save to locally deleted order IDs list
    try {
      const saved = localStorage.getItem('lc_deleted_order_ids');
      const list = saved ? JSON.parse(saved) : [];
      if (!list.includes(orderId)) {
        list.push(orderId);
        localStorage.setItem('lc_deleted_order_ids', JSON.stringify(list));
      }
    } catch (e) {
      console.warn(e);
    }

    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    showToast(
      targetOrder && (targetOrder.status === 'approved' || targetOrder.status === 'delivered')
        ? 'تم حذف الطلب وإرجاع الكمية إلى المخزون تلقائياً'
        : 'تم حذف سجل الطلب'
    );

    try {
      await deleteOrderFromFirestore(orderId);
    } catch (e) {
      console.warn('Firebase order delete error:', e);
    }
  };

  // Archive monthly delivered profits & clear delivered + returned orders WITHOUT touching stock or pending/approved/rejected orders
  const handleClearDeliveredProfits = async (
    settlement?: ProfitSettlement,
    explicitOrderIds?: string[]
  ): Promise<number> => {
    const clearableOrders = orders.filter(
      (o) => o && (o.status === 'delivered' || o.status === 'returned')
    );
    const idsToClear =
      Array.isArray(explicitOrderIds) && explicitOrderIds.length > 0
        ? Array.from(new Set(explicitOrderIds.filter(Boolean)))
        : clearableOrders.map((o) => o.id).filter(Boolean);

    if (idsToClear.length === 0) {
      showToast('الطلبات المكتملة والراجعة مصفّرة حالياً بالفعل');
      return 0;
    }

    const clearIdSet = new Set(idsToClear);
    const deliveredClearedCount = orders.filter(
      (o) => o && clearIdSet.has(o.id) && o.status === 'delivered'
    ).length;
    const returnedClearedCount = orders.filter(
      (o) => o && clearIdSet.has(o.id) && o.status === 'returned'
    ).length;

    // Record deleted IDs locally so stale caches never resurrect cleared orders
    try {
      const saved = localStorage.getItem('lc_deleted_order_ids');
      const existing: string[] = saved ? JSON.parse(saved) : [];
      const merged = Array.from(new Set([...existing, ...idsToClear])).slice(-500);
      localStorage.setItem('lc_deleted_order_ids', JSON.stringify(merged));
    } catch (e) {
      console.warn(e);
    }

    // Cache the new settlement locally right away so Profit History tab reflects it immediately
    if (settlement) {
      try {
        const raw = localStorage.getItem('lc_profit_settlements');
        const list: ProfitSettlement[] = raw ? JSON.parse(raw) : [];
        const updated = [settlement, ...list.filter((s) => s && s.id !== settlement.id)].slice(0, 100);
        localStorage.setItem('lc_profit_settlements', JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
    }

    // Clear ONLY delivered & returned orders from state & cache (pending, approved, rejected stay intact; stock is untouched)
    setOrders((prev) => {
      const next = prev.filter((o) => o && !clearIdSet.has(o.id));
      sealLocalStorageSync('lc_orders', next);
      encryptLocalJson('lc_orders', next).catch(() => {});
      return next;
    });

    try {
      if (settlement) {
        await saveProfitSettlementAndClearDeliveredOrders(settlement, idsToClear);
        showToast(
          returnedClearedCount > 0
            ? `تم تصفية الحساب وحفظ ${deliveredClearedCount} مكتمل في «سجل الأرباح» ومسح ${returnedClearedCount} راجع`
            : `تم تصفية الأرباح وحفظ ${deliveredClearedCount} طلب مكتمل في «سجل الأرباح»`
        );
      } else {
        await deleteDeliveredOrdersBatchFromFirestore(idsToClear);
        showToast(
          returnedClearedCount > 0 && deliveredClearedCount === 0
            ? `تم تصفير وحذف ${returnedClearedCount} طلب راجع بنجاح (المخزون وباقي الطلبات محفوظة)`
            : `تم تصفية الحساب وحذف ${idsToClear.length} طلب مكتمل وراجع بنجاح (المخزون وباقي الطلبات محفوظة)`
        );
      }
      return idsToClear.length;
    } catch (e) {
      console.warn('Firebase settlement & clear orders error:', e);
      showToast('تم الحفظ محلياً لكن صار خطأ أثناء الحفظ بالسيرفر، تأكد من النت وأعد المحاولة');
      return idsToClear.length;
    }
  };

  // Randomized product list for storefront & marquee (fresh random order every visit, in-stock only)
  const randomizedProducts = useMemo(() => {
    return [...inStockStoreProducts].sort(
      (a, b) =>
        getSeededProductWeight(a?.id || '', shuffleSeed) -
        getSeededProductWeight(b?.id || '', shuffleSeed)
    );
  }, [inStockStoreProducts, shuffleSeed]);

  // Filtered products for customer storefront (strictly excludes depleted products)
  const { filteredProducts, isSimilarSearchFallback } = useMemo(() => {
    const baseFiltered = inStockStoreProducts.filter((p) => {
      if (!p) return false;

      // Custom List Filter (strictly isolated by productIds when assigned, fallback to category for unassigned)
      if (activeListId !== 'all') {
        const currentList = productLists.find((l) => l.id === activeListId);
        if (currentList && !doesProductBelongToList(p, currentList, productLists)) {
          return false;
        }
      }

      // Category filter
      if (activeCategory !== 'all') {
        const catLower = activeCategory.trim().toLowerCase();
        const pLabel = (p.categoryLabel || '').trim().toLowerCase();
        const pCat = (p.category || '').trim().toLowerCase();
        if (pCat !== catLower && pLabel !== catLower && pCat.replace(/\s+/g, '-') !== catLower) {
          return false;
        }
      }

      return true;
    });

    const trimmedQuery = deferredSearchQuery.trim();
    if (trimmedQuery) {
      const smartMatches = searchProductsSmart(baseFiltered, trimmedQuery);
      const hasSimilarOnly = smartMatches.length > 0 && smartMatches.every((m) => !m.allRequiredMatched);
      const productsList = smartMatches.map((m) => m.product);
      if (sortBy === 'price-asc') {
        productsList.sort((a, b) => (a?.priceUSD || 0) - (b?.priceUSD || 0));
      } else if (sortBy === 'price-desc') {
        productsList.sort((a, b) => (b?.priceUSD || 0) - (a?.priceUSD || 0));
      }
      // When sortBy is 'featured', keep the smart relevance order from searchProductsSmart
      return { filteredProducts: productsList, isSimilarSearchFallback: hasSimilarOnly };
    }

    const sorted = [...baseFiltered].sort((a, b) => {
      const priceA = a?.priceUSD || 0;
      const priceB = b?.priceUSD || 0;
      if (sortBy === 'price-asc') return priceA - priceB;
      if (sortBy === 'price-desc') return priceB - priceA;
      return (
        getSeededProductWeight(a?.id || '', shuffleSeed) -
        getSeededProductWeight(b?.id || '', shuffleSeed)
      );
    });
    return { filteredProducts: sorted, isSimilarSearchFallback: false };
  }, [inStockStoreProducts, activeListId, productLists, activeCategory, deferredSearchQuery, sortBy, shuffleSeed]);

  const totalCartCount = cart.reduce((sum, item) => sum + (item?.quantity || 0), 0);

  // Dedicated Full-Screen Blocking Gateway if Internet is Disconnected
  if (!isOnline) {
    return <FullOfflineScreen onRetry={() => window.location.reload()} />;
  }

  // Smooth Animated Page Transition between Storefront and Admin Portal
  return (
    <AnimatePresence mode="wait">
      {currentView === 'admin' ? (
        <motion.div
          key="admin-view"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <AdminPortal
            products={products}
            orders={orders}
            productLists={productLists}
            allCategories={allMasterCategories}
            currency={currency}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onAddList={handleAddList}
            onUpdateList={handleUpdateList}
            onDeleteList={handleDeleteList}
            onReorderLists={handleReorderLists}
            onAddCategories={handleAddStoreCategories}
            onDeleteCategory={handleDeleteStoreCategory}
            onRenameCategory={handleRenameStoreCategory}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onRestoreReturnedOrderStock={handleRestoreReturnedOrderStock}
            onUpdateOrderPricing={handleUpdateOrderPricing}
            onUpdateDeliveredItemCost={handleUpdateDeliveredItemCost}
            onDeleteOrder={handleDeleteOrder}
            onClearDeliveredProfits={handleClearDeliveredProfits}
            freeShippingConfig={freeShippingConfig}
            onUpdateFreeShippingConfig={handleUpdateFreeShippingConfig}
            onRefreshData={syncAllFromServer}
            adminSession={adminSession}
            onAdminLogin={(session) => {
              setAdminSession(session);
              encryptLocalJson('lc_admin_unlocked_session', session).catch(() => {});
            }}
            onClearAdminSession={() => {
              setAdminSession(null);
              clearEncryptedLocalStorage('lc_admin_unlocked_session');
            }}
            onLockAdmin={() => {
              try {
                sessionStorage.setItem('lc_has_played_intro', 'true');
                sessionStorage.setItem('lc_splash_shown', 'true');
              } catch {
                // ignore
              }
              setAdminSession(null);
              clearEncryptedLocalStorage('lc_admin_unlocked_session');
              setHasPlayedIntro(true);
              refreshShuffleSeed();
              window.location.hash = '';
              setCurrentView('store');
            }}
            onExitAdmin={() => {
              try {
                sessionStorage.setItem('lc_has_played_intro', 'true');
                sessionStorage.setItem('lc_splash_shown', 'true');
              } catch {
                // ignore
              }
              setHasPlayedIntro(true);
              refreshShuffleSeed();
              window.location.hash = '';
              setCurrentView('store');
            }}
          />
        </motion.div>
      ) : (
        <motion.div
          key="store-view"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={`relative min-h-[100dvh] ${siteTheme === 'light' ? 'theme-light bg-[#FAF8F5] text-neutral-900' : 'bg-[#09090B] text-neutral-100'} flex flex-col font-sans selection:bg-[#D4AF37]/25 selection:text-[#7A5912] overflow-x-clip`}
        >
          {/* High-End Brand Luxury Splash Screen Animation */}
          {!hasPlayedIntro && <SplashScreen onFinish={handleSplashFinish} siteTheme={siteTheme} />}
      
      {/* Toast Notification (Top-Center Floating Pill) */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            className="fixed top-16 left-1/2 -translate-x-1/2 z-[110] px-4 py-2.5 rounded-2xl bg-[#0A0A0E] md:bg-[#0A0A0E]/95 md:backdrop-blur-md border-2 border-[#D4AF37] text-neutral-100 text-xs font-extrabold shadow-[0_12px_36px_rgba(0,0,0,0.12)] flex items-center gap-2.5 max-w-[92vw]"
          >
            <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>{toastMessage}</span>
            <button 
              onClick={() => setToastMessage(null)}
              className="text-neutral-400 hover:text-neutral-200 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Customer Navigation Bar */}
      <Navbar
        user={user}
        cartCount={totalCartCount}
        siteTheme={siteTheme}
        onToggleTheme={toggleSiteTheme}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={() => {
          document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
        }}
        searchProducts={inStockStoreProducts}
        onSelectSearchProduct={(product) => setSelectedProduct(product)}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenAuth={() => {
          setAuthReason(undefined);
          setPendingCheckoutAfterAuth(false);
          setIsAuthOpen(true);
        }}
        onOpenMyOrders={() => setIsMyOrdersOpen(true)}
        onOpenNotifications={() => setIsNotificationCenterOpen(true)}
        onLogout={handleLogout}
        onOpenAdmin={() => {
          window.location.hash = '#admin';
          setCurrentView('admin');
        }}
        onToast={showToast}
      />

      {/* Brand Hero Showcase */}
      <Hero 
        onExploreClick={() => {
          const el = document.getElementById('catalog');
          el?.scrollIntoView({ behavior: 'smooth' });
        }}
        hasProducts={inStockStoreProducts.length > 0}
        freeShippingConfig={freeShippingConfig}
      />

      {/* Featured Products Interactive Marquee Strip */}
      {randomizedProducts.length > 0 && (
        <FeaturedMarqueeStrip
          products={randomizedProducts}
          onSelectProduct={(product) => setSelectedProduct(product)}
          isPaused={isAnyModalOpen}
        />
      )}

      {/* Main Catalog Section (Compact & Sleek) */}
      <main id="catalog" className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-3.5">
        
        {/* Unified Clean Filter, Lists & Search Area */}
        {inStockStoreProducts.length > 0 && (
          <div className="relative z-10 bg-[#121218] border border-[#D4AF37]/25 rounded-2xl p-2.5 sm:p-3.5 shadow-xs space-y-2.5">
            
            {/* Row 1: Inline Search & Sort (Clean Single Row) */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id="catalog-search-input"
                  type="text"
                  placeholder="ابحث عن منتج (عربي أو إنكليزي)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pr-9 pl-8 py-2 text-base sm:text-xs bg-[#09090B] border border-[#D4AF37]/25 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 outline-none transition-colors text-right"
                />
                <Search className="w-3.5 h-3.5 text-[#D4AF37] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="مسح البحث"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-200 p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                aria-label="ترتيب المنتجات"
                className="w-[126px] sm:w-[162px] shrink-0 px-2.5 py-2 text-base sm:text-xs font-semibold bg-[#09090B] border border-[#D4AF37]/25 focus:border-[#D4AF37] rounded-xl text-neutral-100 outline-none cursor-pointer transition-colors"
              >
                <option value="featured" className="bg-[#121218] text-neutral-100">الافتراضي</option>
                <option value="price-asc" className="bg-[#121218] text-neutral-100">الأقل سعراً</option>
                <option value="price-desc" className="bg-[#121218] text-neutral-100">الأعلى سعراً</option>
              </select>
            </div>

            {/* Row 2: Product Lists / Collections */}
            {productLists.length > 0 && (
              <div className="pt-2 border-t border-[#D4AF37]/15 space-y-2">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveListId('all');
                      setActiveCategory('all');
                    }}
                    className={`relative px-3 py-1.5 text-[11px] font-bold rounded-lg whitespace-nowrap cursor-pointer select-none active:scale-95 transition-colors ${
                      activeListId === 'all'
                        ? 'gold-gradient-bg text-black font-black'
                        : 'bg-[#09090B] text-neutral-300 border border-[#D4AF37]/20 hover:border-[#D4AF37]/60'
                    }`}
                  >
                    <span>الكل</span>
                    <span className="mr-1 text-[9.5px] opacity-80 font-mono">({inStockStoreProducts.length})</span>
                  </button>

                  {productLists.map((list) => {
                    const count = inStockStoreProducts.filter((p) =>
                      doesProductBelongToList(p, list, productLists)
                    ).length;
                    const isSelected = activeListId === list.id;
                    return (
                      <button
                        type="button"
                        key={list.id}
                        onClick={() => {
                          setActiveListId(list.id);
                          setActiveCategory('all');
                        }}
                        className={`relative px-3 py-1.5 text-[11px] font-bold rounded-lg whitespace-nowrap flex items-center gap-1.5 cursor-pointer select-none active:scale-95 transition-colors ${
                          isSelected
                            ? 'gold-gradient-bg text-black font-black'
                            : 'bg-[#09090B] text-neutral-300 border border-[#D4AF37]/20 hover:border-[#D4AF37]/60'
                        }`}
                      >
                        <span>{list.name}</span>
                        <span
                          className={`px-1.5 rounded-full text-[9.5px] font-mono ${
                            isSelected ? 'bg-black/15 text-black font-extrabold' : 'bg-[#1C1A13] text-[#E8C96D]'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeListId !== 'all' && (() => {
                  const activeList = productLists.find((l) => l.id === activeListId);
                  if (!activeList?.description) return null;
                  return (
                    <div className="px-2.5 py-1.5 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/25 flex items-center justify-between text-[10.5px]">
                      <p className="text-neutral-300 truncate">{activeList.description}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveListId('all');
                          setActiveCategory('all');
                        }}
                        className="text-[#E8C96D] font-bold shrink-0 mr-2 hover:underline cursor-pointer"
                      >
                        عرض الكل
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Row 3: Dynamic Categories (only when > 1 category exists) */}
            {dynamicCategories.length > 1 && (
              <div className="pt-2 border-t border-[#D4AF37]/15 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
                {dynamicCategories.map((cat) => {
                  const isActive = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg whitespace-nowrap cursor-pointer select-none active:scale-95 transition-colors ${
                        isActive
                          ? 'bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/60 font-bold'
                          : 'bg-transparent text-neutral-400 border border-transparent hover:text-neutral-100 hover:bg-[#09090B]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Subtle active search summary */}
            {searchQuery.trim().length > 0 && (
              <div className="pt-1.5 border-t border-[#D4AF37]/15 flex items-center justify-between text-[11px]">
                <span className="text-neutral-400">
                  {isSimilarSearchFallback ? 'منتجات مشابهة:' : 'نتائج البحث:'}{' '}
                  <strong className="text-[#E8C96D] font-mono">{filteredProducts.length}</strong> منتج
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-[#E8C96D] font-bold hover:underline cursor-pointer"
                >
                  مسح البحث
                </button>
              </div>
            )}

          </div>
        )}

        {/* Product Grid / Clean Store Waiting or Loading State */}
        {filteredProducts.length === 0 ? (
          <motion.div
            key="empty-state"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.22 }}
            style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}
            className="relative z-10 py-12 px-5 text-center space-y-3 bg-[#121218] rounded-2xl border border-[#D4AF37]/35 shadow-sm"
          >
            <div className="w-13 h-13 rounded-2xl bg-[#1C1A13] border border-[#D4AF37]/45 flex items-center justify-center mx-auto text-[#E8C96D] animate-luxury-float">
              <Package className="w-6 h-6" />
            </div>
            
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="text-base font-bold text-neutral-100">
                {isLoadingCatalog && products.length === 0
                  ? 'جاري تحميل معروضات المتجر...'
                  : products.length === 0 && isQuotaExceededInSession()
                  ? 'تجاوز المتجر حد القراءة المجاني اليومي مؤقتاً'
                  : products.length === 0
                  ? 'المتجر قيد التجهيز والتحديث'
                  : inStockStoreProducts.length === 0
                  ? 'لا توجد منتجات متوفرة حالياً'
                  : 'لا توجد منتجات مطابقة لهذا البحث'}
              </h3>
              <p className="text-xs text-neutral-400 leading-relaxed">
                {isLoadingCatalog && products.length === 0
                  ? 'يرجى الانتظار لحظات ريثما يتم جلب المنتجات من السحابة.'
                  : products.length === 0 && isQuotaExceededInSession()
                  ? 'انتهت حصة القراءة المجانية اليومية في الخادم وسيعود التحميل تلقائياً بعد تجدد الحصة اليومية (11:00 صباحاً بتوقيت العراق).'
                  : products.length === 0
                  ? 'أهلاً بكم في متجر LC! إذا تأخر ظهور المنتجات على الشبكة يمكنك الضغط على زر التحديث بالأسفل.'
                  : inStockStoreProducts.length === 0
                  ? 'جميع المعروضات نفذت كميتها مؤقتاً وسيتم إعادة تزويدها وتوفيرها في المتجر قريباً.'
                  : 'يمكنك مسح البحث أو اختيار تصنيف آخر لعرض باقي المعروضات.'}
              </p>
            </div>

            {products.length === 0 && !isLoadingCatalog && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    clearQuotaExceededFlag();
                    setIsLoadingCatalog(true);
                    const runner = isAdminSessionActive() ? syncAllFromServer() : smartSyncStorefrontCatalog(true);
                    runner.finally(() => setIsLoadingCatalog(false));
                  }}
                  className="px-4 py-2 text-xs font-extrabold text-black gold-gradient-bg rounded-xl shadow-sm cursor-pointer"
                >
                  تحديث وجلب المنتجات الآن
                </button>
              </div>
            )}

            <div className="pt-1 flex flex-wrap justify-center gap-2 text-[11px] text-neutral-300">
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#09090B] border border-[#D4AF37]/30">
                <Clock className="w-3 h-3 text-[#D4AF37]" />
                <span>إطلاق دفعات جديدة قريباً</span>
              </span>
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#09090B] border border-[#D4AF37]/30">
                <ShieldCheck className="w-3 h-3 text-[#D4AF37]" />
                <span>توصيل ودفع كاش عند الاستلام</span>
              </span>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-6">
            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4">
                {filteredProducts.slice(0, visibleProductCount).map((product, idx) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    index={idx}
                    currency={currency}
                    freeShippingConfig={freeShippingConfig}
                    onQuickView={handleQuickViewCard}
                    onAddToCart={handleAddToCartCard}
                    onBuyNow={handleBuyNowCard}
                    onOpenZoom={handleOpenZoomCard}
                  />
                ))}
            </div>

            {visibleProductCount < filteredProducts.length && (
              <div className="flex justify-center pt-2 pb-6">
                <button
                  type="button"
                  onClick={() => setVisibleProductCount((prev) => prev + 12)}
                  className="px-6 py-3 text-xs sm:text-sm font-extrabold text-black gold-gradient-bg rounded-xl shadow-md hover:brightness-110 active:scale-95 transition-all cursor-pointer flex items-center gap-2"
                >
                  <span>عرض المزيد من المنتجات ({filteredProducts.length - visibleProductCount} متبقي)</span>
                </button>
              </div>
            )}
          </div>
        )}



      </main>

      {/* Customer Footer */}
      <Footer 
        onOpenAdmin={() => {
          window.location.hash = '#admin';
          setCurrentView('admin');
        }} 
      />

      {/* Modals & Overlays */}
      <ProductDetailModal
        product={selectedProduct}
        currency={currency}
        freeShippingConfig={freeShippingConfig}
        isCovered={Boolean(isCheckoutOpen || isAuthOpen)}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={(p, qty, selectedOption) => handleAddToCart(p, qty, selectedOption)}
        onBuyNow={(p, qty, selectedOption) => {
          handleBuyNow(p, qty, selectedOption);
        }}
        onOpenZoom={(images, initialIndex, title) => {
          setLightboxState({
            isOpen: true,
            images,
            initialIndex,
            title
          });
        }}
      />

      <ImageLightboxModal
        isOpen={lightboxState.isOpen}
        images={lightboxState.images}
        initialIndex={lightboxState.initialIndex}
        title={lightboxState.title}
        onClose={() => setLightboxState((prev) => ({ ...prev, isOpen: false }))}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLoginSuccess={handleLoginSuccess}
        reason={authReason}
      />

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cart}
        user={user}
        currency={currency}
        freeShippingConfig={freeShippingConfig}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onProceedToCheckout={handleProceedToCheckoutFromCart}
        onOpenAuthForCheckout={() => {
          setIsCartOpen(false);
          setAuthReason('يرجى تسجيل الدخول برقم هاتفك لتأكيد الشحن والتوصيل لموقعك');
          setPendingCheckoutAfterAuth(true);
          setIsAuthOpen(true);
        }}
      />

      <CheckoutModal
        isOpen={Boolean(user && isCheckoutOpen)}
        onClose={() => setIsCheckoutOpen(false)}
        items={cart}
        catalogProducts={products}
        user={user}
        currency={currency}
        freeShippingConfig={freeShippingConfig}
        onOrderPlaced={handleOrderPlaced}
      />

      <OrderSuccessModal
        isOpen={isOrderSuccessOpen}
        order={latestOrder}
        onClose={() => {
          setIsOrderSuccessOpen(false);
          setLatestOrder(null);
          setCurrentView('store');  // Go to store/products view
          setIsCheckoutOpen(false); // Close checkout
          setIsCartOpen(false);     // Close cart drawer
          setSelectedProduct(null); // Close active product details
        }}
        onViewOrders={() => {
          setIsOrderSuccessOpen(false);
          setLatestOrder(null);
          setIsMyOrdersOpen(true);
        }}
      />

      <MyOrdersModal
        isOpen={isMyOrdersOpen}
        onClose={() => setIsMyOrdersOpen(false)}
        orders={orders}
        user={user}
        onUpdateUser={(updated) => {
          setUser(updated);
          sealLocalStorageSync('lc_user_session', updated);
          encryptLocalJson('lc_user_session', updated).catch(() => {});
          showToast(`تم حفظ وتعديل بيانات حسابك بنجاح`);
        }}
      />

      {/* Notification Center Modal for Customer */}
      <NotificationCenterModal
        isOpen={isNotificationCenterOpen}
        onClose={() => setIsNotificationCenterOpen(false)}
        isAdmin={false}
      />

        </motion.div>
      )}
    </AnimatePresence>
  );
}
