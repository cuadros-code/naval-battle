import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { Server } from "socket.io";
import { attachRooms } from "./rooms.ts";

const port = Number(process.env.PORT) || 3000;
const dev = process.argv.includes("--dev");
const lanIp = Object.values(networkInterfaces()).flat()
  .find((n) => n && n.family === "IPv4" && !n.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(n.address))?.address;
const lanUrl = lanIp ? `http://${lanIp}:${port}` : null;

const http = createServer();
/** "/mar/" fue la dirección de Mar Abierto: sus enlaces siguen llevando a la partida. */
const moved = (req: IncomingMessage, res: ServerResponse) => {
  const [, path, query = ""] = /^\/(mar|papel)?\/?(\?.*)?$/.exec(req.url ?? "") ?? [];
  const to = path === "mar" ? "/" : path === "papel" && !req.url!.startsWith("/papel/") ? "/papel/" : null;
  if (to) res.writeHead(302, { location: to + query }).end();
  return !!to;
};
if (dev) {
  const { createServer: vite } = await import("vite");
  const v = await vite({ server: { middlewareMode: true, hmr: { server: http } }, appType: "spa" });
  http.on("request", (req, res) => { if (!req.url?.startsWith("/socket.io") && !moved(req, res)) v.middlewares(req, res); });
} else {
  const { default: sirv } = await import("sirv");
  const files = sirv("dist", { single: true, gzip: true });
  http.on("request", (req, res) => { if (!req.url?.startsWith("/socket.io") && !moved(req, res)) files(req, res); });
}
// Detección rápida de celulares que se bloquean o pierden la red.
attachRooms(new Server(http, { pingInterval: 5000, pingTimeout: 6000, maxHttpBufferSize: 10_000 }), lanUrl);

http.listen(port, () => {
  console.log(`\n  Batalla naval\n  Este equipo:  http://localhost:${port}`);
  if (lanUrl) console.log(`  Celulares en la misma Wi-Fi:  ${lanUrl}`);
  console.log();
});
