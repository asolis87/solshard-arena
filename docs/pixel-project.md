# 🎮 Gentleman Game Jam: 10 oleadas, 3 vidas (Edición Arena)

¿Se acuerdan de esos arcades frenéticos de pantalla fija como *Pixel Ranger* donde las balas que disparas y los puntos que recoges son exactamente el mismo recurso? Hoy vamos a competir para ver quién crea el mejor *arena shooter* de supervivencia y precisión.

La idea es que todos partamos de las mismas consignas y de la misma mecánica base (economía cerrada de munición física), pero que cada uno le dé su propia identidad visual, temática y jugable.

## 📋 Consignas obligatorias

### 1. Estilo de juego
- Videojuego 2D de **pantalla fija** (Arena Shooter Arcade).
- Estética retro, pixel art de 8 o 16 bits.
- Ambientación, personajes y universo originales (no es obligatorio usar vaqueros ni alienígenas).
- Jugable desde el navegador.

### 2. Personajes
- Mínimo **3 personajes seleccionables**.
- Cada personaje debe tener atributos diferentes (por ejemplo: velocidad de movimiento, capacidad máxima de munición o radio de atracción de fragmentos), habilidades únicas y apariencia propia.
- Animaciones de movimiento, salto, disparo, recarga/recolección, daño y muerte.

### 3. Mecánicas
- Movimiento lateral y salto en una arena cerrada (con o sin plataformas).
- Apuntado y disparo manual o direccional.
- **Munición física (*Closed Economy*):** El personaje no recarga con un botón ni por tiempo; cada enemigo destruido suelta fragmentos (píxeles/esencia) que caen por gravedad y deben recogerse en el suelo antes de que desaparezcan para recargar el arma y mantener el combo.
- **Doble amenaza:** Enemigos que descienden o atacan desde el aire (eje Y) y enemigos que patrullan el suelo (eje X).
- Mecanismo de recuperación en estado "sin balas" (ej. salto/pisotón sobre un enemigo terrestre, ataque cuerpo a cuerpo de corto alcance o recarga de emergencia muy lenta) para evitar bloqueos injustos.
- Tres vidas por partida.
- Invulnerabilidad temporal al recibir daño.

### 4. Armas y potenciadores
Como mínimo, cinco tipos de armas o modos de disparo (todos sujetos a la economía de munición física o a duración temporal):

- 🔫 Disparo convencional (bajo consumo, buena precisión).
- 💥 Escopeta / Disparo múltiple (dispersión, mayor consumo).
- ⚡ Láser / Perforante (atraviesa varios enemigos en línea).
- 🔥 Ráfaga / Ametralladora rápida (alto *fire rate*).
- 🚀 Explosivo / Lanzacohetes (daño en área).

Además, deberán existir potenciadores temporales de:
- Velocidad de movimiento.
- Imán de fragmentos (mayor radio de atracción).
- Reloj / Congelación temporal de enemigos.
- Escudo de protección o vidas adicionales.

### 5. Los 10 niveles (Arenas / Oleadas)

Cada nivel debe cambiar la ambientación y añadir un obstáculo, variación de terreno o mecánica ambiental nueva.

| Nivel | Ambientación sugerida | Desafío / Modificador de arena |
|---|---|---|
| 1 | Desierto / Llanura | Introducción a la arena y al bucle de munición |
| 2 | Cañón / Ruinas | Obstáculos fijos que bloquean disparos |
| 3 | Bosque / Selva | Plataformas elevadas para esquivar amenazas terrestres |
| 4 | Zona de energía | Barreras móviles (estilo *Pong*) que rebotan o bloquean tiros |
| 5 | Laboratorio | Suelo con zonas peligrosas o cintas que desplazan los fragmentos |
| 6 | Glaciar | Superficie resbaladiza que afecta el frenado al recoger munición |
| 7 | Fábrica / Fundición | Torretas o peligros periódicos en los bordes de la pantalla |
| 8 | Templo antiguo | Gravedad alterada o fragmentos que rebotan más rápido |
| 9 | Nave / Estación | Oscuridad parcial o zonas de teletransporte lateral |
| 10 | Núcleo final | Arena dinámica y oleada definitiva |

Las ambientaciones son orientativas. ¡Sean creativos!

### 6. Enemigos y jefes
- Mínimo **8 tipos de enemigos** con comportamientos diferentes.
- Debe haber enemigos aéreos (que descienden o disparan), terrestres (que patrullan el suelo) y enemigos especiales (ej. los que explotan en más fragmentos, los que roban fragmentos o los que requieren varios impactos).
- **Un jefe al final de los niveles clave (mínimo 3 jefes en total, o uno por nivel si quieren ir al máximo).**
- Cada jefe debe tener un patrón de ataque diferente y soltar munición física de forma periódica para que el jugador no quede sin recursos durante la pelea.
- El jefe final debe tener al menos tres fases.

### 7. Interfaz y experiencia
- Pantalla de inicio.
- Selector de personajes.
- Instrucciones y controles claros (clave para apuntar y moverse).
- HUD con vidas, **munición actual**, multiplicador/combo, puntuación y nivel.
- Menú de pausa.
- Pantalla de Game Over.
- Pantalla de victoria.
- Modo *Endless* (infinito) opcional o ranking local de puntuaciones (*High Scores*).

### 8. Sonido
- Música de estilo retro (chiptune / 8 bits).
- Efectos de sonido diferenciados para disparo, explosión, **recolección de fragmentos (con tono ascendente según el combo)**, salto y daño.
- Música especial para los jefes.
- Posibilidad de silenciar el juego.

## 🛠️ Reglas técnicas

- Pueden utilizar cualquier lenguaje, framework o motor.
- Pueden utilizar cualquier inteligencia artificial o agente de programación.
- Pueden generar sus propios recursos gráficos y sonoros con IA.
- No se permite descargar un juego terminado y modificarlo.
- No se permite copiar personajes, mapas, música ni recursos originales de otros videojuegos.
- El juego debe ser completamente funcional y poder terminarse.

## ⭐ Puntos extra

- Multijugador cooperativo local (compartiendo o dividiendo los fragmentos de la arena).
- Compatibilidad con joystick / gamepad.
- Compatibilidad con dispositivos móviles (controles táctiles bien resueltos).
- *Game feel* sobresaliente (*hitstop*, *screen shake*, retroceso, partículas persistentes).
- Sistema de logros o desafíos por nivel (ej. "Supera la oleada sin bajar de 1 bala").
- Código secreto o *easter egg* original. 👀

## 🏆 Criterios de evaluación

| Criterio | Puntos |
|---|---:|
| Jugabilidad, riesgo-recompensa y diversión | 30 |
| Cumplimiento de las consignas | 20 |
| Creatividad y originalidad | 15 |
| Diseño visual y animaciones | 15 |
| Calidad técnica y rendimiento | 10 |
| Música y efectos de sonido | 10 |
| **Total** | **100** |

## 📦 Entrega

Cada participante deberá compartir:

- Nombre del videojuego.
- Enlace para jugar directamente desde el navegador.
- Repositorio de GitHub.
- Tecnologías utilizadas.
- Herramientas de IA utilizadas.
- Tiempo de desarrollo.

---

**Y recuerden algo: no estamos compitiendo para ver quién escribe más código, quién tiene la mejor IA o quién genera más tokens. Estamos compitiendo para ver quién es capaz de hacer el mejor VIDEOJUEGO.**

Si me quedo con una sola bala, me lanzo al suelo lleno de enemigos para recoger los fragmentos, pierdo las tres vidas y quiero volver a darle a *Retry*, hicieron las cosas bien.

¡QUE EMPIECE LA COMPETENCIA! 🔥