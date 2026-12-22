import QRCode from "qrcode";
import type { Session } from "../shared/rules.ts";
import { tr } from "./i18n.ts";
import { notify } from "./store.ts";

/** "localhost" no sirve en otro celular: se comparte la dirección de la red Wi-Fi. */
export function inviteUrl(s: Session) {
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  return `${local && s.lanUrl ? s.lanUrl : location.origin}${location.pathname}?sala=${s.code}`;
}
export const inviteQr = (url: string, dark = "#1c2f73") =>
  QRCode.toString(url, { type: "svg", margin: 0, color: { dark, light: "#ffffff" } });

export async function shareInvite(url: string, title: string) {
  if (navigator.share) return void navigator.share({ title, text: tr(`Play ${title} with me`, `Juega conmigo a ${title}`), url }).catch(() => {});
  try { await navigator.clipboard.writeText(url); }
  catch {
    // Sin HTTPS (red local) el navegador no ofrece el portapapeles moderno.
    const t = document.createElement("textarea");
    t.value = url; document.body.append(t); t.select();
    const ok = document.execCommand("copy");
    t.remove();
    if (!ok) return notify(url);
  }
  notify(tr("Link copied.", "Enlace copiado."));
}
