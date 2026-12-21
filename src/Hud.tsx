import { useEffect, useState } from "react";
import { type SideView, type View, FLEET, cellName, randomFleet } from "../shared/rules.ts";
import { inviteQr, inviteUrl, shareInvite } from "./invite.ts";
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
        {!online && (session || resuming) && <p className="note">Sin conexión. Reintentando…</p>}
        {online && view?.foe && !view.foe.connected && <p className="note">{view.foe.name} perdió la conexión. Su puesto sigue guardado.</p>}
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
      <h1>Batalla<br />de papel</h1>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); if (invited || code.length === 4) void join(); else void go(() => createRoom(name)); }}>
        <label>Tu nombre
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={14} placeholder="Capitán" autoComplete="nickname" enterKeyHint="go" />
        </label>
        {invited ? (
          <>
            <button className="main" disabled={!online || sending}>Entrar a la sala {code}</button>
            <button type="button" className="quiet" onClick={() => { setInvited(false); setCode(""); }}>Crear otra partida</button>
          </>
        ) : (
          <>
            <button type="button" className="main" disabled={!online || sending} onClick={() => go(() => createRoom(name))}>Crear partida</button>
            <div className="join">
              <label>Código de tu pareja
                <input className="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} placeholder="ABCD" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
              </label>
              <button type="button" disabled={!online || sending || code.length < 4} onClick={join}>Unirme</button>
            </div>
          </>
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
  useEffect(() => { if (url) void inviteQr(url).then(setQr); }, [url]);
  if (!session) return null;
  return (
    <section className="panel lobby">
      <div>
        <h2>Invita a tu pareja</h2>
        <p className="hint">Que escanee el código con su celular o escriba estas letras:</p>
        <p className="big">{session.code}</p>
      </div>
      <div className="qr" role="img" aria-label={`Código QR para ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
      <button className="main" onClick={() => shareInvite(url, "Batalla de papel")}>Compartir enlace</button>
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
        <h2>{view.me.ready ? `Esperando a ${foe.name}…` : "Esconde tu flota"}</h2>
        <p>{view.me.ready ? "Tu flota está lista." : `Arrastra para mover. Toca un barco para girarlo.${foe.ready ? ` ${foe.name} ya está en posición.` : ""}`}</p>
      </header>
      {!view.me.ready && (
        <footer className="bar">
          <button onClick={() => useGame.setState({ draft: randomFleet() })}>Al azar</button>
          <button className="main" disabled={sending} onClick={async () => { setSending(true); await placeFleet(); setSending(false); }}>Listo</button>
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

  let title = mine ? "Tu turno" : `Turno de ${foe.name}`;
  if (over) title = won ? "¡Ganaste!" : `Ganó ${foe.name}`;
  else if (flying) title = cellName(flying);
  else if (busy && impact) title = impact.sunk !== null ? `¡${FLEET[impact.sunk].name} hundido!` : impact.hit ? "¡Tocado!" : "Agua";

  return (
    <>
      <header className="top">
        <div className="row">
          <h2 aria-live="polite">{title}</h2>
          <button className="icon" aria-pressed={mute} aria-label={mute ? "Activar sonido" : "Silenciar"} onClick={() => { setMuted(!mute); setMute(!mute); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{mute ? <path d="M16 9l5 6m0-6l-5 6" /> : <path d="M16 9q3 3 0 6m2.5-9q6 6 0 12" />}</svg>
          </button>
        </div>
        <Fleet side={look === "me" ? view.me : foe} label={look === "me" ? "Tu flota" : `Flota de ${foe.name}`} />
      </header>
      <footer className="bar">
        <button onClick={() => useGame.setState({ look: look === "me" ? "foe" : "me" })} disabled={busy}>
          {look === "me" ? "Ver rival" : "Ver mi flota"}
        </button>
        {over ? (
          <button className="main" onClick={askRematch} disabled={view.me.rematch}>
            {view.me.rematch ? `Esperando a ${foe.name}…` : foe.rematch ? "Aceptar revancha" : "Revancha"}
          </button>
        ) : (
          <button className="main" onClick={fire} disabled={!mine || busy || !aim || look !== "foe"}>
            {!mine ? "Espera tu turno" : aim ? `Disparar a ${cellName(aim)}` : "Elige una casilla"}
          </button>
        )}
        {(over || !foe.connected) && <button className="quiet wide" onClick={leave}>Salir de la partida</button>}
      </footer>
    </>
  );
}

function Fleet({ side, label }: { side: SideView; label: string }) {
  const left = FLEET.length - side.sunk.length;
  return (
    <div className="fleet" role="img" aria-label={`${label}: ${left} de ${FLEET.length} barcos a flote`}>
      <span>{label}</span>
      {FLEET.map((f, id) => (
        <svg key={id} className={side.sunk.includes(id) ? "sunk" : ""} viewBox={`0 0 ${f.len * 8} 14`} style={{ width: f.len * 8 }}>
          <path d={`M0 5l4 8h${f.len * 8 - 8}l4-8-${f.len * 4 - 5} 3-5-8-5 8z`} />
        </svg>
      ))}
    </div>
  );
}
