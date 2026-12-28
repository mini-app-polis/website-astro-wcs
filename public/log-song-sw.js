// The Log song page's service worker (VN-3-07): keeps the page itself, so it
// opens with no connection and a shared song goes into its queue. Only the
// page's own shell is cached, never a request to the API: songs are sent by
// the page, with the owner's session, when it is online again.

const CACHE = "log-song-v2";
const SHELL = "/admin/log-song";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page, network first: the newest when online, the kept copy offline,
// whatever share parameters the URL carries. An app installed when the address
// ended in a slash still opens there, and is redirected: that is not the page,
// so it is not kept.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname !== SHELL && url.pathname !== `${SHELL}/`) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(SHELL, copy));
        }
        return response;
      })
      .catch(() => caches.match(SHELL)),
  );
});
