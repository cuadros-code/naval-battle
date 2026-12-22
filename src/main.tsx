import "@fontsource/kalam/latin-700.css";
import "@fontsource/figtree/latin-500.css";
import "@fontsource/figtree/latin-700.css";
import "./style.css";
import { createRoot } from "react-dom/client";
import { PAPER, lang } from "./i18n.ts";
import { Hud } from "./Hud.tsx";
import { Scene } from "./Scene.tsx";
import { start } from "./store.ts";

// Las hojas se dibujan en canvas: la letra debe estar cargada antes.
await document.fonts.load("700 60px Kalam").catch(() => {});
document.documentElement.lang = lang;
document.title = PAPER;
start();
createRoot(document.getElementById("root")!).render(<><Scene /><Hud /></>);
