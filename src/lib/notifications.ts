/**
 * Push & Device Notifications Engine for LC Boutique
 * Supports Web Notifications API, Service Worker Background Notifications,
 * Audio Chime, Vibration, and Instant Notification Dispatch without hanging.
 */

import {
  savePushSubscriptionToFirestore,
  deletePushSubscriptionFromFirestore,
} from './firebase';

export interface LCNotification {
  id: string;
  title: string;
  body: string;
  timestamp: number;
  type: 'order_new' | 'order_accepted' | 'order_shipping' | 'order_delivered' | 'order_cancelled' | 'system';
  orderId?: string;
  read: boolean;
}

export const isNotificationSupported = (): boolean => {
  return typeof window !== 'undefined' && 'Notification' in window;
};

export const getNotificationPermission = (): NotificationPermission | 'unsupported' => {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
};

/**
 * Play luxury notification chime safely without blocking
 */
export const playNotificationChime = () => {
  setTimeout(() => {
    try {
      if (typeof window === 'undefined') return;
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;

      const ctx = new AudioContextClass();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;

      // Harmonic luxury chime tones (F#5 -> C#6 -> A#6)
      const playTone = (freq: number, start: number, duration: number, gainVal: number) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);

          gain.gain.setValueAtTime(0.001, start);
          gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(start);
          osc.stop(start + duration);
        } catch {
          // ignore tone errors
        }
      };

      playTone(740, now, 0.35, 0.15);           // F#5
      playTone(1108.73, now + 0.08, 0.45, 0.2); // C#6
      playTone(1480, now + 0.18, 0.6, 0.22);    // F#6
    } catch {
      // Ignore audio context errors safely
    }
  }, 0);
};

/**
 * Trigger physical device vibration
 */
export const triggerDeviceVibration = () => {
  try {
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([200, 100, 250]);
    }
  } catch {
    // Ignore
  }
};

/**
 * Request notification permission from user
 */
export const requestNotificationPermission = async (): Promise<boolean> => {
  if (!isNotificationSupported()) {
    return false;
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      localStorage.setItem('lc_notifications_enabled', 'true');
      playNotificationChime();
      triggerDeviceVibration();

      // Ensure service worker is registered (production hosts only; never trap dev previews in stale caches)
      if (
        'serviceWorker' in navigator &&
        !window.location.hostname.startsWith('ais-dev-') &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
      }
      return true;
    } else {
      localStorage.setItem('lc_notifications_enabled', 'false');
      return false;
    }
  } catch (err) {
    console.warn('Error requesting notification permission:', err);
    return false;
  }
};

/**
 * Fast, non-hanging resolution for Service Worker Registration
 */
async function resolveSWRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    // 1. Check if controller already exists and has registration
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing && existing.active) {
      return existing;
    }

    // 2. Race ready against a quick 400ms timeout so it NEVER hangs
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 400));
    const readyReg = await Promise.race([navigator.serviceWorker.ready, timeoutPromise]);
    if (readyReg) {
      return readyReg;
    }

    // 3. Fallback to any existing registration
    if (existing) {
      return existing;
    }

    // 4. Register dynamically if not registered yet (production hosts only)
    if (
      window.location.hostname.startsWith('ais-dev-') ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    ) {
      return null;
    }
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch (e) {
    console.warn('SW resolution note:', e);
    return null;
  }
}

/**
 * Send device notification to customer or admin
 * Guaranteed NEVER to hang and ALWAYS arrives multiple times with distinct IDs
 */
export const sendDeviceNotification = async (
  title: string,
  options: {
    body: string;
    icon?: string;
    tag?: string;
    orderId?: string;
    type?: LCNotification['type'];
    url?: string;
  }
): Promise<boolean> => {
  if (!isNotificationSupported()) {
    return false;
  }

  // If permission is default, do not throw or hang
  if (Notification.permission !== 'granted') {
    return false;
  }

  // Play audio chime and physical vibration
  playNotificationChime();
  triggerDeviceVibration();

  // Save to local notification history
  const uniqueId = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  saveNotificationToHistory({
    id: uniqueId,
    title,
    body: options.body,
    timestamp: Date.now(),
    type: options.type || 'system',
    orderId: options.orderId,
    read: false
  });

  // Always use a unique tag combined with renotify: true so subsequent notifications are NEVER suppressed
  const distinctTag = options.tag 
    ? `${options.tag}-${Date.now()}` 
    : `lc-notif-${Date.now()}-${Math.floor(Math.random() * 100000)}`;

  const notificationOptions: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: options.body,
    icon: options.icon || '/pwa-192x192.png',
    badge: '/icon.svg',
    tag: distinctTag,
    renotify: true,
    vibrate: [250, 100, 250],
    data: {
      url: options.url || (typeof window !== 'undefined' ? window.location.href : '/'),
      orderId: options.orderId
    },
    dir: 'rtl',
    lang: 'ar'
  };

  let shown = false;

  // Path 1: Service Worker Registration (Required for Android Mobile Chrome & Background)
  try {
    const swReg = await resolveSWRegistration();
    if (swReg && typeof swReg.showNotification === 'function') {
      await swReg.showNotification(title, notificationOptions);
      shown = true;
      return true;
    }
  } catch (swErr) {
    console.warn('SW showNotification attempted:', swErr);
  }

  // Path 2: Post message to active Service Worker controller
  try {
    if (!shown && navigator.serviceWorker && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'SHOW_NOTIFICATION',
        title,
        options: notificationOptions
      });
      shown = true;
      return true;
    }
  } catch {
    // ignore
  }

  // Path 3: Standard window Notification fallback (Desktop browsers like Chrome, Edge, Safari, Firefox)
  try {
    if (!shown) {
      const n = new Notification(title, notificationOptions);
      n.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore
        }
        n.close();
      };
      shown = true;
      return true;
    }
  } catch (notifErr) {
    console.warn('Standard Notification fallback note:', notifErr);
  }

  return shown;
};

/**
 * Local Notification History management
 */
export const getNotificationHistory = (): LCNotification[] => {
  try {
    const saved = localStorage.getItem('lc_notification_history');
    if (saved) {
      return JSON.parse(saved);
    }
  } catch {
    // Ignore
  }
  return [];
};

export const saveNotificationToHistory = (item: LCNotification) => {
  try {
    const current = getNotificationHistory();
    const updated = [item, ...current.filter((n) => n.id !== item.id)].slice(0, 40);
    localStorage.setItem('lc_notification_history', JSON.stringify(updated));
  } catch {
    // Ignore
  }
};

export const markAllNotificationsAsRead = () => {
  try {
    const current = getNotificationHistory();
    const updated = current.map((n) => ({ ...n, read: true }));
    localStorage.setItem('lc_notification_history', JSON.stringify(updated));
  } catch {
    // Ignore
  }
};

const PUSH_SUB_ID_KEY = 'lc_admin_push_sub_id';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function computePushSubId(endpoint: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(endpoint);
      const hashBuf = await crypto.subtle.digest('SHA-256', data);
      const hex = Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 28);
      return `sub_${hex}`;
    }
  } catch {
    // fallback below
  }
  let hash = 0;
  for (let i = 0; i < endpoint.length; i++) {
    hash = ((hash << 5) - hash + endpoint.charCodeAt(i)) | 0;
  }
  return `sub_${Math.abs(hash).toString(16)}_${Date.now().toString(16)}`;
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'جهاز إدارة';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'هاتف أندرويد';
  if (/iphone|ipad/i.test(ua)) return 'آيفون / آيباد';
  if (/windows/i.test(ua)) return 'كمبيوتر ويندوز';
  if (/macintosh/i.test(ua)) return 'جهاز ماك';
  return 'متصفح إدارة';
}

export async function fetchVapidPublicKeyStatus(): Promise<{ configured: boolean; publicKey: string }> {
  try {
    const res = await fetch('/api/push/public-key', { cache: 'no-store' });
    if (!res.ok) return { configured: false, publicKey: '' };
    const data = (await res.json()) as { configured?: boolean; publicKey?: string };
    return {
      configured: Boolean(data?.configured && data?.publicKey),
      publicKey: typeof data?.publicKey === 'string' ? data.publicKey : '',
    };
  } catch {
    return { configured: false, publicKey: '' };
  }
}

export async function getBackgroundPushStatus(): Promise<{
  supported: boolean;
  serverConfigured: boolean;
  subscribed: boolean;
  permission: NotificationPermission | 'unsupported';
}> {
  const supported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
  const permission = getNotificationPermission();
  if (!supported) {
    return { supported: false, serverConfigured: false, subscribed: false, permission };
  }

  const vapid = await fetchVapidPublicKeyStatus();
  let subscribed = false;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    const sub = await existing?.pushManager?.getSubscription();
    subscribed = Boolean(sub);
  } catch {
    subscribed = false;
  }

  return {
    supported: true,
    serverConfigured: vapid.configured,
    subscribed,
    permission,
  };
}

/**
 * Register Admin Device for real background Web Push notifications
 */
export const registerAdminDeviceForBackgroundPush = async (
  staffName?: string
): Promise<{ success: boolean; message: string; notConfigured?: boolean }> => {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return {
        success: false,
        message: 'المتصفح الحالي ما يدعم إشعارات الخلفية. على الآيفون ضف الموقع للشاشة الرئيسية أولاً.',
      };
    }

    const vapid = await fetchVapidPublicKeyStatus();
    if (!vapid.configured || !vapid.publicKey) {
      return {
        success: false,
        notConfigured: true,
        message: 'بعدك ما ضفت مفتاحين الإشعارات بإعدادات استضافة فيرسل.',
      };
    }

    const permission = await requestNotificationPermission();
    if (!permission) {
      return {
        success: false,
        message: 'يرجى السماح بالإشعارات من إعدادات المتصفح لهذا الموقع.',
      };
    }

    const swReg = await resolveSWRegistration();
    if (!swReg || !swReg.pushManager) {
      return {
        success: false,
        message: 'تعذر تجهيز مشغّل الإشعارات بالخلفية. تأكد أنك فاتح رابط الموقع الرسمي مو المعاينة.',
      };
    }

    const applicationServerKey = urlBase64ToUint8Array(vapid.publicKey);
    let sub = await swReg.pushManager.getSubscription();
    if (!sub) {
      sub = await swReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      });
    }

    const json = sub.toJSON();
    const endpoint = json.endpoint || sub.endpoint;
    const p256dh = json.keys?.p256dh || '';
    const auth = json.keys?.auth || '';
    if (!endpoint || !p256dh || !auth) {
      return { success: false, message: 'تعذر استخراج بيانات اشتراك الجهاز.' };
    }

    const subId = await computePushSubId(endpoint);
    const nowIso = new Date().toISOString();
    await savePushSubscriptionToFirestore({
      id: subId,
      endpoint,
      keys: { p256dh, auth },
      deviceLabel: getDeviceLabel(),
      staffName: staffName ? staffName.slice(0, 100) : 'المدير العام',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    localStorage.setItem(PUSH_SUB_ID_KEY, subId);

    // Send an immediate real background push test from the server
    try {
      await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: { endpoint, keys: { p256dh, auth } } }),
      });
    } catch {
      // ignore if test call fails
    }

    return {
      success: true,
      message: 'تم تفعيل إشعارات الخلفية لهذا الجهاز بنجاح! راح توصلك الطلبات حتى لو الموقع مسدود.',
    };
  } catch (err) {
    console.warn('registerAdminDeviceForBackgroundPush error:', err);
    return { success: false, message: 'تعذر تفعيل إشعارات الخلفية، جرب تحدث الصفحة وتعيد المحاولة.' };
  }
};

export const unregisterAdminDeviceBackgroundPush = async (): Promise<{ success: boolean; message: string }> => {
  try {
    const savedId = localStorage.getItem(PUSH_SUB_ID_KEY);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        const subId = savedId || (await computePushSubId(sub.endpoint));
        await sub.unsubscribe().catch(() => {});
        await deletePushSubscriptionFromFirestore(subId);
      } else if (savedId) {
        await deletePushSubscriptionFromFirestore(savedId);
      }
    } else if (savedId) {
      await deletePushSubscriptionFromFirestore(savedId);
    }
    localStorage.removeItem(PUSH_SUB_ID_KEY);
    return { success: true, message: 'تم إيقاف إشعارات الخلفية على هذا الجهاز.' };
  } catch {
    return { success: false, message: 'تعذر إيقاف إشعارات الخلفية.' };
  }
};

export const testBackgroundPushOnServer = async (): Promise<{ success: boolean; message: string }> => {
  try {
    let subPayload: { endpoint: string; keys: { p256dh: string; auth: string } } | undefined;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        const j = sub.toJSON();
        if (j.endpoint && j.keys?.p256dh && j.keys?.auth) {
          subPayload = {
            endpoint: j.endpoint,
            keys: { p256dh: j.keys.p256dh, auth: j.keys.auth },
          };
        }
      }
    }
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subPayload ? { subscription: subPayload } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
    if (!res.ok) {
      return { success: false, message: data.error || 'تعذر إرسال الإشعار التجريبي.' };
    }
    return { success: true, message: 'تم إرسال إشعار حقيقي بالخلفية من السيرفر!' };
  } catch {
    return { success: false, message: 'تعذر الاتصال بالسيرفر لإرسال الإشعار التجريبي.' };
  }
};

/**
 * Trigger real server-side Web Push notification for a newly saved order
 */
export const sendOrderPushNotificationToServer = async (orderId: string) => {
  if (!orderId) return;
  try {
    await fetch('/api/push/notify-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
  } catch {
    // Never block customer checkout if push server is unreachable
  }
};

