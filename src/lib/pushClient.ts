import { authFetch } from './firebase.ts';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

async function waitForActiveServiceWorker(
  reg: ServiceWorkerRegistration,
  timeoutMs: number,
): Promise<{ registration: ServiceWorkerRegistration | null; errorReason?: string }> {
  if (reg.active) {
    return { registration: reg };
  }
  const worker = reg.installing || reg.waiting;
  if (!worker) {
    const readyReg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return readyReg
      ? { registration: readyReg }
      : { registration: null, errorReason: 'Service Worker sem instância ativa.' };
  }

  return await new Promise((resolve) => {
    let settled = false;
    const finish = (registration: ServiceWorkerRegistration | null, errorReason?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve({ registration, errorReason });
    };

    const onStateChange = () => {
      if (worker.state === 'activated' || reg.active) {
        finish(reg);
      } else if (worker.state === 'redundant') {
        finish(null, 'O Service Worker ficou redundante durante a ativação.');
      }
    };

    const timer = setTimeout(() => {
      if (reg.active) {
        finish(reg);
      } else {
        finish(null, `Tempo limite excedido (estado: ${worker.state}).`);
      }
    }, timeoutMs);

    worker.addEventListener('statechange', onStateChange);
    void navigator.serviceWorker.ready
      .then((readyReg) => {
        if (readyReg?.active) finish(readyReg);
      })
      .catch(() => undefined);
  });
}

async function getSwRegistrationWithTimeout(
  timeoutMs = 8000,
): Promise<{ registration: ServiceWorkerRegistration | null; errorReason?: string }> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return { registration: null, errorReason: 'navigator.serviceWorker indisponível.' };
  }
  try {
    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = await navigator.serviceWorker.getRegistration();
    }
    // Replace legacy dev-sw.js or missing registrations with canonical /sw.js
    const activeUrl = reg?.active?.scriptURL || reg?.installing?.scriptURL || reg?.waiting?.scriptURL || '';
    if (!reg || activeUrl.includes('dev-sw.js')) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    return await waitForActiveServiceWorker(reg, timeoutMs);
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { registration: null, errorReason: msg };
  }
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const { registration } = await getSwRegistrationWithTimeout(3000);
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const { registration } = await getSwRegistrationWithTimeout(5000);
    if (!registration) return false;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const keyRes = await authFetch('/api/push/public-key');
      if (!keyRes.ok) return false;
      const { publicKey } = (await keyRes.json()) as { publicKey: string };
      const appKey = urlBase64ToUint8Array(publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey.buffer as ArrayBuffer,
      });
    }
    const jsonSub = subscription.toJSON();
    if (!jsonSub.keys?.p256dh || !jsonSub.keys?.auth) return false;
    const subRes = await authFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        subscription: {
          endpoint: subscription.endpoint,
          keys: jsonSub.keys,
        },
      }),
    });
    return subRes.ok;
  } catch {
    return false;
  }
}

export async function showLocalSystemNotification(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  image?: string | null;
  opportunityId?: number | null;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    const { registration } = await getSwRegistrationWithTimeout(2500);
    if (registration) {
      const notifOptions: NotificationOptions & { image?: string } = {
        body: payload.body,
        icon: '/pwa-192x192.png',
        badge: '/notification-badge.png',
        tag: payload.tag || 'river-radar-alert',
        data: {
          url: payload.url || '/',
          opportunityId: payload.opportunityId ?? null,
        },
      };
      if (payload.image && (payload.image.startsWith('http') || payload.image.startsWith('/'))) {
        notifOptions.image = payload.image;
      }
      await registration.showNotification(payload.title, notifOptions);
      return true;
    }
    const notif = new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: payload.tag || 'river-radar-alert',
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus restriction
      }
      notif.close();
      window.dispatchEvent(
        new CustomEvent('rr:notification-click', {
          detail: {
            url: payload.url || '/',
            opportunityId: payload.opportunityId ?? null,
          },
        }),
      );
    };
    return true;
  } catch {
    return false;
  }
}

export async function subscribeDeviceToPush(sendWelcomeAlert = true): Promise<{
  ok: boolean;
  permission: NotificationPermission;
  reasonCode?: 'unsupported' | 'iframe' | 'denied' | 'sw_timeout' | 'server_error';
  message: string;
}> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      permission: 'denied',
      reasonCode: 'unsupported',
      message:
        'Este navegador não suporta Web Push. Abra o River Radar no Google Chrome ou instale a aplicação no ecrã inicial.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = 'denied';
    }
  }

  if (permission !== 'granted') {
    const inFrame = isInsideIframe();
    return {
      ok: false,
      permission,
      reasonCode: inFrame ? 'iframe' : 'denied',
      message: inFrame
        ? 'A pré-visualização embutida bloqueia notificações no Android. Toque em "Abrir no Chrome" para abrir o endereço direto e aceitar as notificações.'
        : 'Permissão de notificações bloqueada no navegador. Toque no ícone ao lado do endereço no Chrome -> Permissões -> Notificações -> Permitir.',
    };
  }

  const { registration, errorReason } = await getSwRegistrationWithTimeout(8000);
  if (!registration) {
    const inFrame = isInsideIframe();
    return {
      ok: false,
      permission,
      reasonCode: 'sw_timeout',
      message: inFrame
        ? 'O Service Worker de notificações foi bloqueado na pré-visualização. Toque em "Abrir no Chrome" e tente novamente.'
        : `Não foi possível ativar o Service Worker de notificações (${errorReason || 'tente recarregar a página'}). Atualize o separador do Chrome e toque novamente em Ativar.`,
    };
  }

  const keyRes = await authFetch('/api/push/public-key');
  if (!keyRes.ok) {
    return {
      ok: false,
      permission,
      reasonCode: 'server_error',
      message: 'Não foi possível obter a chave pública de notificações do servidor.',
    };
  }
  const { publicKey } = (await keyRes.json()) as { publicKey: string };

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      const appKey = urlBase64ToUint8Array(publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey.buffer as ArrayBuffer,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'erro desconhecido';
      return {
        ok: false,
        permission,
        reasonCode: 'server_error',
        message: `O navegador recusou a subscrição Push (${detail}). Verifique se os Serviços Google Play e as notificações do Chrome estão ativos.`,
      };
    }
  }

  const jsonSub = subscription.toJSON();
  const subRes = await authFetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      subscription: {
        endpoint: subscription.endpoint,
        keys: jsonSub.keys,
      },
    }),
  });

  if (!subRes.ok) {
    const data = await subRes.json().catch(() => ({}));
    return {
      ok: false,
      permission,
      reasonCode: 'server_error',
      message: data.error || 'Falha ao registar dispositivo para notificações push.',
    };
  }

  if (sendWelcomeAlert) {
    const serverTest = await sendTestPushAlert().catch(() => ({ ok: false, sent: 0, message: '' }));
    if (!serverTest.ok || serverTest.sent === 0) {
      await showLocalSystemNotification({
        title: 'River Radar · Notificações ativas',
        body: 'Este dispositivo vai receber alertas de novas bolsas, estágios e informações importantes.',
        url: '/',
        tag: 'rr-activation',
      });
    }
  }

  return {
    ok: true,
    permission,
    message: 'Notificações ativadas neste dispositivo. Já enviámos um alerta de confirmação.',
  };
}

export async function unsubscribeDeviceFromPush(): Promise<{ ok: boolean; message: string }> {
  if (!isWebPushSupported()) {
    return { ok: false, message: 'Web Push indisponível neste navegador.' };
  }
  const { registration } = await getSwRegistrationWithTimeout(5000);
  if (!registration) {
    return { ok: true, message: 'Este dispositivo não tinha subscrição ativa.' };
  }
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    return { ok: true, message: 'Este dispositivo não tinha subscrição ativa.' };
  }

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe().catch(() => false);
  await authFetch('/api/push/unsubscribe', {
    method: 'POST',
    body: JSON.stringify({ endpoint }),
  }).catch(() => undefined);

  return { ok: true, message: 'Notificações push desativadas neste dispositivo.' };
}

export async function sendTestPushAlert(): Promise<{
  ok: boolean;
  sent: number;
  message: string;
}> {
  const res = await authFetch('/api/push/test', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  const sentCount = Number(data.sent ?? 0);
  if (!res.ok || sentCount <= 0) {
    return {
      ok: false,
      sent: sentCount,
      message:
        data.error ||
        data.message ||
        'Não foi possível confirmar entrega Push no endpoint deste navegador.',
    };
  }
  return {
    ok: true,
    sent: sentCount,
    message:
      data.message || `Alerta de teste enviado com confirmação HTTP para ${sentCount} dispositivo(s).`,
  };
}
