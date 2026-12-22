import { lang, setLang } from "./i18n.ts";

export function Languages() {
  return (
    <div className="langs" role="group" aria-label="Language / Idioma">
      {([["en", "English"], ["es", "Español"]] as const).map(([id, name]) => (
        <button key={id} type="button" lang={id} aria-pressed={lang === id} onClick={() => lang !== id && setLang(id)}>{name}</button>
      ))}
    </div>
  );
}
