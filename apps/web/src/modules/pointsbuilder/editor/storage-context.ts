import { addDomReadyListener, postMessageSafe } from "../../../utils/events.ts";
import { safeStorageSet } from "../../../utils/storage.ts";

export const POINTS_BUILDER_SHARED_STORAGE_KEYS = Object.freeze([
  "pb_settings_v1",
  "pb_presets_v1",
  "pb_preset_groups_v1",
  "pb_hotkeys_v2",
  "pb_layout_v1",
  "pb_root_filter_v2",
  "pb_theme_v2",
]);

export function migratePointsBuilderSharedStorage({
  prefix,
  storage,
  sharedKeys = POINTS_BUILDER_SHARED_STORAGE_KEYS,
}) {
  const safePrefix = String(prefix || "");
  if (!safePrefix || !storage) return;

  for (const key of sharedKeys) {
    const sharedKey = String(key);
    const scopedKey = `${safePrefix}${sharedKey}`;
    try {
      const scopedValue = storage.getItem(scopedKey);
      if (scopedValue === null) continue;
      if (storage.getItem(sharedKey) === null) {
        storage.setItem(sharedKey, scopedValue);
      }
      if (storage.getItem(sharedKey) !== null) {
        storage.removeItem(scopedKey);
      }
    } catch {
    }
  }
}

export function installStoragePrefixPatch({
  prefix,
  guardProperty,
  keyPattern = /^pb_/,
  sharedKeys = POINTS_BUILDER_SHARED_STORAGE_KEYS,
}) {
  const safePrefix = String(prefix || "");
  const sharedKeySet = new Set((Array.isArray(sharedKeys) ? sharedKeys : []).map((key) => String(key)));
  const proto = Storage.prototype;
  if (proto[guardProperty]) return;

  const rawGet = proto.getItem;
  const rawSet = proto.setItem;
  const rawRemove = proto.removeItem;

  function mapKey(key) {
    const raw = String(key ?? "");
    if (sharedKeySet.has(raw)) return raw;
    return keyPattern.test(raw) ? `${safePrefix}${raw}` : raw;
  }

  proto.getItem = function getItemPatched(key) {
    return rawGet.call(this, mapKey(key));
  };
  proto.setItem = function setItemPatched(key, value) {
    return rawSet.call(this, mapKey(key), value);
  };
  proto.removeItem = function removeItemPatched(key) {
    return rawRemove.call(this, mapKey(key));
  };

  Object.defineProperty(proto, guardProperty, {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

export function hideRealtimeKotlinControls() {
  document.querySelector(".layout")?.classList.add("kotlin-hidden");
  const realtimeKotlin = document.getElementById("chkRealtimeKotlin");
  const realtimeLabel = realtimeKotlin?.closest("label");
  if (realtimeLabel) realtimeLabel.style.display = "none";
  if (realtimeKotlin) {
    realtimeKotlin.checked = false;
    realtimeKotlin.disabled = true;
  }
}

export function initStandaloneOrEmbeddedReturn({
  backButtonId,
  messageType,
  defaultReturnPage,
  queryReturnKey,
  writeStorage,
  onStorageError,
  hideKotlin = true,
}) {
  addDomReadyListener(() => {
    if (hideKotlin) hideRealtimeKotlinControls();

    const back = document.getElementById(backButtonId);
    if (!back) return;

    const params = new URLSearchParams(window.location.search);
    const returnPage = params.get(queryReturnKey) || defaultReturnPage;

    back.addEventListener("click", async (ev) => {
      ev.preventDefault();

      try {
        window.dispatchEvent(new CustomEvent("coo-legacy-before-route-leave"));
      } catch {
      }

      // PointsBuilder keeps a durable IndexedDB draft alongside localStorage.
      // Wait for that queued write before closing/navigating so a large model
      // cannot be lost when localStorage is temporarily over quota.
      try {
        await globalThis.__PB_flushAutoStateSave?.();
      } catch {
      }

      try {
        if (writeStorage(params, localStorage) === false) {
          onStorageError?.();
          return;
        }
      } catch {
        if (onStorageError) {
          onStorageError();
          return;
        }
      }

      // Electron opens Composition PointsBuilder in a separate BrowserWindow.
      // That window has no DOM opener/parent message route, so persist the
      // return keys and close the child; the Composition page consumes them via
      // the shared-storage event.
      const shell = globalThis.cooParticlesShell || globalThis.parent?.cooParticlesShell;
      if (shell?.isElectron === true && globalThis.__PB_ELECTRON_CHILD_WINDOW === true) {
        try {
          await shell.notifyLegacyReturn?.(messageType);
        } catch {
        }
        try {
          await shell.closeWindow?.();
        } catch {
        }
        return;
      }

      if (window.parent && window.parent !== window) {
        postMessageSafe(window.parent, { type: messageType }, "*");
        return;
      }

      if (window.opener && !window.opener.closed) {
        postMessageSafe(window.opener, { type: messageType }, "*");
        window.close();
        return;
      }

      if (typeof window.__legacyNavigate === 'function') {
        window.__legacyNavigate(`./${returnPage}`);
        return;
      }
      window.location.href = `./${returnPage}`;
    });
  });
}

export function setOptionalStorage(storage, key, value) {
  if (!value) return;
  return safeStorageSet(storage, key, String(value));
}
