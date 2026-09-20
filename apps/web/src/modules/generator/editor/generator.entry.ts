import "../../editor-host/install-globals.ts";
import { installGlassSurface } from "../../theme/editor/glass-surface.ts";
import "./generate.ts";

// Appearance only, and shared with every other tool — see composition-builder.page.js.
installGlassSurface();
