import { useEffect, useState } from "react";
import { create } from "zustand";
import { type Level, type SideView, type View, FLEET, LEVELS, NUKE_STREAK, TURN_MS, cellNames, intact, randomFleet } from "../shared/rules.ts";
import { inviteQr, inviteUrl, shareInvite } from "../src/invite.ts";
import { isMuted, setMuted } from "../src/sound.ts";
import { askRematch, createRoom, invitedTo, joinRoom, leave, moveShip, placeFleet, useGame } from "../src/store.ts";
import { enterBridge, leaveBridge, setFilm, setNuke, targets, useBridge } from "./bridge.ts";
import { audio, syncMute } from "./engine/audio.ts";

export const useLoad = create<{ progress: number; error: string }>(() => ({ progress: 0, error: "" }));

export const press = { fire: () => {} };

export function Hud() {
  const { view, resuming, online, notice, session, flying, impact, busy } = useGame();
  const { progress, error } = useLoad();
  const firing = useBridge((s) => s.firing);
  if (error) return <main className="load"><h1>Mar Abierto</h1><p>{error}</p></main>;
  if (progress < 1) return <main className="load"><h1>Mar Abierto</h1><progress value={progress} aria-label="Cargando" /></main>;
  const cine = !firing && (!!flying || (!!impact && busy));
  return (
    <main className={`hud${cine ? " cine" : ""}`}>
      {!view && !resuming && <Home />}
      {view?.phase === "lobby" && <Lobby />}
      {view?.phase === "placing" && <Placing view={view} />}
      {(view?.phase === "playing" || view?.phase === "over") && (cine ? <Caption view={view} /> : <Battle view={view} />)}
      <div className="notices" role="status">
        {!online && (session || resuming) && <p className="note">Sin conexión. Reintentando…</p>}
        {online && !cine && view?.foe && !view.foe.connected && <p className="note">{view.foe.name} perdió la conexión. Su puesto sigue guardado.</p>}
        {notice && <p className="note">{notice}</p>}
      </div>
    </main>
  );
}

function Home() {
  const [name, setName] = useState(localStorage.getItem("name") ?? "");
  const [code, setCode] = useState(invitedTo());
  const [invited, setInvited] = useState(!!code);
  const [sending, setSending] = useState(false);
  const online = useGame((s) => s.online);
  const go = async (action: () => Promise<void>) => { localStorage.setItem("name", name); setSending(true); await action(); setSending(false); };
  const join = () => go(() => joinRoom(code, name));
  const off = !online || sending;
  return (
    <>
      <h1>Mar Abierto</h1>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (invited || code.length === 4) void join(); else void go(() => createRoom(name)); }}>
        <label>Nombre del comandante
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={14} placeholder="Capitán" autoComplete="nickname" enterKeyHint="go" />
        </label>
        {invited ? (
          <>
            <button className="main" disabled={off}>Entrar en combate {code}</button>
            <button type="button" className="quiet" onClick={() => { setInvited(false); setCode(""); }}>Crear otra partida</button>
          </>
        ) : (
          <>
            <button type="button" className="main" disabled={off} onClick={() => go(() => createRoom(name))}>Crear partida</button>
            <div className="join">
              <label>Código del rival
                <input className="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} placeholder="ABCD" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
              </label>
              <button type="button" disabled={off || code.length < 4} onClick={join}>Unirme</button>
            </div>
          </>
        )}
        {!invited && (
          <fieldset className="levels">
            <legend>Jugar contra la máquina</legend>
            {LEVELS.map((l, i) => <button key={l} type="button" disabled={off} onClick={() => go(() => createRoom(name, i as Level))}>{l}</button>)}
          </fieldset>
        )}
        {!online && <p className="hint">Conectando con el servidor…</p>}
      </form>
    </>
  );
}

function Lobby() {
  const session = useGame((s) => s.session);
  const [qr, setQr] = useState("");
  const url = session ? inviteUrl(session) : "";
  useEffect(() => { if (url) void inviteQr(url, "#0b1013").then(setQr); }, [url]);
  if (!session) return null;
  return (
    <section className="panel lobby">
      <div>
        <h2>Esperando al rival</h2>
        <p className="hint">Que escanee el código o escriba:</p>
        <p className="big">{session.code}</p>
      </div>
      <div className="qr" role="img" aria-label={`Código QR para ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
      <button className="main" onClick={() => shareInvite(url, "Mar Abierto")}>Compartir enlace</button>
      <button className="quiet" onClick={leave}>Cancelar</button>
    </section>
  );
}

function Placing({ view }: { view: View }) {
  const [sending, setSending] = useState(false);
  const foe = view.foe!;
  return (
    <>
      <header className="top">
        <h2>{view.me.ready ? `Esperando a ${foe.name}` : "Despliega tu flota"}</h2>
        <p>{view.me.ready ? "Tu flota está en posición." : `Arrastra un buque para moverlo o tócalo para girarlo. Desliza por el agua para girar la vista.${foe.ready ? ` ${foe.name} ya está en posición.` : ""}`}</p>
      </header>
      {!view.me.ready && (
        <footer className="bar">
          <button onClick={() => useGame.setState({ draft: randomFleet() })}>Al azar</button>
          <button className="main" disabled={sending} onClick={async () => { setSending(true); await placeFleet(); setSending(false); }}>En posición</button>
        </footer>
      )}
    </>
  );
}

/** Texto mínimo sobre los planos cinematográficos. */
function Caption({ view }: { view: View }) {
  const { flying, impact } = useGame();
  const e = flying ?? impact!;
  const own = e.by === view.seat;
  const { fast, film } = useBridge();
  const sunk = e.nuke?.sunk ?? (e.sunk !== null ? [e.sunk] : []), where = cellNames(e.nuke?.cells ?? [e]);
  const result = sunk.length ? `${sunk.map((id) => FLEET[id].name).join(" y ")} hundido${sunk.length > 1 ? "s" : ""}` : e.nuke?.hits === 2 ? "Doble impacto" : e.hit ? "Impacto" : "Agua";
  const action = e.nuke ? (own ? "Tu B-2 lanza la bomba nuclear" : `El B-2 de ${view.foe!.name} lanza la bomba nuclear`) : own ? "Fuego propio" : `${view.foe!.name} abre fuego`;
  return (
    <>
    {flying && film && !fast && <p className="skip">Toca para adelantar</p>}
    <div className="caption" aria-live="polite">
      <strong className={!flying && e.hit ? "hot" : ""}>{flying ? where : result}</strong>
      <span>{flying ? action : where}</span>
    </div>
    </>
  );
}

function Battle({ view }: { view: View }) {
  const { aim, busy, look, nuke, across, moving, moveTo } = useGame();
  const [mute, setMute] = useState(isMuted());
  const { inside: asked, firing, vessel, film, fast } = useBridge(), inside = asked || firing;
  const mine = view.turn === view.seat, foe = view.foe!, over = view.phase === "over", won = view.winner === view.seat, where = aim ? cellNames(targets(aim)) : "";
  return (
    <>
      <header className="top">
        <div className="row">
          <h2 aria-live="polite">{over ? (won ? "Victoria" : `Victoria de ${foe.name}`) : mine ? "Tu turno" : `Turno de ${foe.name}`}</h2>
          {!over && <Seconds mine={mine} />}
          {!fast && !over && <button className="film" aria-pressed={film} onClick={() => setFilm(!film)}><i aria-hidden="true" />Ver vuelo</button>}
          <button className="icon" aria-pressed={mute} aria-label={mute ? "Activar sonido" : "Silenciar"} onClick={() => { setMuted(!mute); setMute(!mute); syncMute(); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{mute ? <path d="M16 9l5 6m0-6l-5 6" /> : <path d="M16 9q3 3 0 6m2.5-9q6 6 0 12" />}</svg>
          </button>
        </div>
        {!over && <Bar />}
        {!inside && <Fleet side={look === "me" ? view.me : foe} label={look === "me" ? "Tu flota" : `Flota de ${foe.name}`} />}
      </header>
      {inside ? (
        <footer className="bar post">
          <button onClick={leaveBridge} disabled={busy}>Cambiar blanco</button>
          <p>{busy ? "Disparando" : "Pulsa el botón rojo"}</p>
          {aim && <button className="unseen" autoFocus onClick={() => press.fire()}>Disparar a {where}</button>}
        </footer>
      ) : moving ? (
        <footer className="bar">
          <button disabled={busy} onClick={() => useGame.setState({ moving: false, moveTo: null })}>Cancelar</button>
          <button className="main" disabled={busy || !moveTo} onClick={moveShip}>{moveTo ? `Mover ${SHORT[moveTo.id]}` : "Elige un buque"}</button>
          <p className="tip">Arrastra o toca para girar. Gasta tu turno.</p>
        </footer>
      ) : (
      <footer className="bar">
        {mine && !over && look === "me" && view.me.moved === false && view.me.ships.some((s) => intact(s, view.me.received)) && (
          <button className="wide move" disabled={busy} onClick={() => useGame.setState({ moving: true, moveTo: null })}>Mover un buque</button>
        )}
        {view.me.nuke && !over && look === "foe" && (
          <div className="nuke">
            <button aria-pressed={nuke} disabled={busy} onClick={() => { if (!nuke) audio.arm(); setNuke(!nuke); }}>
              <svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="2.2" />{[0, 120, 240].map((a) => <path key={a} transform={`rotate(${a})`} d="M-1.900-3.300L-5.250-9.100A10.500 10.500 0 0 1 5.250-9.100L1.900-3.300A3.800 3.800 0 0 0-1.900-3.300Z" />)}</svg>
              {nuke ? "Bomba nuclear armada" : "Usar bomba nuclear"}
            </button>
            {nuke && <button disabled={busy} onClick={() => setNuke(true, !across)} aria-label={`Girar: ahora en ${across ? "horizontal" : "vertical"}`}>Girar</button>}
          </div>
        )}
        <button onClick={() => useGame.setState({ look: look === "me" ? "foe" : "me" })} disabled={busy}>{look === "me" ? (over ? "Ver final" : "Ver rival") : "Ver mi flota"}</button>
        {over ? (
          <button className="main" onClick={askRematch} disabled={view.me.rematch}>{view.me.rematch ? `Esperando a ${foe.name}` : foe.rematch ? "Aceptar revancha" : "Revancha"}</button>
        ) : (
          <button className="main" onClick={enterBridge} disabled={!mine || busy || !aim || look !== "foe"}>{!mine ? (look !== "foe" ? "Espera tu turno" : aim ? `Blanco listo: ${where}` : "Prepara tu blanco") : aim ? `Al ${nuke ? "B-2" : SHORT[vessel]}: ${where}` : nuke ? "Marca dos casillas" : "Marca un blanco"}</button>
        )}
        {mine && !over && !busy && aim && look === "foe" && <p className="tip">O toca otra vez el blanco</p>}
        {mine && !over && !busy && !aim && look === "foe" && view.me.streak === NUKE_STREAK - 1 && <p className="tip">Otro impacto seguido y tendrás la bomba nuclear</p>}
        {(over || !foe.connected) && <button className="quiet wide" onClick={leave}>Salir de la partida</button>}
      </footer>
      )}
    </>
  );
}

/** Milisegundos que quedan del turno, o null si el reloj no corre. */
function useLeft() {
  const ends = useGame((s) => s.ends);
  const [, tick] = useState(0);
  useEffect(() => {
    if (ends === null) return;
    const t = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(t);
  }, [ends]);
  return ends === null ? null : Math.min(TURN_MS, Math.max(0, ends - performance.now()));
}
function Seconds({ mine }: { mine: boolean }) {
  const left = useLeft(), s = left === null ? null : Math.ceil(left / 1000);
  useEffect(() => { if (mine && s !== null && s > 0 && s <= 5) audio.tick(s === 1); }, [mine, s]);
  return <span className={`seconds${s !== null && s <= 5 ? " late" : ""}`} role="timer" aria-label={s === null ? "" : `${s} segundos`}>{s}</span>;
}
function Bar() {
  const left = useLeft();
  return <div className={`clock${left !== null && left <= 5000 ? " late" : ""}`}><i style={{ transform: `scaleX(${(left ?? TURN_MS) / TURN_MS})` }} /></div>;
}

const SHORT = ["portaaviones", "acorazado", "crucero", "submarino", "destructor"];
const PROFILES = [
  "M0 7h27v-2h2v-3h1v-2h1v2h1v3h2v2h20l-3 6H4z",
  "M0 9h5v-1.500h5v1h4v-3h3v-3h1.500v2.500h3v-4h1v-1.500h1v6h3v2h3v-1h4v1.500h7l-3 4.500H2z",
  "M0 9h7v-2h5v-3h2v3h2v-5h1v3h3v3h3v1h7l-3 4H1z",
  "M0 11q3-2.500 8-2.500h6v-4h4v4h7q4 0 5 2.500l-2 2H3z",
  "M0 9h4v-2h4v-4h1v3h3v3h8l-2.500 4H1z",
];
function Fleet({ side, label }: { side: SideView; label: string }) {
  return (
    <div className="fleet" role="img" aria-label={`${label}: ${FLEET.length - side.sunk.length} de ${FLEET.length} buques a flote`}>
      <span>{label}</span>
      {PROFILES.map((d, id) => { const w = [54, 40, 30, 30, 20][id]; return <svg key={id} className={side.sunk.includes(id) ? "sunk" : ""} viewBox={`0 0 ${w} 14`} style={{ width: w * 0.95 }}><path d={d} /></svg>; })}
    </div>
  );
}
