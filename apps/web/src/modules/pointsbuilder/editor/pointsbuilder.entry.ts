import "../../editor-host/install-globals.ts";
import { installGlassSurface } from "../../theme/editor/glass-surface.ts";

// Appearance only, and shared with every other tool — see composition-builder.page.js.
installGlassSurface();

const params = new URLSearchParams(window.location.search || "");
if (params.get("pointsBuilderContext") === "generator") {
  await import("./emitter-context.ts");
}

await import("./main.ts");
