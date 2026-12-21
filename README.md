# Batalla naval 3D

Batalla naval para dos personas, cada una en su celular y en tiempo real. Hay dos versiones con las mismas reglas y el mismo servidor:

- `/` **Batalla de papel**: hoja de cuaderno y barcos de origami.
- `/mar/` **Mar Abierto**: realista, con océano, buques a escala y cámaras de cine.

## Jugar en la misma Wi-Fi

```bash
npm install
```

```bash
npm start
```

Abre `http://localhost:3000/mar/` (o sin `mar/` para la versión de papel) en el computador o la dirección de red que aparece en la terminal en un celular. Crea la partida y pide a la otra persona que escanee el QR.

## Jugar a distancia

Hay que publicar el proyecto en un hosting que ejecute Node de forma continua y admita WebSockets. Usa una sola instancia: las partidas viven en memoria y se pierden al reiniciar.

- Construcción: `npm install && npm run build`
- Inicio: `npm run serve` (usa la variable `PORT`)

## Reglas

- Tablero de 10×10 y barcos de 5, 4, 3, 3 y 2 casillas. Pueden tocarse, pero no superponerse.
- Si aciertas, vuelves a disparar. Si fallas, pasa el turno.
- En Mar Abierto hay 20 segundos por turno, contados desde que termina la animación. Si se acaban, pasa el turno.
- Gana quien hunde toda la flota rival. En la revancha empieza quien perdió.

## Desarrollo

`npm run dev` recarga los cambios al guardar y `npm test` comprueba reglas y servidor.

| Carpeta | Contenido |
|---|---|
| `shared/` | Tipos y reglas comunes |
| `server/` | Partida autoritativa y salas (Socket.IO) |
| `src/` | Versión de papel, y la conexión y el estado que comparten ambas |
| `mar/` | Versión realista: `engine/` contiene cielo, océano, buques, efectos, sonido y cámaras |

En Mar Abierto todo se genera por código al cargar: no hay modelos, fotos ni sonidos descargados. La resolución baja sola si el celular no mantiene la fluidez.
