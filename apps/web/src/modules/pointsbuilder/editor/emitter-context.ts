import {
  initStandaloneOrEmbeddedReturn,
  installStoragePrefixPatch,
  migratePointsBuilderSharedStorage,
  POINTS_BUILDER_SHARED_STORAGE_KEYS,
  setOptionalStorage,
} from "./storage-context.ts";

window.__PB_STORAGE_PREFIX = "egpb_";
window.__PB_EMITTER_SCOPE = new URLSearchParams(window.location.search).get("emitterDraftScope") || "generator";
document.body.classList.add("emitter-no-kotlin");

migratePointsBuilderSharedStorage({
  prefix: String(window.__PB_STORAGE_PREFIX || ""),
  storage: localStorage,
  sharedKeys: POINTS_BUILDER_SHARED_STORAGE_KEYS,
});

installStoragePrefixPatch({
  prefix: String(window.__PB_STORAGE_PREFIX || ""),
  guardProperty: "__egpbPatched",
  keyPattern: /^pb_/,
  sharedKeys: POINTS_BUILDER_SHARED_STORAGE_KEYS,
});

initStandaloneOrEmbeddedReturn({
  backButtonId: "btnPointsBuilderEmitterReturn",
  messageType: "egpb-builder-return",
  defaultReturnPage: "generator.html",
  queryReturnKey: "return",
  hideKotlin: false,
  writeStorage(params, storage) {
    const emitterId = params.get("emitterId") || params.get("emit") || "";
    return setOptionalStorage(storage, "egpb_return_emitter_v1", emitterId);
  },
});
