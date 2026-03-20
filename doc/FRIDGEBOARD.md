# FridgeBoard — Project Scope & Design

> **Documento para agente de desarrollo.**
> Este archivo define el alcance completo, arquitectura, decisiones técnicas y fases de implementación del proyecto FridgeBoard. El agente debe leer este documento antes de escribir cualquier código y respetar las decisiones aquí registradas.

---

## Índice

1. [Resumen del Proyecto](#1-resumen-del-proyecto)
2. [Alcance v1](#2-alcance-v1)
3. [Hardware](#3-hardware)
4. [Arquitectura del Sistema](#4-arquitectura-del-sistema)
5. [Backend — Diseño Detallado](#5-backend--diseño-detallado)
6. [Firmware — Diseño Detallado](#6-firmware--diseño-detallado)
7. [UI / Screen Template](#7-ui--screen-template)
8. [Google Calendar Integration](#8-google-calendar-integration)
9. [Meal Planner](#9-meal-planner)
10. [Fases de Implementación](#10-fases-de-implementación)
11. [Reglas para el Agente](#11-reglas-para-el-agente)

---

## 1. Resumen del Proyecto

**FridgeBoard** es un organizador personal montado en la pared de la cocina o en el refrigerador. Muestra un calendario semanal sincronizado con Google Calendar y un planificador de comidas semanal. El dispositivo es de bajo consumo, se recarga por USB-C, tiene pantalla táctil e-paper, y opera de forma autónoma durante semanas con una sola carga.

### Stack general

| Capa | Tecnología |
|---|---|
| Dispositivo | Inkplate 6FLICK (ESP32 + e-paper 6") |
| Firmware | Arduino (C++) |
| Backend | Node.js 20 LTS |
| Servidor HTTP/WS | Express.js + `ws` |
| Renderizador | Puppeteer (HTML/CSS → PNG 1024×758) |
| Base de datos | SQLite via `better-sqlite3` |
| Calendar API | Google Calendar API v3 (`googleapis`) |
| Entorno v1 | Máquina de desarrollo local |
| Entorno v2 | LXC en Proxmox (migración futura) |

---

## 2. Alcance v1

### Incluido

- Visualización semanal de Google Calendar (lun–dom, semana actual + siguiente)
- Planificador de comidas: desayuno / comida / cena por día
- Edición de comidas vía Web UI (browser/móvil, misma red local)
- Edición de comidas vía toque en la pantalla e-paper
- Refresco de pantalla: por toque del usuario + push desde servidor
- Ciclo de deep sleep en el dispositivo para maximizar batería
- Recarga USB-C (onboard en Inkplate 6FLICK)
- OTA firmware updates (WiFi, sin cable)

### Excluido en v1

- WhatsApp o cualquier mensajería
- Audio (entrada o salida)
- Hosting en la nube — backend corre en máquina local
- Gestión multi-usuario
- App móvil nativa
- Clima / noticias / widgets adicionales

---

## 3. Hardware

### Dispositivo principal: Inkplate 6FLICK

| Spec | Valor |
|---|---|
| Display | 6.0" e-paper, 1024 × 758 px, escala de grises |
| Refresh | < 1s full, ~300ms partial |
| MCU | ESP32 dual-core, 8MB flash, 4MB RAM |
| WiFi | 802.11 b/g/n |
| Touch | Capacitivo, 2 puntos simultáneos |
| Frontlight | LED 64 niveles, programable |
| Deep sleep | 23 µA |
| Conector batería | JST-PH 2-pin |
| Cargador onboard | MCP73831, 500mA vía USB-C |
| USB | USB-C (programación + carga) |
| RTC | Incluido (wake por alarma) |
| SDK | Arduino (Adafruit GFX compatible) |

### BOM completa

| Ítem | Fuente | Costo aprox |
|---|---|---|
| Inkplate 6FLICK + enclosure + batería 1200mAh | soldered.com | ~$242 |
| Cable USB-C 1–2m | En mano | $0–8 |
| Adaptador USB 5V/1A | En mano | $0–8 |
| 3M Command Strips Large | Ferretería | ~$6 |
| **Total** | | **~$256** |

### Estimación de batería

Con ciclo de 15 minutos y batería 1200mAh:

- Deep sleep: 23 µA × ~895s = ~5.7 mAh/h
- WiFi + fetch: 120mA × 4s = ~0.13 mAh/ciclo
- E-paper refresh: 35mA × 1s = ~0.01 mAh/ciclo
- **Estimado: 3–6 semanas por carga**

---

## 4. Arquitectura del Sistema

```
┌──────────────────────────────────────────────────────┐
│              Dev Machine — Node.js Backend           │
│                                                      │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────┐  │
│  │ calendar.js │  │   meals.js   │  │renderer.js │  │
│  │ Google Cal  │  │ SQLite CRUD  │  │ Puppeteer  │  │
│  └──────┬──────┘  └──────┬───────┘  └─────┬──────┘  │
│         └────────────────┴────────────────┘          │
│                          │                           │
│                   ┌──────▼──────┐                    │
│                   │  server.js  │                    │
│                   │  Express    │                    │
│                   │  WebSocket  │                    │
│                   └──────┬──────┘                    │
└──────────────────────────┼───────────────────────────┘
                           │ WiFi — red local
                    ┌──────▼──────┐
                    │  Inkplate   │
                    │  6FLICK     │
                    │  firmware   │
                    └─────────────┘
```

### Flujo principal

1. Inkplate arranca → conecta WiFi → abre WebSocket a `ws://<server>:3000/ws`
2. Servidor renderiza pantalla (Puppeteer → PNG 1024×758)
3. Servidor pushea PNG binario por WebSocket
4. Inkplate muestra imagen → habilita interrupt de touch → entra en deep sleep
5. Al toque: Inkplate despierta → POST `/api/touch` → servidor procesa → re-renderiza → pushea nuevo PNG
6. Por timer (RTC, cada 15min): Inkplate despierta → reconecta → solicita PNG actualizado

### Patrón de diseño: Server-Renders-Display

El firmware es intencionalmente "tonto". Toda la lógica vive en el backend. La pantalla HTML/CSS se puede iterar sin reflashear el dispositivo.

---

## 5. Backend — Diseño Detallado

### Estructura de archivos

```
fridgeboard-backend/
├── src/
│   ├── index.js            # Entry point — arranca servidor, ciclo de render
│   ├── server.js           # Express + WebSocket server
│   ├── renderer.js         # Puppeteer: renderiza HTML → PNG
│   ├── calendar.js         # Google Calendar API v3 + caché
│   ├── meals.js            # SQLite CRUD para meal planner
│   ├── touchZones.js       # Mapa de zonas táctiles → acciones
│   └── screen/
│       └── index.html      # Template de la pantalla (HTML/CSS)
├── public/
│   └── index.html          # Web UI para editar comidas (móvil/browser)
├── data/
│   └── meals.db            # SQLite database
├── .env                    # Credenciales y configuración
├── .env.example            # Template sin valores reales
└── package.json
```

### Variables de entorno (.env)

```env
SERVER_PORT=3000
SERVER_HOST=0.0.0.0

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/callback
GOOGLE_CALENDAR_ID=primary

RENDER_INTERVAL_MS=900000
CALENDAR_CACHE_TTL_MS=600000
```

### API REST

#### Screen

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/screen.png` | PNG actual renderizado (1024×758) |
| GET | `/screen/preview` | Vista previa en browser |
| POST | `/api/refresh` | Fuerza re-render + push al dispositivo |

#### Meals

| Método | Ruta | Body / Query | Descripción |
|---|---|---|---|
| GET | `/api/meals` | `?week=YYYY-Www` | Comidas de la semana ISO |
| POST | `/api/meals` | `{ date, slot, title, notes }` | Crear o actualizar slot |
| DELETE | `/api/meals/:id` | — | Eliminar comida |

#### Device

| Método | Ruta | Body | Descripción |
|---|---|---|---|
| POST | `/api/touch` | `{ x, y, timestamp }` | Coordenadas de toque del dispositivo |

### WebSocket

- URL: `ws://<server-ip>:3000/ws`
- El servidor pushea el PNG como `Buffer` binario tras cada render
- El dispositivo envía acknowledgment `{ type: "ack" }` al recibir
- En caso de reconexión, el servidor pushea el PNG en caché inmediatamente

### Módulo renderer.js

```
Puppeteer headless Chromium
  → load src/screen/index.html
  → inject { calendar, meals, date, battery } as window.__DATA__
  → screenshot { width: 1024, height: 758, type: 'png' }
  → save /tmp/screen.png
  → push via WebSocket
```

- Caché: no re-renderiza si los datos no cambiaron desde el último render
- Timeout: máximo 10s para el render; si falla, sirve el PNG anterior

### Módulo calendar.js

- OAuth2 con `googleapis` — refresh token persistido en `data/tokens.json`
- Fetch: eventos de la semana actual (lun–dom ISO) + siguiente semana
- Caché en memoria: TTL configurable via `CALENDAR_CACHE_TTL_MS`
- Campos extraídos: `summary`, `start`, `end`, `allDay`, `colorId`

### Módulo meals.js

- `better-sqlite3` — síncrono, sin promesas
- Operaciones: `getMealsForWeek(isoWeek)`, `upsertMeal(date, slot, title, notes)`, `deleteMeal(id)`

---

## 6. Firmware — Diseño Detallado

### Lenguaje y entorno

- Arduino IDE con board definition de Inkplate 6FLICK
- Librería: `Inkplate` (Soldered oficial)
- Librería WebSocket: `ArduinoWebsockets` o `WebSocketsClient`
- OTA: `ArduinoOTA`

### Configuración (config.h)

```cpp
#define WIFI_SSID       "tu_red"
#define WIFI_PASSWORD   "tu_password"
#define SERVER_IP       "192.168.x.x"
#define SERVER_PORT     3000
#define WS_PATH         "/ws"
#define SLEEP_MINUTES   15
```

### Loop principal (pseudocódigo)

```
setup():
  init Inkplate
  connect WiFi
  connect WebSocket to ws://SERVER_IP:SERVER_PORT/WS_PATH
  register ArduinoOTA
  register touch interrupt

loop():
  handle OTA
  if WebSocket message received:
    decode PNG
    display on e-paper
    send ack { type: "ack" }
    enable touch interrupt
    enter deep sleep (RTC timer = SLEEP_MINUTES)

on touch interrupt:
  wake from sleep
  connect WiFi
  POST /api/touch { x, y, timestamp }
  connect WebSocket
  wait for PNG push
  display
  re-enable touch interrupt
  enter deep sleep
```

### Notas importantes

- El PNG se recibe como payload binario WebSocket (opcode `0x02`)
- `Inkplate.drawPngFromBuffer()` acepta buffer en memoria — no requiere SD card
- La batería se lee con `Inkplate.readBattery()` → enviar al servidor en cada conexión para mostrarlo en pantalla
- El RTC mantiene la hora durante el deep sleep — no necesita re-sync NTP en cada ciclo

---

## 7. UI / Screen Template

### Archivo: `src/screen/index.html`

Diseñado para renderizar a **1024 × 758 px** en Puppeteer. Estilo minimalista pensado para escala de grises de e-paper.

### Layout

```
┌─────────────────────────────────────────────────────────┐  ← 758px alto
│  JUE 12 MARZO 2026          FridgeBoard     🔋 87%      │  ← status bar (48px)
├────────────────────────────┬────────────────────────────┤
│                            │  HOY — COMIDAS             │
│  CALENDARIO SEMANAL        │  ┌──────────────────────┐  │
│                            │  │ 🌅 Avena con fruta   │  │
│  LUN  ████████             │  │ 🌞 Pasta al pesto    │  │
│  MAR  ██  ◀ hoy            │  │ 🌙 Salmón + ensalada │  │
│  MIÉ  ████                 │  └──────────────────────┘  │
│  JUE  ██████               ├────────────────────────────┤
│  VIE  ███                  │  PRÓXIMOS EVENTOS          │
│  SÁB  —                    │  › 15:00 Call con cliente  │
│  DOM  ██                   │  › Mañana: Deploy v2       │
│                            │                            │
│  ◀ sem anterior  sem sig ▶  │                            │
└────────────────────────────┴────────────────────────────┘
                                                            → 1024px ancho
```

### Datos inyectados (window.__DATA__)

```javascript
window.__DATA__ = {
  date: "2026-03-12",
  dayLabel: "Jueves 12 de Marzo",
  battery: 87,
  lastSync: "14:32",
  calendar: [
    {
      date: "2026-03-12",
      dayShort: "JUE",
      isToday: true,
      events: [
        { time: "15:00", title: "Call con cliente", allDay: false }
      ]
    }
    // ... lun–dom
  ],
  meals: {
    "2026-03-12": {
      breakfast: { title: "Avena con fruta", notes: "" },
      lunch:     { title: "Pasta al pesto",  notes: "" },
      dinner:    { title: "Salmón + ensalada", notes: "" }
    }
  },
  nextEvents: [
    { label: "15:00", title: "Call con cliente" },
    { label: "Mañana", title: "Deploy v2" }
  ]
}
```

### Consideraciones para e-paper

- Usar únicamente colores `#000000`, `#333333`, `#666666`, `#999999`, `#cccccc`, `#ffffff`
- Evitar degradados — Puppeteer los renderiza mal en escala de grises e-paper
- Fuente recomendada: `Inter` o `system-ui` — sans-serif, alta legibilidad
- Tamaños mínimos de texto: 14px secundario, 18px principal
- Evitar `border-radius` excesivo — aliasing de e-paper puede verse brusco

---

## 8. Google Calendar Integration

### Setup requerido

1. Crear proyecto en [Google Cloud Console](https://console.cloud.google.com)
2. Habilitar **Google Calendar API**
3. Crear credenciales OAuth 2.0 → tipo "Desktop App"
4. Descargar `credentials.json` → colocar en `data/`
5. En primer arranque: abrir `http://localhost:3000/auth` → completar OAuth flow
6. Refresh token guardado en `data/tokens.json` — no requiere re-autenticación

### Límites y caché

- Quota gratuita: 1,000,000 req/día
- Consumo estimado: ~96 req/día (ciclo 15min)
- Caché en memoria: TTL 10 minutos (configurable)
- Re-fetch forzado en: push manual, toque en zona de calendario

---

## 9. Meal Planner

### Schema SQLite

```sql
CREATE TABLE IF NOT EXISTS meals (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,           -- 'YYYY-MM-DD'
  slot        TEXT NOT NULL,           -- 'breakfast' | 'lunch' | 'dinner'
  title       TEXT NOT NULL,
  notes       TEXT DEFAULT '',
  updated_at  TEXT DEFAULT (datetime('now')),
  UNIQUE(date, slot) ON CONFLICT REPLACE
);
```

### Slots

| slot | label ES | Emoji |
|---|---|---|
| `breakfast` | Desayuno | 🌅 |
| `lunch` | Comida | 🌞 |
| `dinner` | Cena | 🌙 |

### Web UI (public/index.html)

- Single page, mobile-first, sin frameworks
- Selector de semana → grid lun–dom × 3 slots
- Tap en slot → input inline → guardar → trigger `/api/refresh`
- Accesible en `http://<server-ip>:3000` desde cualquier browser en la misma red

---

## 10. Fases de Implementación

### Fase 1 — Scaffold del Backend

**Archivos:** `package.json`, `src/index.js`, `src/server.js`, `src/renderer.js`, `src/screen/index.html`

- [ ] Init proyecto Node.js, instalar dependencias
- [ ] Express server en `SERVER_PORT`
- [ ] `GET /screen.png` — renderiza template con Puppeteer y sirve el PNG
- [ ] `GET /screen/preview` — abre en browser para desarrollo
- [ ] Validar render correcto a 1024×758

**Dependencias:**
```json
{
  "express": "^4.18.0",
  "puppeteer": "^21.0.0",
  "ws": "^8.14.0",
  "better-sqlite3": "^9.0.0",
  "googleapis": "^140.0.0",
  "dotenv": "^16.0.0"
}
```

**Criterio de éxito:** `curl http://localhost:3000/screen.png` retorna un PNG válido de 1024×758.

---

### Fase 2 — Google Calendar

**Archivos:** `src/calendar.js`, `.env`, `data/`

- [ ] OAuth2 flow en `GET /auth` + callback en `GET /auth/callback`
- [ ] `getEventsForWeeks()` → array de eventos formateados
- [ ] Caché en memoria con TTL
- [ ] Inyección en `window.__DATA__.calendar`

**Criterio de éxito:** `/screen/preview` muestra eventos reales del calendario.

---

### Fase 3 — Meal Planner

**Archivos:** `src/meals.js`, `public/index.html`

- [ ] Init SQLite con schema
- [ ] `GET /api/meals?week=YYYY-Www`
- [ ] `POST /api/meals` — upsert
- [ ] `DELETE /api/meals/:id`
- [ ] Web UI móvil para edición
- [ ] Inyección en `window.__DATA__.meals`

**Criterio de éxito:** Editar comida en Web UI → aparece en `/screen/preview`.

---

### Fase 4 — WebSocket Push

**Archivos:** `src/server.js` (ampliar)

- [ ] WebSocket server en mismo puerto (HTTP upgrade)
- [ ] Push PNG binario a todos los clientes conectados tras cada render
- [ ] Push inmediato al reconectar
- [ ] `POST /api/refresh` — trigger manual

**Criterio de éxito:** Cliente WebSocket de prueba recibe PNG binario correcto.

---

### Fase 5 — Touch Handler

**Archivos:** `src/server.js`, `src/touchZones.js`

- [ ] `POST /api/touch` — recibe `{ x, y, timestamp }`
- [ ] Mapeo coordenadas → acción via `touchZones.js`
- [ ] Acciones: `prevWeek`, `nextWeek`, `showDay`, `editMeal`, `cycleFrontlight`
- [ ] Cada acción dispara re-render + push

**Mapa de zonas (1024×758):**

```javascript
// src/touchZones.js
const TOUCH_ZONES = [
  { name: "prev_week",  x: [0, 60],    y: [0, 80],    action: "prevWeek" },
  { name: "next_week",  x: [964, 1024],y: [0, 80],    action: "nextWeek" },
  { name: "day_0",      x: [0, 560],   y: [48, 152],  action: "showDay", day: 0 },
  { name: "day_1",      x: [0, 560],   y: [152, 256], action: "showDay", day: 1 },
  { name: "day_2",      x: [0, 560],   y: [256, 360], action: "showDay", day: 2 },
  { name: "day_3",      x: [0, 560],   y: [360, 464], action: "showDay", day: 3 },
  { name: "day_4",      x: [0, 560],   y: [464, 568], action: "showDay", day: 4 },
  { name: "day_5",      x: [0, 560],   y: [568, 662], action: "showDay", day: 5 },
  { name: "day_6",      x: [0, 560],   y: [662, 710], action: "showDay", day: 6 },
  { name: "breakfast",  x: [560, 1024],y: [48, 280],  action: "editMeal", slot: "breakfast" },
  { name: "lunch",      x: [560, 1024],y: [280, 510], action: "editMeal", slot: "lunch" },
  { name: "dinner",     x: [560, 1024],y: [510, 710], action: "editMeal", slot: "dinner" },
  { name: "frontlight", x: [0, 1024],  y: [710, 758], action: "cycleFrontlight" },
];

module.exports = TOUCH_ZONES;
```

**Criterio de éxito:** `POST /api/touch` con coordenadas de prueba retorna la acción correcta y pushea PNG actualizado.

---

### Fase 6 — Screen Template

**Archivos:** `src/screen/index.html`

- [ ] Layout HTML/CSS completo a 1024×758
- [ ] Status bar (fecha, batería, último sync)
- [ ] Panel izquierdo: grid semanal con barras de eventos
- [ ] Panel derecho: comidas de hoy + próximos eventos
- [ ] Navegación de semana (flechas ◀ ▶)
- [ ] Paleta estrictamente en escala de grises

**Criterio de éxito:** Visualmente correcto en `/screen/preview`, sin artefactos, legible a distancia.

---

### Fase 7 — Firmware Inkplate

**Archivos:** `firmware/fridgeboard/fridgeboard.ino`, `firmware/fridgeboard/config.h`

- [ ] WiFi connect con retry (máx 3 intentos, luego sleep y reintento)
- [ ] WebSocket client — recibe PNG binario, renderiza en e-paper
- [ ] Deep sleep con RTC timer (15min)
- [ ] Touch interrupt → wake → POST `/api/touch`
- [ ] Battery read → enviar en header o JSON al conectar
- [ ] OTA update support
- [ ] Reconexión con exponential backoff

**Criterio de éxito:** Dispositivo muestra pantalla correcta, responde al toque, y consume < 1mAh/hora en promedio.

---

## 11. Reglas para el Agente

> Estas reglas son **obligatorias**. No desviarse sin confirmación explícita del usuario.

### Código

1. **Node.js 20 LTS** — `async/await`, no callbacks.
2. **No TypeScript** — JS puro.
3. **No frameworks de frontend** — HTML/JS/CSS vanilla en Web UI y screen template.
4. **`better-sqlite3` siempre síncrono** — no wrappear en promesas.
5. **Un solo proceso** — `src/index.js` arranca todo.
6. **Puppeteer en modo `headless: 'new'`** (API moderna, no deprecada).
7. **WebSocket y HTTP en el mismo puerto** — usar `server.on('upgrade', ...)`.

### Arquitectura

8. **No mover lógica al firmware** — si puede hacerse en backend, va en backend.
9. **Screen template recibe datos via `window.__DATA__`** — no hacer fetch desde el HTML.
10. **Caché del PNG en memoria** — no escribir a disco en cada render. Solo `/tmp/screen.png` para inspección.
11. **Touch zones en `src/touchZones.js`** — separado, exportado como array.

### Archivos sensibles — agregar a `.gitignore`

```
.env
data/tokens.json
data/meals.db
```

### Implementación por fases

12. **Seguir el orden de fases** de la Sección 10. No saltar a firmware antes de tener backend funcional.
13. **Cada fase termina con criterio de éxito cumplido** antes de avanzar.
14. **Al finalizar cada fase, reportar** endpoints operativos y pendientes.

### Estilo de código

15. **Comentarios en inglés.**
16. **Nombres de variables en inglés** — `meals`, `events`, `renderScreen`, etc.
17. **Logs con prefijo de módulo** — `[renderer]`, `[calendar]`, `[ws]`, `[meals]`.

---

*Última actualización: Marzo 2026 — Alessandro / BitFarm*
