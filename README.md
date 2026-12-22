# Batalla naval 3D

Batalla naval para dos personas, cada una en su celular y en tiempo real. En Mar Abierto también se puede jugar solo contra la máquina. Hay dos versiones con las mismas reglas y el mismo servidor:

- `/` **Mar Abierto**: realista, con océano, buques a escala y cámaras de cine. Los enlaces antiguos con `/mar/` siguen funcionando.
- `/papel/` **Batalla de papel**: hoja de cuaderno y barcos de origami.

## Jugar en la misma Wi-Fi

```bash
npm install
```

```bash
npm start
```

Abre `http://localhost:3000` (o `http://localhost:3000/papel/` para la versión de papel) en el computador o la dirección de red que aparece en la terminal en un celular. Crea la partida y pide a la otra persona que escanee el QR.

## Jugar a distancia

Hay que publicar el proyecto en un hosting que ejecute Node de forma continua y admita WebSockets. Usa una sola instancia: las partidas viven en memoria y se pierden al reiniciar.

- Construcción: `npm install --include=dev && npm run build`
- Inicio: `npm run serve` (usa la variable `PORT`)

## Reglas

- Tablero de 10×10 y barcos de 5, 4, 3, 3 y 2 casillas. Pueden tocarse, pero no superponerse.
- Si aciertas, vuelves a disparar. Si fallas, pasa el turno.
- En Mar Abierto, toca una casilla para marcar el blanco, o arrastra para ajustarlo. Puedes prepararlo durante el turno rival. Tócalo otra vez para entrar a la sala de mando del buque que dispara (cambia cada turno). El disparo sale al pulsar el botón rojo de la consola.
- Desliza por el agua para girar la vista al desplegar. Al apuntar, usa dos dedos o el botón derecho. Pellizca o usa la rueda para acercar.
- El disparo se ve en versión corta. Con «Ver vuelo» activado se sigue el arma hasta el blanco con distancia, velocidad y altitud, y un toque adelanta. Cada jugador lo elige en su equipo; no aparece si el sistema tiene «reducir movimiento».
- En Mar Abierto, dos impactos seguidos dan una bomba nuclear que golpea dos casillas contiguas. Actívala con «Usar bomba nuclear», gírala si quieres y dispara como siempre: la lanza un bombardero B-2. Se guarda hasta usarla, solo una a la vez, y sus impactos no cuentan para la siguiente. Si acierta al menos una casilla, conservas el turno.
- En Mar Abierto, una vez por partida y en tu turno, puedes mover un buque sin impactos desde «Ver mi flota». Gasta el turno, no puede quedar donde ya te dispararon y el rival solo sabe que moviste uno.
- Contra la máquina hay tres niveles: Recluta (casi al azar), Oficial (busca con patrón y remata) y Almirante (calcula la casilla más probable). Juega con tus mismas reglas y sin ver tu flota. Si te desconectas, espera.
- En Mar Abierto cada partida tiene su ambiente: atardecer, día despejado, tormenta o noche. Sale del código de la sala, así que ambos jugadores ven el mismo, y cambia en cada revancha.
- En Mar Abierto hay 20 segundos por turno, contados desde que termina la animación. Si se acaban, pasa el turno.
- Gana quien hunde toda la flota rival. En la revancha empieza quien perdió.

## Desarrollo

`npm run dev` recarga los cambios al guardar y `npm test` comprueba reglas y servidor.

| Carpeta | Contenido |
|---|---|
| `shared/` | Tipos y reglas comunes |
| `server/` | Partida autoritativa, salas (Socket.IO) y la máquina (`bot.ts`) |
| `src/` | Versión de papel, y la conexión y el estado que comparten ambas |
| `mar/` | Versión realista: `engine/` contiene ambientes (`mood.ts`), cielo, océano, lluvia y restos (`weather.ts`), buques (`ships.ts`, piezas en `shipkit.ts`), salas de mando (`room.ts`), bombardero B-2 (`bomber.ts`), cazas, helicóptero y gaviotas (`life.ts`), vuelo del arma (`flight.ts`, datos en `telemetry.ts`), efectos, sonido y cámaras |

En Mar Abierto todo se genera por código al cargar: no hay modelos, fotos ni sonidos descargados. Si el celular no mantiene la fluidez se quitan primero la lluvia, los efectos de lente y las aeronaves y gaviotas, y después baja la resolución.
