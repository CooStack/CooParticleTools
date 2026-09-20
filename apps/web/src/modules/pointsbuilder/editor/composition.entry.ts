import "../../editor-host/install-globals.ts";
import { installGlassSurface } from "../../theme/editor/glass-surface.ts";
import "./composition-context.ts";
import "./main.ts";

// Appearance only, and shared with every other tool — see composition-builder.page.js.
installGlassSurface();
