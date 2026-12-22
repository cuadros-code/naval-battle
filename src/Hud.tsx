import { useEffect, useState } from "react";
import { type SideView, type View, FLEET, cellName, randomFleet } from "../shared/rules.ts";
import { inviteQr, inviteUrl, shareInvite } from "./invite.ts";
import { DEFAULT_NAME, PAPER, SHIPS, tr } from "./i18n.ts";
import { Languages } from "./Languages.tsx";
import { isMuted, setMuted } from "./sound.ts";
import { askRematch, createRoom, fire, invitedTo, joinRoom, leave, placeFleet, useGame } from "./store.ts";

export function Hud() {
  const { view, resuming, online, notice, session } = useGame();
  return (
    <main className="hud">
      {!view && !resuming && <Home />}
      {view?.phase === "lobby" && <Lobby />}
      {view?.phase === "placing" && <Placing view={view} />}
      {(view?.phase === "playing" || view?.phase === "over") && <Battle view={view} />}
      <div className="notices" role="status">
        {!online && (session || resuming) && <p className="note">{tr("Connection lost. Retrying…", "Sin conexión. Reintentando…")}</p>}
        {online && view?.foe && !view.foe.connected && <p className="note">{tr(`${view.foe.name} lost connection. Their seat is being held.`, `${view.foe.name} perdió la conexión. Su puesto sigue guardado.`)}</p>}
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
  const go = async (action: () => Promise<void>) => {
    localStorage.setItem("name", name);
    setSending(true);
    await action();
    setSending(false);
  };
  const join = () => go(() => joinRoom(code, name));
  return (
    <>
      <h1>{tr("Paper", "Batalla")}<br />{tr("Battle", "de papel")}</h1>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (invited || code.length === 4) void join(); else void go(() => createRoom(name)); }}>
        <label>{tr("Your name", "Tu nombre")}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={14} placeholder={DEFAULT_NAME} autoComplete="nickname" enterKeyHint="go" />
        </label>
        {invited ? (
          <>
            <button className="main" disabled={!online || sending}>{tr("Enter room", "Entrar a la sala")} {code}</button>
            <button type="button" className="quiet" onClick={() => { setInvited(false); setCode(""); }}>{tr("Create a different match", "Crear otra partida")}</button>
          </>
        ) : (
          <>
            <button type="button" className="main" disabled={!online || sending} onClick={() => go(() => createRoom(name))}>{tr("Create match", "Crear partida")}</button>
            <div className="join">
              <label>{tr("Your partner's code", "Código de tu pareja")}
                <input className="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} placeholder="ABCD" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
              </label>
              <button type="button" disabled={!online || sending || code.length < 4} onClick={join}>{tr("Join", "Unirme")}</button>
            </div>
          </>
        )}
        {!online && <p className="hint">{tr("Connecting to the server…", "Conectando con el servidor…")}</p>}
        <Languages />
      </form>
    </>
  );
}

function Lobby() {
  const session = useGame((s) => s.session);
  const [qr, setQr] = useState("");
  const url = session ? inviteUrl(session) : "";
  useEffect(() => { if (url) void inviteQr(url).then(setQr); }, [url]);
  if (!session) return null;
  return (
    <section className="panel lobby">
      <div>
        <h2>{tr("Invite your partner", "Invita a tu pareja")}</h2>
        <p className="hint">{tr("Ask them to scan the code with their phone or type these letters:", "Que escanee el código con su celular o escriba estas letras:")}</p>
        <p className="big">{session.code}</p>
      </div>
      <div className="qr" role="img" aria-label={tr(`QR code for ${url}`, `Código QR para ${url}`)} dangerouslySetInnerHTML={{ __html: qr }} />
      <button className="main" onClick={() => shareInvite(url, PAPER)}>{tr("Share link", "Compartir enlace")}</button>
      <button className="quiet" onClick={leave}>{tr("Cancel", "Cancelar")}</button>
    </section>
  );
}

function Placing({ view }: { view: View }) {
  const [sending, setSending] = useState(false);
  const foe = view.foe!;
  return (
    <>
      <header className="top">
        <h2>{view.me.ready ? tr(`Waiting for ${foe.name}…`, `Esperando a ${foe.name}…`) : tr("Hide your fleet", "Esconde tu flota")}</h2>
        <p>{view.me.ready ? tr("Your fleet is ready.", "Tu flota está lista.") : tr("Drag to move. Tap a boat to rotate it.", "Arrastra para mover. Toca un barco para girarlo.") + (foe.ready ? tr(` ${foe.name} is in position.`, ` ${foe.name} ya está en posición.`) : "")}</p>
      </header>
      {!view.me.ready && (
        <footer className="bar">
          <button onClick={() => useGame.setState({ draft: randomFleet() })}>{tr("Shuffle", "Al azar")}</button>
          <button className="main" disabled={sending} onClick={async () => { setSending(true); await placeFleet(); setSending(false); }}>{tr("Ready", "Listo")}</button>
        </footer>
      )}
    </>
  );
}

function Battle({ view }: { view: View }) {
  const { aim, busy, look, impact, flying } = useGame();
  const [mute, setMute] = useState(isMuted());
  const mine = view.turn === view.seat;
  const foe = view.foe!;
  const over = view.phase === "over";
  const won = view.winner === view.seat;

  let title = mine ? tr("Your turn", "Tu turno") : tr(`${foe.name}'s turn`, `Turno de ${foe.name}`);
  if (over) title = won ? tr("You won!", "¡Ganaste!") : tr(`${foe.name} won`, `Ganó ${foe.name}`);
  else if (flying) title = cellName(flying);
  else if (busy && impact) title = impact.sunk !== null ? tr(`${SHIPS[impact.sunk]} sunk!`, `¡${SHIPS[impact.sunk]} hundido!`) : impact.hit ? tr("Hit!", "¡Tocado!") : tr("Miss", "Agua");

  return (
    <>
      <header className="top">
        <div className="row">
          <h2 aria-live="polite">{title}</h2>
          <button className="icon" aria-pressed={mute} aria-label={mute ? tr("Unmute", "Activar sonido") : tr("Mute", "Silenciar")} onClick={() => { setMuted(!mute); setMute(!mute); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{mute ? <path d="M16 9l5 6m0-6l-5 6" /> : <path d="M16 9q3 3 0 6m2.5-9q6 6 0 12" />}</svg>
          </button>
        </div>
        <Fleet side={look === "me" ? view.me : foe} label={look === "me" ? tr("Your fleet", "Tu flota") : tr(`${foe.name}'s fleet`, `Flota de ${foe.name}`)} />
      </header>
      <footer className="bar">
        <button onClick={() => useGame.setState({ look: look === "me" ? "foe" : "me" })} disabled={busy}>
          {look === "me" ? tr("View rival", "Ver rival") : tr("View my fleet", "Ver mi flota")}
        </button>
        {over ? (
          <button className="main" onClick={askRematch} disabled={view.me.rematch}>
            {view.me.rematch ? tr(`Waiting for ${foe.name}…`, `Esperando a ${foe.name}…`) : foe.rematch ? tr("Accept rematch", "Aceptar revancha") : tr("Rematch", "Revancha")}
          </button>
        ) : (
          <button className="main" onClick={fire} disabled={!mine || busy || !aim || look !== "foe"}>
            {!mine ? tr("Wait for your turn", "Espera tu turno") : aim ? tr(`Fire at ${cellName(aim)}`, `Disparar a ${cellName(aim)}`) : tr("Choose a cell", "Elige una casilla")}
          </button>
        )}
        {(over || !foe.connected) && <button className="quiet wide" onClick={leave}>{tr("Leave match", "Salir de la partida")}</button>}
      </footer>
    </>
  );
}

function Fleet({ side, label }: { side: SideView; label: string }) {
  const left = FLEET.length - side.sunk.length;
  return (
    <div className="fleet" role="img" aria-label={`${label}: ${left} ${tr("of", "de")} ${FLEET.length} ${tr("boats afloat", "barcos a flote")}`}>
      <span>{label}</span>
      {FLEET.map((f, id) => (
        <svg key={id} className={side.sunk.includes(id) ? "sunk" : ""} viewBox={`0 0 ${f.len * 8} 14`} style={{ width: f.len * 8 }}>
          <path d={`M0 5l4 8h${f.len * 8 - 8}l4-8-${f.len * 4 - 5} 3-5-8-5 8z`} />
        </svg>
      ))}
    </div>
  );
}
