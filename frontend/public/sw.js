self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = typeof payload.title === "string" ? payload.title : "EverGift";
  const body = typeof payload.body === "string" ? payload.body : "You have a new notification.";
  const path = typeof payload.url === "string" ? payload.url : "/chat";
  const url = new URL(path, self.location.origin);
  const safeUrl = url.origin === self.location.origin ? url.href : new URL("/chat", self.location.origin).href;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      data: { url: safeUrl },
      tag: "evergift-message",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requestedUrl = event.notification.data?.url;
  const url = typeof requestedUrl === "string" ? requestedUrl : new URL("/chat", self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).origin === self.location.origin) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    }),
  );
});
