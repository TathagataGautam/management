import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Splash screen: kam se kam ~1 second dikhe, phir fade hokar hat jaye.
// App ke andar ghumne par dobara nahi aata (sirf pehle load par).
{
  const splash = document.getElementById("app-splash");
  if (splash) {
    const wait = Math.max(0, 1000 - performance.now());
    window.setTimeout(() => {
      splash.classList.add("splash-hide");
      window.setTimeout(() => splash.remove(), 500);
    }, wait);
  }
}

// Naya version jaldi mile: service worker update baar-baar
// jaancho (khulne par, har minute, aur app par wapas aane par).
// Naya version chalu hote hi ek baar reload — taaki phone par
// purana cached version atka na rahe.
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
  const checkUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
  };
  window.addEventListener("load", checkUpdate);
  window.setInterval(checkUpdate, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkUpdate();
  });
}
