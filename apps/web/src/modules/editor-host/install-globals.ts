import { installUtilsGlobal } from "./utils-global.ts";
import { installCodeHighlighterGlobal } from "./codehighlighter-global.ts";

export function installLegacyGlobals() {
  const Utils = installUtilsGlobal();
  const CodeHighlighter = installCodeHighlighterGlobal();
  return { Utils, CodeHighlighter };
}

installLegacyGlobals();
