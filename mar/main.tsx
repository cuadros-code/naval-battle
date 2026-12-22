import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./style.css";
import { createRoot } from "react-dom/client";
import { SEA, lang, tr } from "../src/i18n.ts";
import { start } from "../src/store.ts";
import { World } from "./engine/world.ts";
import { Hud, press, useLoad } from "./Hud.tsx";

document.documentElement.lang = lang;
document.title = SEA;
createRoot(document.getElementById("root")!).render(<Hud />);
try {
  await Promise.all(["600 54px 'Barlow Condensed'", "700 54px 'Barlow Condensed'"].map((f) => document.fonts.load(f)));
  const world = new World(document.getElementById("sea") as HTMLCanvasElement);
  if (import.meta.env.DEV) Object.assign(window, { world });
  await world.load((progress) => useLoad.setState({ progress }));
  press.fire = () => world.press();
  start();
} catch (e) {
  console.error(e);
  useLoad.setState({ error: tr("This browser couldn't start the 3D graphics. Try a recent version of Safari or Chrome.", "Este navegador no pudo iniciar los gráficos 3D. Prueba con una versión reciente de Safari o Chrome.") });
}
