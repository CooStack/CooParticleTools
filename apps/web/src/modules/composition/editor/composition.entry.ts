import "../../editor-host/install-globals.ts";
import { installGlassSurface } from "../../theme/editor/glass-surface.ts";
import { initCompositionEditor } from "./main.ts";

export const ready = initCompositionEditor();

// Glass blur / frost are device preferences shared with every other tool, and
// the pointer rim light needs one delegated listener per document. Both are
// appearance only, so they are installed here rather than threaded through the
// builder's own main.js.
installGlassSurface();
