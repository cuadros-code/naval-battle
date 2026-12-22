/* Inglés por defecto; el español se elige en la portada y se recuerda en el equipo. */
export type Lang = "en" | "es";
export const lang: Lang = localStorage.getItem("lang") === "es" ? "es" : "en";
/** Texto en el idioma elegido: primero inglés, después español. */
export const tr = <T,>(en: T, es: T): T => (lang === "es" ? es : en);
/** Los textos se leen al cargar, así que cambiar de idioma recarga la página. */
export function setLang(next: Lang) { localStorage.setItem("lang", next); location.reload(); }

export const SHIPS = tr(["Aircraft carrier", "Battleship", "Cruiser", "Submarine", "Destroyer"], ["Portaaviones", "Acorazado", "Crucero", "Submarino", "Destructor"]);
/** Niveles de la máquina. */
export const LEVELS = tr(["Recruit", "Officer", "Admiral"], ["Recluta", "Oficial", "Almirante"]);
export const DEFAULT_NAME = tr("Captain", "Capitán");
export const PAPER = tr("Paper Battle", "Batalla de papel"), SEA = tr("Open Sea", "Mar Abierto");

/** El servidor responde siempre en inglés. */
const SERVER: Record<string, string> = {
  "That room already has two players.": "Esa sala ya tiene dos jugadores.",
  "Ships can't be placed right now.": "Ahora no se pueden colocar barcos.",
  "That fleet isn't valid.": "La flota no es válida.",
  "The match isn't in progress.": "La partida no está en juego.",
  "It's your rival's turn.": "Es el turno de tu rival.",
  "That cell isn't valid.": "Casilla no válida.",
  "You don't have a nuclear bomb.": "No tienes una bomba nuclear.",
  "The bomb doesn't fit there.": "La bomba no cabe ahí.",
  "You already fired there.": "Ya disparaste ahí.",
  "You already moved a ship this match.": "Ya moviste un buque en esta partida.",
  "The ship can't go there.": "El buque no puede ir ahí.",
  "The match isn't over yet.": "La partida no ha terminado.",
  "There's no room with that code.": "No existe una sala con ese código.",
  "You opened this match in another tab.": "Abriste esta partida en otra pestaña.",
  "You're not in a room.": "No estás en una sala.",
  "The server is full. Try again in a few minutes.": "El servidor está lleno. Prueba en unos minutos.",
  "That match is no longer available.": "Esa partida ya no está disponible.",
  "That match is open in another tab.": "Esa partida está abierta en otra pestaña.",
};
export const fromServer = (text: string) => (lang === "en" ? text : SERVER[text] ?? text.replace(/ left the match\.$/, " salió de la partida."));
