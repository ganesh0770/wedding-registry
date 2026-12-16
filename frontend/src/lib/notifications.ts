import { apiFetch } from "./api";

interface SerializedPushSubscription {
  endpoint: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

function supportsPushNotifications() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function getServiceWorkerRegistration() {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function serializeSubscription(subscription: PushSubscription): SerializedPushSubscription {
  const serialized = subscription.toJSON() as SerializedPushSubscription;
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
    throw new Error("The browser returned an incomplete push subscription.");
  }
  return serialized;
}

async function saveSubscription(subscription: PushSubscription) {
  await apiFetch("/push/subscribe", {
    method: "POST",
    body: JSON.stringify(serializeSubscription(subscription)),
  });
}

function decodeVapidKey(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

export async function syncExistingPushSubscription() {
  if (!supportsPushNotifications() || Notification.permission !== "granted") return false;
  const registration = await getServiceWorkerRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return false;
  await saveSubscription(subscription);
  return true;
}

export async function enablePushNotifications() {
  if (!supportsPushNotifications()) {
    throw new Error("Push notifications are not supported by this browser.");
  }

  const { public_key: publicKey } = await apiFetch<{ public_key: string }>("/push/vapid-public-key");
  if (!publicKey) {
    throw new Error("Push notifications are not configured on this server yet.");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  const registration = await getServiceWorkerRegistration();
  const subscription =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidKey(publicKey),
    }));
  await saveSubscription(subscription);
}

export async function disablePushNotifications() {
  if (!supportsPushNotifications()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  await apiFetch("/push/subscribe", {
    method: "DELETE",
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
}
