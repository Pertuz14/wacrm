# RUMBO.md · cambios locales de Rumbo a la U en wacrm

Este repositorio es una copia (`Pertuz14/wacrm`) del proyecto de código abierto de ArnasDon. Gabriel permitió **cambios mínimos**, solo donde la API pública no alcanza. Cada uno está aquí, con su porqué, para poder traer actualizaciones del original sin conflictos: al unir, conserve estos cambios y vuelva a correr sus pruebas (`npx vitest run src/lib/rumbo`).

Los archivos **propios** (no existen en el original, no chocan nunca) están en `src/lib/rumbo/` y `src/app/api/v1/rumbo/`. Los cambios **dentro** de archivos del original están marcados con un comentario `Rumbo (RUMBO.md)`.

> Cambios anteriores a este archivo (avisos de pago con ✅, pipelines por programa, origen de clientes, CAPI…) están en el historial de git y en la wiki del cerebro (`Rumbo/Wiki/Canales/`). Desde el 17-nov-2026 todo cambio nuevo se anota aquí.

## Cierre por WhatsApp (17-nov-2026, rama `rumbo/cierre-whatsapp`)

Manual completo: `web/simadi/docs/cierre-whatsapp.md` (en el repositorio de la plataforma).

### 1. El bot pone el enlace de pago privado en su respuesta
- **Por qué no alcanza la API:** el enlace tiene que ir en el MISMO mensaje que escribe el bot, antes de enviarse. Ni la API ni los webhooks salientes permiten cambiar una respuesta del bot.
- **Qué hace:** si la respuesta trae `{{ENLACE_PAGO}}` (y `{{ENLACE_PAGO_VENCE}}`) y una línea `[[PEDIDO|programa=…|producto=…|plan=…|area=…]]`, se pide el enlace a la plataforma (`POST {RUMBO_PLATFORM_URL}/api/crm/checkout`, con `Authorization: Bearer RUMBO_CHECKOUT_SECRET`) y se pone en el texto. Si la plataforma no responde o falta el secreto, la línea del enlace cambia por «En un momento le envío el enlace para el pago 🙏» y avisa a Telegram. El monto **no** viaja: la plataforma lo calcula con sus precios.
- **Además:** `[[ENVIAR:clave]]` pide a la plataforma que mande un corto o un audio fijo (`POST …/api/crm/medio`) después de la respuesta. La plataforma decide (lleva el tope de 1 nota de voz por conversación).
- **Archivos:** nuevo `src/lib/rumbo/checkout-link.ts` (+ prueba). En `src/lib/ai/auto-reply.ts`: 1 import, `parts` pasa por `withCheckoutLink(…)` y, después de enviar, `sendRequestedMedia(…)` (marcados).
- **Variables nuevas del CRM:** `RUMBO_CHECKOUT_SECRET` (el mismo valor que `CHECKOUT_SECRETO` de la plataforma, 32 caracteres o más). Usa la que ya existía `RUMBO_PLATFORM_URL`.

### 2. El comprobante del checkout termina en el mismo aviso de Telegram
- **Por qué no alcanza la API:** el aviso «💰 Pago por verificar» con ✅ Habilitar acceso solo se creaba al detectar el REGISTRO en el chat, y buscaba la captura en el chat. No había forma de crearlo desde afuera con una imagen.
- **Qué hace:** ruta propia `POST /api/v1/rumbo/checkout` (alcance `sales:write`, la clave que la plataforma ya usa). `payment_submitted` llama a `alertPaymentToVerify` con la captura y mueve la tarjeta a «Pago por verificar» con `syncDealForTurn` (la misma lógica del bot, sin duplicarla). `kind: 'cuota'` manda un texto y la captura sin ✅ (no es una venta nueva). `checkout_abandoned` manda un aviso discreto a Telegram.
- **Archivos:** nuevo `src/app/api/v1/rumbo/checkout/route.ts`. En `src/lib/ai/bot-alerts.ts`: `alertPaymentToVerify` acepta un 4.º parámetro opcional `receipt` y devuelve el id del aviso (antes `void`); sin `receipt` hace exactamente lo de siempre.

### 3. Notas de voz nativas e Instagram por la API
- **Por qué no alcanza la API:** `POST /api/v1/messages` mandaba el audio sin la marca `voice: true` de la Cloud API (sale como archivo, no como nota de voz verde), y solo aceptaba un teléfono (`to`), así que no llegaba a una conversación de Instagram.
- **Qué hace:** el cuerpo acepta `voice: true` (solo en `type: 'audio'`) y `conversation_id` (una conversación de la cuenta) en lugar de `to`.
- **Archivos:** `src/app/api/v1/messages/route.ts` (lee `conversation_id` y `voice`), `src/lib/whatsapp/send-message.ts` (campo `voice` en `SendMessageParams` y lo pasa a `sendMediaMessage`), `src/lib/whatsapp/meta-api.ts` (`audio.voice = true` si se pide). Nuevo `src/lib/rumbo/conversation.ts` (busca la conversación por id y cuenta) y `src/lib/rumbo/voice-note.test.ts`.

### 4. «No contactar» (17-nov-2026)
- **Por qué:** cuando la persona dice que no («mejor no», «no me escriban»), nada automático debe volver a escribirle. La plataforma
  ya lee las etiquetas del contacto por la API, pero el bot no tenía cómo poner una etiqueta libre (sus `[[ETIQUETA:…]]` solo mueven etapas).
- **Qué hace:** si la respuesta del bot trae `[[NO_CONTACTAR]]`, el contacto recibe la etiqueta «No contactar» (se crea si no existe).
  La plataforma no le manda rescates ni diagnósticos. Gabriel la puede poner o quitar a mano.
- **Archivos:** nuevo `src/lib/rumbo/after-reply.ts` (+ prueba); en `auto-reply.ts` la llamada de después de la respuesta pasa a
  `rumboAfterReply(…)` (hace lo de los medios y esto).

### 5. Instagram: la publicación del anuncio (18-nov-2026, archivos propios de Rumbo, no del original)
- **Qué pasaba:** quien escribe desde un anuncio de Instagram manda primero la publicación del anuncio (un adjunto de
  `lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=…` de un tipo que el CRM no conocía) y después la pregunta del anuncio.
  En el chat salía el enlace largo, el bot creía que era una imagen que no podía ver, y Meta a veces no manda el
  `referral` del anuncio: esas personas quedaban como «Instagram» y el bot no sabía de qué producto venían.
- **Qué hace:** `webhook-parse.ts` escribe «[Compartió una publicación de Instagram]» (sin el enlace temporal) y guarda
  el id de la publicación; `leads/source.ts` guarda esa publicación en `lead_sources.source_url` (también en la llegada
  con `referral`, aunque llegue en el mensaje siguiente) y, si alguien llega con la misma publicación sin `referral`,
  toma el anuncio de una llegada anterior. El bot recibe el contexto del anuncio como siempre (`ad-context.ts`, que
  ahora también explica la publicación compartida). Sin migración.

### 6. Burbujas con enlaces largos en la tablet (20-nov-2026, archivo del original)
- **Qué pasaba:** en la tablet (con la ficha del contacto abierta) los mensajes con el enlace de pago salían cortados a la
  izquierda y con barra de desplazamiento: el enlace es una sola «palabra» larga y ensanchaba la burbuja por encima de
  su 75 %.
- **Qué hace:** la burbuja lleva `min-w-0 max-w-full`, así el enlace se parte dentro de ella.
- **Archivo:** `src/components/inbox/message-bubble.tsx` (una clase, marcada).

### 7. Negrita, cursiva y tachado como en WhatsApp (20-nov-2026)
- **Qué pasaba:** los mensajes del bot traen el formato de WhatsApp (`*negrita*`, `_cursiva_`, `~tachado~`). En el
  teléfono del cliente se ven bien, pero en la bandeja del CRM salían los asteriscos tal cual («*Resumen de su compra*»).
- **Qué hace:** la bandeja muestra el formato con las mismas reglas de WhatsApp (una marca por línea, junto a un espacio o
  a la puntuación) y nunca toca los enlaces (el enlace de pago puede tener `_` o `~`).
- **Archivos:** nuevo `src/lib/rumbo/whatsapp-format.tsx` (+ prueba). En `src/lib/inbox/linkify-text.tsx`: 1 import y el
  texto pasa por `nodosWhatsApp(text)` (marcado).

### 8. Instagram sin asteriscos (20-nov-2026)
- **Qué pasaba:** Instagram no muestra negritas y el bot no siempre quitaba los asteriscos que pide la nota de
  Instagram: llegaban tal cual («*Arquitectura* e *Ingeniería*»).
- **Qué hace:** antes de enviar un texto por Instagram (bot, bandeja y automatizaciones) se quitan las marcas de
  WhatsApp con las mismas reglas del cambio 7; los enlaces no se tocan. En la base queda el mensaje con su formato.
- **Archivos:** `textoSinFormato` en `src/lib/rumbo/whatsapp-format.tsx` (+ prueba). En `src/lib/instagram/send.ts`:
  1 import y el texto pasa por `textoSinFormato` (marcado).

### 9. Subir el texto del bot desde un archivo, con historial (22-nov-2026)
- **Por qué:** el contexto del bot (unos 120 000 caracteres) se pegaba a mano en Agentes › Contexto del negocio y en la nota
  de Instagram, sin forma de volver a la versión anterior si algo salía mal. Gabriel pidió poder subir el archivo y volver atrás.
- **Qué hace:** debajo de esos dos campos, «Subir archivo» lee el .txt en el navegador, revisa que sea el de ese canal
  (el de WhatsApp lleva `<base_conocimiento>`; la nota de Instagram no) y lo pone en el campo; se aplica con el «Guardar» de
  siempre (misma ruta y permisos del original). «Versiones anteriores» lista las últimas 30 de cada canal, con «Descargar» y
  «Usar esta». Las versiones las guarda un disparador en la base al cambiar el texto, venga de la pantalla, de la API o de
  una actualización directa (Claude sube los cambios del bot así).
- **Archivos propios:** `src/lib/rumbo/bot-text.ts` (+ prueba), `src/components/rumbo/bot-text-tools.tsx`,
  `src/app/api/rumbo/bot-versions/route.ts` (solo lectura, sesión y cuenta de quien pregunta).
  En `src/components/settings/ai-config.tsx` e `instagram-config.tsx`: 1 import y 1 línea cada uno (marcados).
- **Migración:** `supabase/migrations/076_rumbo_bot_versions.sql` (tabla `rumbo_bot_versions` con RLS de solo lectura para
  miembros, función y disparadores `rumbo_*`, y `redeem_invitation` de la 075 con la tabla nueva en su lista). Aplicada el 22-nov.
  Al traer cambios del original que redefinan `redeem_invitation`, conservar las líneas de `capi_events` y `rumbo_bot_versions`.

### 10. El campo del texto del bot, plegable (22-nov-2026)
- **Qué pasaba:** el campo del original crece con todo su contenido (`field-sizing-content`) y el texto del bot pasa de
  120 000 caracteres: para llegar a los ajustes de abajo había que recorrerlo entero.
- **Qué hace:** con más de 600 caracteres, el campo sale plegado: un resumen (cuántos caracteres y cómo empieza) con
  «Ver y editar»; abierto, el texto se desplaza dentro de una caja de 60 % de la pantalla y se puede volver a ocultar.
  Un texto corto o vacío se ve como siempre. Mismos datos y mismo «Guardar».
- **Archivos:** nuevo `src/components/rumbo/bot-text-box.tsx` (incluye las herramientas del cambio 9). En
  `ai-config.tsx` el `<Textarea id="ai-prompt">` pasa a `<BotTextBox>` (y se quitó su import, que quedó sin uso); en
  `instagram-config.tsx` el `<Textarea>` de la nota de la IA pasa a `<BotTextBox>` (marcados). Al traer cambios del
  original en esas dos pantallas, conservar `<BotTextBox>` en lugar del `<Textarea>`.

### 11. La estrellita (borrador con IA) y el enlace que el bot olvidó (22-nov-2026)
- **Qué pasaba:** (1) la estrellita ✨ daba «OpenAI-compatible provider API error (400)» cuando lo último del chat era
  nuestro (del bot o de un agente): el historial terminaba en un turno del asistente y los modelos Claude no lo aceptan.
  (2) Aunque funcionara, el borrador nunca creaba el enlace de pago (solo lo hacía el bot automático). (3) En Instagram el
  bot respondió «Le preparo su enlace…» con la línea `[[PEDIDO|…]]` pero sin `{{ENLACE_PAGO}}`, y el enlace no se creó.
- **Qué hace:** (1) si el historial termina en un mensaje nuestro, el borrador agrega una nota interna para que la IA siga
  donde quedó (`transcriptForDraft`); (2) el borrador pasa por el mismo `withCheckoutLink` que el bot (`draftWithLink`):
  si trae el enlace, se crea en la plataforma y llega listo al compositor; (3) red de seguridad en `withCheckoutLink`
  (`ensureLinkSlot`): una respuesta con pedido y sin el espacio del enlace recibe al final un mensaje con el enlace.
- **Archivos:** nuevo `src/lib/rumbo/borrador.ts` (+ prueba); `src/lib/rumbo/checkout-link.ts` (+ prueba). En
  `src/app/api/ai/draft/route.ts` (del original): 1 import y 2 líneas marcadas (el historial y el texto del borrador).
  Al traer cambios del original en esa ruta, conservar `transcriptForDraft(messages)` y `draftWithLink(...)`.

### 12. Instagram: un mensaje largo ya no aparece dos veces en la bandeja (22-nov-2026)
- **Qué pasaba:** Instagram acepta hasta 1000 caracteres; un mensaje más largo sale en varias partes y la fila guarda solo
  el id de la última. Los ecos de las partes anteriores no se reconocían y la bandeja los mostraba como mensajes nuevos
  (el enlace de pago de una clienta apareció dos veces, una sin negritas). La clienta siempre lo recibió una sola vez.
- **Qué hace:** antes de guardar un eco, se mira si es una de las partes (partidas igual que al enviar, sin las marcas de
  WhatsApp) de un mensaje nuestro de los últimos 3 minutos en esa conversación; si lo es, no se guarda. Un mensaje
  escrito desde la app de Instagram nunca se esconde: solo cuentan las partes exactas de un mensaje que se partió.
- **Archivos:** nuevo `src/lib/rumbo/instagram-echo.ts` (+ prueba). En `src/app/api/instagram/webhook/route.ts`: 1 import
  y 1 línea en el bloque del eco (marcado).

### 13. El enlace de pago lleva el colegio aliado (23-nov-2026, archivo propio)
- **Por qué:** desde el 23-nov, en el plan A la familia que llega con el enlace de un colegio paga 10 % menos. El enlace de pago lo calcula la plataforma, que no ve el chat; el código del colegio viaja invisible en los primeros mensajes de la persona.
- **Qué hace:** al crear el enlace de pago, `withCheckoutLink` lee ese código con `conversationSchoolRef` (ya existía en `src/lib/leads/school-ref.ts`) y lo manda como `colegio`. La plataforma lo valida, cobra con el 10 % y atribuye la venta al colegio. Si no hay código, se manda lo mismo de siempre.
- **Archivos:** `src/lib/rumbo/checkout-link.ts` (+ prueba en `checkout-link.test.ts`). Sin migración.

### 14. Stickers de Instagram marcados como «[Sticker]» (25-nov-2026)
- **Qué pasaba:** un sticker de Instagram llegaba al bot como «el cliente envió una imagen» y, después del enlace de pago,
  el bot lo tomó por un comprobante (pidió el registro y salió el aviso «Pago por verificar» en Telegram).
- **Qué hace:** si Meta marca el adjunto como sticker o GIF (`type` `sticker` o `animated_image`, o `payload.sticker_id`),
  el mensaje lleva el texto «[Sticker]»: lo ve la bandeja y lo ve el bot, que tiene la regla de no tratarlo como pago.
  Sigue siendo una imagen en la bandeja. El arreglo de fondo está en el prompt (después del enlace, una imagen no es un pago).
- **Archivos:** nuevo `src/lib/rumbo/instagram-sticker.ts` (+ prueba). En `src/lib/instagram/webhook-parse.ts`: 1 import y
  1 línea (la etiqueta del adjunto, marcada).

### 15. Dos mensajes en el mismo segundo: el bot responde una sola vez (25-nov-2026)
- **Qué pasaba:** WhatsApp marca la hora al segundo. Cuando alguien manda dos mensajes a la vez (23-nov: «Hola, quiero
  información…» y el enlace de un reel), las dos filas quedan con la misma hora; ninguna veía a la otra como «más nueva»
  y el bot mandó dos veces la misma respuesta.
- **Qué hace:** entre mensajes del mismo segundo responde solo el de id mayor, que ve todos en el historial.
- **Archivos:** nuevo `src/lib/rumbo/mensajes-juntos.ts` (+ prueba en `mensajes-juntos.test.ts`). En
  `src/lib/ai/auto-reply.ts` (del original): 1 import y, en `hasNewerDispatchingInbound`, se lee también el `id` y hay
  1 línea marcada. Al traer cambios del original en ese archivo, conservarlas.

### 16. Mensaje automático por comentario: una vez por persona (25-nov-2026)
- **Qué pasaba:** el mensaje automático se reclamaba por comentario; una persona que comentó dos publicaciones con 6 minutos
  de diferencia (24-nov), mientras ya conversaba con el bot, lo recibió dos veces.
- **Qué hace:** después de reclamar el comentario, no se manda el mensaje si esa persona ya recibió uno en las últimas 24 horas
  (por otro comentario) o si nos escribió por DM en las últimas 24 horas. Ante cualquier error, se manda como antes.
- **Archivos:** nuevo `src/lib/rumbo/comentario-dm.ts` (prueba en `mensajes-juntos.test.ts`). En
  `src/app/api/instagram/webhook/route.ts`: 1 import y 1 línea en `handleComment` (marcada).

### 17. Respaldo: el usuario de solo lectura también lee las tareas y la lista de archivos (30-nov-2026, solo base)
- **Qué cambió:** con el «sí» de Gabriel, al usuario `respaldo_lectura` (el del respaldo diario de la PC) se le dio
  **solo lectura** a `cron.job` y a `storage.buckets`/`storage.objects`. Sigue sin poder escribir nada (comprobado).
- **Para qué:** `pg_dump --schema=public` no trae las 3 tareas programadas, el disparador `on_auth_user_created` ni los
  archivos; sin eso, un CRM restaurado quedaba a medias. El respaldo los guarda cifrados (los archivos: los de
  automatizaciones y los de los chats de los últimos 30 días). El código del CRM no se tocó.
- **SQL y manual:** `web/simadi/docs/respaldo.md` (paso 2 de «Primera vez»); restauración: `npm run restaurar:base`.

### 18. La cola y la mediana dicen la verdad: «No necesita respuesta» (1-dic-2026, rama `rumbo/cola-y-prueba-bot`)
- **Qué pasaba:** un chat contaba como «esperando» mientras lo último fuera del cliente: un «gracias» o un sticker lo
  dejaba en la cola y en «el que más espera» para siempre. La mediana humana unía cada mensaje del cliente con la siguiente
  respuesta de una persona, llegara cuando llegara (días después de que el bot ya había contestado), y contaba como
  «respuesta humana» los ~150 mensajes al mes que la plataforma manda por la API (video, rescates, audios, avisos), que se
  guardan como `sender_type 'agent'`. Con eso la mediana de 7 días decía 2,3 min (con casos de 90 h) y la honesta es 6,3 min.
- **Qué hace:**
  - Botón **«No necesita respuesta»** en el encabezado del chat abierto, solo cuando el chat espera, con «Deshacer» 8 s.
    Pone `conversations.atendido_hasta` en el último mensaje del cliente que se ve; un mensaje nuevo lo devuelve a la
    cola solo. No borra ni oculta nada. Quién marcó se ve en el mismo lugar («Atendido por …»: el CRM no tiene historial de
    eventos del chat). Rol mínimo: agente (la RLS de siempre de `conversations`, solo su cuenta).
  - «Esperando» = no cerrada, con mensaje del cliente, ese mensaje no marcado y sin respuesta posterior: en
    `isAwaitingReply` (filtro «Esperan respuesta» y «Ventanas por cerrar» del inbox) y en `dashboard_overview` (cola, el que
    más espera, fuera de la meta y ventanas por cerrar).
  - Las dos medianas cuentan cada pregunta del cliente para quien la atendió PRIMERO (bot o persona), si fue dentro de
    24 h; no cuentan las marcadas, ni los mensajes automáticos de la plataforma, ni los de flujos y automatizaciones
    (`sender_type 'bot'` sin IA). Las difusiones no crean mensajes en el chat.
  - Cada envío por `/api/v1/messages` queda anotado en `rumbo_mensajes_automaticos` (la mediana lo salta).
- **Archivos propios:** `src/lib/rumbo/atendido.ts`, `mensajes-automaticos.ts`, `src/components/rumbo/no-necesita-respuesta.tsx`
  (+ pruebas `atendido.test.ts`, `abandono.test.ts` y `cola-sql.test.ts`, que corre la migración en un PostgreSQL de
  verdad si existe `RUMBO_PG_BIN`).
- **En archivos del original (marcados):** `src/lib/inbox/inbox-filters.ts` (`isAwaitingReply` llama a `esperaRespuesta`),
  `src/types/index.ts` (3 campos de `Conversation`), `src/components/inbox/message-thread.tsx` (1 import y el botón antes
  del menú de estado), `src/app/api/v1/messages/route.ts` (1 import y 1 línea después del envío), `messages/*.json`
  (namespace `Rumbo.atendido`, en los 4 idiomas).
- **Migración:** `supabase/migrations/077_rumbo_cola_honesta.sql`: columnas `atendido_hasta`, `atendido_por`, `atendido_el`
  con su candado (`rumbo_guard_atendido`: la marca nunca pasa del último mensaje del cliente y quién/cuándo los pone la
  base), tabla `rumbo_mensajes_automaticos` (RLS sin políticas: solo el servidor; carga los últimos 90 días por la hora
  exacta de los envíos de la API), funciones `rumbo_espera_respuesta` y `rumbo_turnos` (sin permiso para la app) y
  `dashboard_overview` redefinida (idéntica a la de 069 salvo las líneas «Rumbo (RUMBO.md)»). **Al traer cambios del
  original que redefinan `dashboard_overview`, conservar esas líneas.** Orden al publicar: primero la migración, después
  el código (si el código va antes, el botón avisa que no pudo guardar y nada más se rompe).

### 19. El abandono del enlace ya no avisa uno por uno (1-dic-2026)
- **Por qué:** el «Mapa de avisos» (ruta de mejoras, 30-nov) junta los abandonos del enlace en el cierre del día de la
  plataforma (paquete 5). Sin variable nueva en el CRM: decide la plataforma.
- **Qué hace:** el evento `checkout_abandoned` de `/api/v1/rumbo/checkout` manda su Telegram solo si `avisar` es `true` o
  falta (hoy la plataforma no lo manda: todo sigue igual). Con `avisar: false` responde `{ notified: false }` sin Telegram.
  El rescate lo programa la plataforma y no cambia. La plataforma pondrá `false` cuando su cierre del día esté encendido.
- **Archivos:** nuevo `src/lib/rumbo/abandono.ts` (+ prueba en `abandono.test.ts`); `src/app/api/v1/rumbo/checkout/route.ts` (propio).

### 20. La prueba del bot antes de cada subida (1-dic-2026)
- **Por qué:** que ninguna versión del bot llegue a los clientes con un precio, un trato o una frase prohibida mal.
  El área de prueba del original (`/api/ai/playground`) pide la sesión de un usuario; la PC necesita una ruta con clave.
- **Qué hace:** `GET/POST /api/v1/rumbo/prueba-bot` (permiso propio `rumbo:prueba-bot`). El GET da las huellas por sección
  del texto que está en el CRM (nunca el texto), la nota de Instagram, el modelo y los precios de la pestaña Precios. El
  POST responde hasta 4 casos con `generateReply`, con la misma configuración del bot real (modelo, clave, base, tasa y
  precios del día, nota de Instagram, contexto del anuncio) y el texto CANDIDATO. No manda mensajes, no lee
  conversaciones, no escribe en la base (la tasa se lee sin refrescar y el uso no se registra) y no deja el texto ni las
  respuestas en los registros. Límites: tamaños, 8 pedidos por minuto y 40 al día por clave (el del día cuenta solo los que llaman a la IA). El uso trae los tokens
  leídos de la caché y el costo de OpenRouter (`AiUsage` con 3 campos opcionales).
- **Archivos propios:** `src/app/api/v1/rumbo/prueba-bot/route.ts`, `src/lib/rumbo/prueba-bot.ts`, `src/lib/rumbo/uso-ia.ts`
  (+ `prueba-bot.test.ts`: 401/403, límites, nada escrito, nada en los registros, la inyección como mensaje del cliente).
- **En archivos del original (marcados):** `src/lib/api-keys/scopes.ts` (el permiso y su descripción),
  `src/lib/ai/types.ts` (campos opcionales de `AiUsage`), `src/lib/ai/providers/openai-compatible.ts` (1 import y el uso
  pasa por `conDetalleDeCache`).
- **Cómo se usa:** `crm/Comportamiento AI/PRUEBAS.md` (`probar-bot.mjs`). La clave la crea Gabriel en Configuración › Claves de API con
  SOLO el permiso `rumbo:prueba-bot` y la guarda en `crm/Comportamiento AI/claves_prueba_bot.txt`.

### 21. Dependencias con fallos que reportó Hostinger (1-dic-2026, solo package.json)
- **Qué reportó** (escaneo de dependencias del sitio del CRM): `cross-spawn` 7.0.6 (crítica: inyección de comandos solo en
  Windows) y `flatted` 3.4.2 (alta: un texto malicioso tumba el proceso). Las dos llegan solo por `eslint` (herramienta de
  desarrollo: no se usan al atender clientes) y Hostinger no podía arreglarlas sola (no son directas).
- **Qué se hizo:** `overrides` en `package.json` con `cross-spawn ^7.1.2` y `flatted ^3.5.0` (las versiones corregidas,
  compatibles). `npm audit` queda en 0. Al traer cambios del original, conservar esas 2 líneas hasta que el original suba
  esas versiones por su cuenta.
- **4-dic-2026:** Hostinger marcó `minimatch` 11.0.9 (GHSA-3924-r96c-gp9w, baja: un `__proto__` en las opciones
  envenena la caché de patrones). Llega solo por `typescript-eslint` (desarrollo). El override que ya existía pasa a
  `"minimatch@>=7.0.0 <11.0.10": "^11.0.10"` (los `minimatch` 3 de eslint no se tocan). `npm audit` en 0.
- **9-dic-2026:** Hostinger marcó `js-yaml` 4.3.2 (GHSA-2xrw-5p2q-h55j, alta: un YAML con alias repetidos en claves
  agota la memoria). Llega solo por `@eslint/eslintrc` (desarrollo; el CRM no lee YAML de afuera). El override
  `js-yaml` pasa de `^4.3.2` a `^4.3.3`. `npm audit` en 0.
- **26-dic-2026:** Hostinger marcó `es-toolkit` 1.47.0 (GHSA-mc5p-3gj7-h877, alta: `template` de `compat` puede ejecutar
  código si alguien de afuera controla sus opciones). Llega solo por `recharts` (las gráficas), que no usa `template`.
  Sí usa `omit`, afectada por otro de sus avisos (GHSA-hmqc-2jxx-4392, media), que solo sirve si alguien de afuera elige las claves. Override `"es-toolkit": "^1.53.1"` (queda en 1.54.0). También `next-intl` 4.17.3 → 4.17.5 (3 avisos medios del
  proxy) y `flatted` → 3.6.1 (solo por eslint; el fallo es de su versión en Go). `npm audit` no ve todos: la lista completa
  es la de Hostinger. `npm audit` en 0.

### 22. La pieza del anuncio en el origen del contacto (4-dic-2026, migración 078)
- **Por qué:** Gabriel quiere saber qué pieza de cada anuncio trae a cada persona. Los anuncios de Meta que llevan a la
  web traen `?utm_content=<pieza>` (p. ej. `prope-reel`, `simadi-carrusel`, `plataforma-reel`); la web la guarda con el
  código de visita (cifrada, 30 días), pero el CRM solo anotaba «Anuncio de Meta».
- **Qué hace:** al recibir un mensaje con el código de visita y la marca «(vi la web por un anuncio)», el CRM pide la
  pieza a la plataforma (`POST …/api/crm/meta-visita`, el mismo de la API de conversiones, espera 2 s como mucho) y la
  guarda en `lead_sources.ad_piece`; la nota del contacto termina en «· pieza prope-reel» y el informe de origen
  (`/api/v1/reports/lead-sources`) trae `ad_piece` en cada llegada. Sin pieza, sin secreto o si la plataforma no
  responde, todo queda como antes. La columna tiene un candado de formato (`^[a-z0-9-]{2,40}$`).
- **Archivos:** `src/lib/meta/visit-data.ts` (archivo propio: `fetchVisitPiece` + `visit-data.test.ts`);
  `src/lib/leads/source.ts` (propio de Rumbo, marcado: `originNote` con la pieza y `recordLeadSource` con un 3.er
  parámetro opcional para las pruebas); `src/lib/leads/report.ts` (campo `ad_piece`);
  `supabase/migrations/078_rumbo_pieza_anuncio.sql`.

### 23. «Enviado a Meta» en el informe de origen (8-dic-2026, sin migración)
- **Por qué:** Gabriel quiere ver en el informe del lunes qué contactos ya se le reportaron a Meta por la API de
  conversiones (y con qué compra), para cruzarlo con lo que muestra el Administrador de anuncios.
- **Qué hace:** `/api/v1/reports/lead-sources` trae en cada contacto `meta: { sent, purchase_usd }`: los eventos que
  ya salieron (`capi_events` con `status = 'sent'` y fuera del modo de prueba), en el orden en que salieron, y la suma
  de sus `Purchase`. Solo lectura. Si la tabla no se puede leer, el informe sale igual (sin ese dato) y queda un aviso
  en el registro.
- **Archivos:** `src/lib/leads/report.ts` (marcado «Rumbo (cambio 23)»). Lo usa `crm/reportes/origen-clientes.mjs`
  (fuera del CRM): columna «Enviado a Meta» en la hoja de llegadas y el total en la nota del informe.

### 24. La vista previa del registro pide la clave (8-dic-2026, sin migración; auditoría a6 de la plataforma)
- **Por qué:** `POST {plataforma}/api/crm/vista-previa` (el resumen del aviso «Pago por verificar» de Telegram) era
  pública: cualquiera podía probar códigos de colegio y ver su nombre y la opción de su acuerdo.
- **Qué hace:** el CRM manda `Authorization: Bearer <RUMBO_CHECKOUT_SECRET>`, la misma clave que ya usa para el
  enlace de pago, los medios y la pieza del anuncio. La plataforma rechaza a quien no la trae. Sin clave, el aviso sale
  sin el resumen, como cuando la plataforma no responde.
- **Orden al publicar:** primero el CRM, después la plataforma (si fuera al revés, unos minutos de avisos sin resumen).
- **Archivos:** `src/lib/ai/payment-alerts.ts` (marcado «Rumbo (cambio 24)»).

### 25. El enlace de la segunda cuota desde el bot (8-dic-2026, sin migración)
- **Qué:** el bot escribe `[[SEGUNDO_PAGO|correo=…|programa=…]]` junto con `{{ENLACE_PAGO}}` cuando la persona quiere
  pagar su segunda cuota, en cualquier momento (antes de los recordatorios, el mismo día o ya vencida). El CRM pide
  `POST /api/crm/cuota` a la plataforma con el teléfono y la conversación del chat y el correo que dio la persona.
- **Dos llaves (las decide la plataforma, `lib/segunda-cuota.js`):** el chat tiene que estar comprobado (la compra se
  hizo desde este chat, o escribe desde el número que pagó la primera parte o el registrado en la venta) **y** el
  correo tiene que ser el de la venta. Con las dos, el enlace (el mismo de los recordatorios, válido al menos 3 días).
- **Si no:** la plataforma devuelve un texto (`texto`) que **reemplaza toda la respuesta del bot**: pide el correo, lo
  pregunta con el correo a medias («g•••50@gmail.com») si el chat es suyo pero el correo no coincide, o, si el chat no
  está comprobado, siempre la misma respuesta («el enlace de su segunda cuota está en su cuenta…»). Sin aviso a Gabriel:
  son casos esperados. Solo si la plataforma no responde: la línea del enlace pasa a «En un momento le envío el enlace
  para el pago 🙏» y llega el aviso por Telegram.
- **Red de seguridad:** con `[[SEGUNDO_PAGO…]]` y sin `{{ENLACE_PAGO}}`, el enlace va en un mensaje aparte al final
  (`LINK_BLOCK_CUOTA`), como en el cambio 11. Si en la misma respuesta hubiera `[[PEDIDO|…]]`, manda el pedido.
- **Orden al publicar:** primero la plataforma (la ruta `/api/crm/cuota`), después el CRM y al final el bot.
- **Archivos:** `src/lib/rumbo/checkout-link.ts` y su prueba.

### 26. La barra de arriba de la conversación no se amontona (9-dic-2026, sin migración)
- **Permiso:** Gabriel autorizó cambios de diseño del CRM para el lote del 8-dic («Ver cosas de diseño en teléfono y el
  CRM (autorizo cambios)»).
- **Qué:** en la tablet, con la lista y la ficha abiertas, el chat queda angosto y la barra de arriba se amontonaba:
  «Expired» tapado por el botón de recargar, «No reply needed» y el nombre del asignado en dos líneas, y el nombre del
  contacto desaparecía. Ahora la barra mide el ancho del **chat** (`@container`), no el de la pantalla: con poco
  espacio quedan solo los íconos (con su nombre al apuntar y para el lector de pantalla), el contador de la sesión se
  muestra entero o no se muestra, nada se parte en dos líneas y el nombre del contacto se recorta en vez de empujar.
- **Archivos (del original):** `src/components/inbox/message-thread.tsx` (la cabecera, marcada con `Rumbo (RUMBO.md,
  cambio 26)`) y el propio `src/components/rumbo/no-necesita-respuesta.tsx`. Solo clases de Tailwind y dos atributos
  (`aria-label` y `title` del botón de asignar): ninguna lógica cambió.

### 27. Los botones de las plantillas de Rumbo (11-dic-2026, sin migración, rama `rumbo/botones-plantillas`)
- **Por qué no alcanza la API:** un toque en un botón de respuesta rápida de una plantilla («Ya me inscribí») llega como mensaje `button` con el identificador que eligió la plataforma al enviarla. La IA no contesta los toques (el webhook los salta) y ninguna API ni webhook saliente le avisa a la plataforma con la clave compartida.
- **Qué hace:** si el identificador empieza por `rumbo_` (por ejemplo `rumbo_inscrito:simadi`), el CRM lo reenvía a `POST {RUMBO_PLATFORM_URL}/api/crm/boton` con `Authorization: Bearer RUMBO_CHECKOUT_SECRET` y el teléfono. La plataforma hace lo mismo que su botón (anota «Ya me inscribí») y responde por WhatsApp. Cualquier otro botón sigue igual.
- **Archivos:** nuevo `src/lib/rumbo/boton-plantilla.ts` (+ prueba). En `src/app/api/whatsapp/webhook/route.ts`: 1 import y 1 línea antes de la respuesta automática (marcados).
- **Además (archivos propios):** `[[INSCRITO|programa=simadi|ucab]]` en la respuesta del bot (cuando la persona ESCRIBE «Ya me inscribí») avisa a la plataforma (`POST …/api/crm/inscrito`) para que deje de recordarle la inscripción; `[[NO_CONTACTAR]]` también da de baja el teléfono en los avisos de fechas por WhatsApp (`POST …/api/crm/whatsapp-baja`); y si la plataforma rechaza un enlace en 2 partes porque la prueba está cerca (409 con `texto`), ese texto reemplaza la respuesta (ofrece el pago de contado) en vez de «En un momento le envío el enlace». En `after-reply.ts` y `checkout-link.ts`.

### 28. El monto exacto del enlace en el bot (11-dic-2026, sin migración)
- **Por qué:** cada enlace de pago tiene sus propios céntimos (así el Pago Móvil se confirma solo). El bot daba los bolívares del precio general (`{{P_…_BS}}`, a la tasa del CRM y sin esos céntimos): la persona veía un monto en el chat y otro al copiar los datos.
- **Qué hace:** `{{MONTO_ENLACE}}` en la respuesta del bot se cambia por el monto actual de SU enlace de pago, con sus céntimos («Bs 25.164,37»). Si el enlace se creó en ese mismo turno, el monto viene con él (`monto_bs_texto` de `/api/crm/checkout` o `/api/crm/cuota`); si no, se pide a `POST {RUMBO_PLATFORM_URL}/api/crm/monto` (por el teléfono o la conversación; con dos programas y sin decir cuál, no adivina). Red de seguridad: una cifra en bolívares que el bot escribió por su cuenta, a menos de 3 % de ese monto, se cambia por la exacta; las de otros productos quedan igual. Sin enlace activo: «el monto exacto, con sus céntimos, lo verá en su enlace de pago».
- **Archivos:** solo `src/lib/rumbo/checkout-link.ts` (+ pruebas en `checkout-link.test.ts`). Un turno sin montos no llama a nadie.

### 29. El origen del contacto viaja con el enlace de pago (11-dic-2026, sin migración, rama `rumbo/origen-enlace`)
- **Por qué:** las ventas que entran por el enlace de pago (desde el 28-nov) quedaban en la plataforma como «WhatsApp directo» aunque el CRM supiera que la persona llegó por un anuncio o la web (5 de 15 ventas mal marcadas al 11-dic). Las del registro del bot sí traían el origen (`saleOrigin`).
- **Qué hace:** al pedir el enlace (`POST {RUMBO_PLATFORM_URL}/api/crm/checkout`), el CRM manda también `origin` = `{ source, label, detail }` del contacto, con la misma regla de `saleOrigin` (la última llegada con origen real; «WhatsApp directo» solo si no hay otra). Recortado a 120 caracteres; nunca el teléfono ni el nombre (el ID del anuncio, su título y la pieza se suman en el cambio 30). Si la búsqueda falla o no hay dato, el enlace sale igual, sin `origin`. La segunda cuota no lo manda (no es una venta nueva).
- **Respaldo para la plataforma:** `POST /api/v1/rumbo/origin` con `{ phone: "584121234567" }` (solo dígitos, 8 a 15), clave de API con `sales:write` (la que ya usa la plataforma). Devuelve `{ data: { origin } }` o `{ data: { origin: null } }`. Busca el contacto de la cuenta de esa clave (`findExistingContact`, siempre filtrado por `account_id`). Es POST y no GET `?phone=` para que el teléfono no quede en direcciones ni registros. La plataforma lo pregunta una sola vez, al confirmar una venta cuyo enlace no trae origen.
- **Orden al publicar:** primero el SQL de la plataforma (`checkouts.origen`), luego la plataforma y al final el CRM. El CRM antes que la plataforma no rompe nada (la plataforma vieja ignora `origin`, y sin la ruta nueva del CRM el respaldo de la plataforma queda en «WhatsApp directo» como antes). Lo único que NO puede pasar es la plataforma nueva + este CRM **sin** el SQL aplicado: el enlace con origen no se podría crear.
- **Archivos:** nuevo `src/lib/rumbo/origen.ts` (+ prueba), nueva ruta `src/app/api/v1/rumbo/origin/route.ts` (+ prueba) y en `src/lib/rumbo/checkout-link.ts` 1 import y 3 líneas en `withLink` (marcadas «cambio 29», + 2 pruebas en `checkout-link.test.ts`).

### 30. Campaña, anuncio y pieza en el origen; la publicación y el diagnóstico gratis como fuentes propias; los interesados para los informes (12-dic-2026, rama `rumbo/numeros-y-origen`, migración 079 opcional)
- **Por qué:** paquete 5 de la plataforma (fase B, aprobado por Gabriel el 12-dic; `Planes/propuesta-paquetes-5-y-6/`, P8 y P11): el costo por estudiante activo de cada campaña necesita saber de qué anuncio y pieza vino cada venta; los enlaces cortos de las publicaciones (`rumbouni.com/r/<código>`) traen su propia marca; el diagnóstico gratis entraba como «web» y no se podía contar quién compró desde ahí; y los informes de la plataforma («El día», «La semana», «El mes») necesitan cuántos interesados llegaron y de dónde, sin la clave de informes.
- **1 · El origen con su anuncio y su pieza.** `origin` (el que viaja con `POST …/api/crm/checkout`, cambio 29) y `POST /api/v1/rumbo/origin` traen ahora 6 campos: `{ source, label, detail, ad_id, ad_title, ad_piece }`. `ad_id` = el ID del anuncio de Meta de esa llegada (solo dígitos) o `null`; `ad_title` = el título del anuncio que mandó Meta (`lead_sources.detail`), **solo** cuando hay `ad_id`; `ad_piece` = `lead_sources.ad_piece` (la pieza del anuncio que llevó a la web o la de la publicación), o `null`. La llegada que cuenta es la misma regla de siempre (`pickSaleRow`, la de `saleOrigin`). La campaña la saca la plataforma de `ad_id` con su tabla del gasto de Meta (el CRM no guarda la campaña). Nunca el teléfono, el nombre, el primer mensaje ni el id del contacto. Si la base no tiene `ad_piece`, sale el origen de siempre con los 3 campos nuevos en `null`.
- **2 · La publicación como fuente propia.** «(vi una publicación)» y «(vi la web por una publicación)» → fuente `publicacion` (la que ya existía para `referral.source_type === 'post'`). La marca invisible nueva, inicio «3 1» (`invisible-mark.ts › MARK_START.publication`, copia exacta de `publicacion` en `marca-ref.js` de la plataforma; la prueba usa la marca que escribe la plataforma, carácter por carácter), lleva el código del enlace + 1 letra de la red. El CRM pide la pieza y la red con `POST {RUMBO_PLATFORM_URL}/api/crm/enlace-corto` (`Authorization: Bearer RUMBO_CHECKOUT_SECRET`, cuerpo `{ codigo }`, espera 2 s como mucho, el mismo patrón de la pieza del código de visita), guarda la pieza en `lead_sources.ad_piece` y la nota del contacto termina en «· pieza reel-x · Instagram». Sin marca, sin secreto o si la plataforma no responde: `publicacion` sin pieza.
- **3 · El diagnóstico gratis como fuente propia.** «Hola, hice el mini diagnóstico del SIMADI (área X)… (vi la web)» → fuente `diagnostico` («Diagnóstico gratis (web)»), con el detalle «Mini diagnóstico del SIMADI (área X)» (el área, nunca los resultados). Solo con «(vi la web)» simple: si vino por un anuncio («(vi la web por un anuncio)» o el `referral` de Meta) sigue siendo el anuncio, y por una publicación sigue siendo `publicacion`.
- **4 · Los interesados para los informes.** `GET /api/v1/rumbo/interesados?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (permiso `sales:write`, la clave que ya usa la plataforma). Ver el contrato abajo. Solo conteos.
- **Archivos propios:** `src/lib/rumbo/publicacion.ts` (+ prueba), `src/lib/rumbo/interesados.ts` (+ prueba), `src/app/api/v1/rumbo/interesados/route.ts` (+ prueba); `src/lib/rumbo/origen.ts` y sus pruebas (también `origin/route.test.ts` y `checkout-link.test.ts`).
- **En archivos de `src/lib/leads/` (marcados «cambio 30»):** `invisible-mark.ts` (el inicio «3 1» y `readPublicationCode`), `source.ts` (fuente `diagnostico`, las dos colas de publicación, la pieza de la publicación en `recordLeadSource` y la red en `originNote`; + pruebas en `source.test.ts`), `sale-origin.ts` (`pickSaleRow` exportada; `pickSaleOrigin` hace lo mismo que antes).
- **Migración `supabase/migrations/079_rumbo_fuente_diagnostico.sql` (con su «sí»):** solo redefine `lead_source_label()` (idéntica a la de 074 más `'diagnostico'`) para que esas llegadas tengan su etiqueta «Origen: Diagnóstico gratis (web)». Sin ella nada se rompe: la llegada se guarda igual, sin etiqueta «Origen: …». La columna `source` no tiene candado (comprobado en la base el 12-dic). Al traer cambios del original que redefinan `lead_source_label()`, conservar `colegio` y `diagnostico`.
- **Orden al publicar:** 1) la plataforma con `diagnostico` en `catalogo.js › CANALES` y `origenSaneado` guardando `ad_id`, `ad_title` y `ad_piece` (hoy `origenSaneado` descarta una fuente desconocida: con el CRM nuevo antes, una venta del diagnóstico quedaría sin origen en vez de «Página web»), y su ruta `/api/crm/enlace-corto`; 2) la migración 079; 3) el CRM. Sin la ruta de la plataforma, las publicaciones quedan sin pieza (nada se rompe).

#### Contratos para la plataforma (cambio 30)
- **El origen** (en `POST /api/crm/checkout` como `origin`, y en `POST /api/v1/rumbo/origin` como `data.origin`):
  `{ source, label, detail, ad_id: "120000111" | null, ad_title: string | null, ad_piece: "prope-reel" | null }`. `source` puede ser ahora también `diagnostico`. Textos recortados a 120; `ad_id` solo dígitos (1 a 30); `ad_piece` con `^[a-z0-9-]{2,40}$`.
- **Lo que el CRM pregunta:** `POST {plataforma}/api/crm/enlace-corto`, `Authorization: Bearer <CHECKOUT_SECRETO>`, `{ "codigo": "k7p2ma" }` (el código del enlace + la letra de la red, tal como va en la marca) → `200 { "pieza": "reel-1612-analogias", "red": "instagram" | "facebook" | "tiktok" | "youtube" | "sin-red" }`. Cualquier otro estado o forma = sin pieza. Responder en menos de 2 s.
- **Los interesados:** `GET /api/v1/rumbo/interesados?desde=2026-12-01&hasta=2026-12-07` con `Authorization: Bearer <clave de API con sales:write>`. Las dos fechas incluidas, en hora de Venezuela (UTC−4), 120 días como mucho. Responde `{ data: { desde, hasta, zona_horaria: "America/Caracas", total, anuncios, por_fuente: { web: 3, … }, por_pieza: { "prope-reel": 2, … }, fuentes: { web: "Página web", … }, dias: [ { fecha, total, anuncios, por_fuente, por_pieza } ], incompleto } }`. «Interesado» = contacto **nuevo** (su primera llegada, `is_first_touch`, sin las del relleno de 055); quien ya era contacto y vuelve por un anuncio no cuenta. `total` y `anuncios` dejan fuera a los colegios (`colegio` sí sale en `por_fuente`). `anuncios` = fuentes `anuncio_*`. `dias` trae todos los días del rango, también los de cero. `incompleto: true` solo si el rango pasara de 50 000 llegadas. Errores: `401 unauthorized` genérico (sin clave o clave mala, antes de mirar los parámetros), `403 forbidden` sin `sales:write`, `400 bad_request` con fechas mal escritas, al revés o más de 120 días, `429` por el límite de la clave. Con `Cache-Control: no-store`.

### 31. El contacto que compra queda con el nombre del estudiante (15-dic-2026, sin migración, rama `feat/nombres`)
- **Por qué:** al confirmar una venta la plataforma ya mandaba `name` a `POST /api/v1/sales`, pero (1) `resolveConversationByPhone` nunca renombra a un contacto que ya existe (solo lo usa al crearlo) y (2) cada mensaje entrante volvía a poner el nombre de perfil de WhatsApp (`contactIdentityPatch`), así que el contacto quedaba con el apodo («eh», «Genesis»).
- **Qué hace:** `POST /api/v1/sales` renombra el contacto (de la cuenta de la clave) al nombre recibido, limpio (espacios, 120 caracteres, al menos 2 letras). El nombre de perfil de WhatsApp solo rellena un nombre vacío o parecido a un teléfono; ya no pisa un nombre real. La venta sin confirmar no llama a este endpoint, así que no cambia nada.
- **Archivos:** nuevos `src/lib/rumbo/nombre-venta.ts` y `src/lib/rumbo/nombre-contacto.ts` (+ sus pruebas); en `src/app/api/v1/sales/route.ts` 1 import y 2 líneas; en `src/app/api/whatsapp/webhook/route.ts` 1 import y la condición de `patch.name` (marcados «cambio 31»).

### 32. Una compra pedida por un chat que debe su segunda cuota (15-dic-2026, sin migración, rama `feat/enlaces`)
- **Por qué:** desde el 9-dic la plataforma responde a `POST /api/crm/checkout` con el enlace de la cuota (`segundo_pago: true`) cuando ese chat debe su 2.ª cuota del mismo programa; evita una venta duplicada (incidente Pinto). Pero el CRM ponía ese enlace dentro del resumen de una compra nueva («Resumen de su compra… esta es la primera cuota…»), y quien leía creía que era otra compra.
- **Qué hace:** con `segundo_pago: true` la respuesta del bot se reemplaza entera por un texto de segunda cuota (`TEXTO_CUOTA_EN_VEZ_DE_COMPRA`: el enlace de pago de la segunda cuota, en qué paso sube la captura y «si es la compra de otro estudiante, dígamelo»). Además `[[PEDIDO|…|nueva=si]]` viaja a la plataforma sin cambios (el cuerpo del pedido ya se reenvía entero): ahí se crea una compra nueva aunque el chat deba una cuota. Sin ese campo, nada cambia.
- **Archivos:** `src/lib/rumbo/checkout-link.ts` y su prueba. Va con el cambio de la plataforma (rama `feat/enlaces`: `nueva=si`); orden al publicar: plataforma, CRM y al final el bot.

### 33. La visita del anuncio cuando el teléfono quita la marca invisible; los anuncios directos con su pieza (21-dic-2026, sin migración)
- **Por qué:** desde el 13-dic, en algunos teléfonos, WhatsApp llega sin los caracteres de ancho cero: «(vi la web por un anuncio)» sin el código de visita, así que el contacto quedaba sin pieza y su compra no se le avisaba a Meta. La persona sí había aceptado las cookies (la web guardó su toque).
- **Qué hace:** si un mensaje de anuncio llega sin la marca, el CRM manda el primer mensaje a la plataforma (`POST {RUMBO_PLATFORM_URL}/api/crm/meta-toque`, con `RUMBO_CHECKOUT_SECRET`, 2 s como mucho). La plataforma busca el toque de WhatsApp que lo originó por capas, todas invisibles para la persona: patrón de espacios de no separación → saludo («Hola,/Hola!/Buenas,/Buenas!») → hora, esta última solo si hay un único toque de ese botón en 20 minutos; nunca adivina entre dos. Devuelve el código de visita y la pieza: se guardan en `visit_code` y `ad_piece` y desde ahí todo sigue igual (CAPI incluido). Además, un anuncio directo a WhatsApp o Instagram (referencia de Meta con el id del anuncio) guarda ese id como `ad_piece`, para contar los anuncios directos igual que los de la web el día que vuelvan.
- **Archivos:** `src/lib/meta/visit-data.ts` (propio: `fetchVisitByTouch` + prueba) y `src/lib/leads/source.ts` (propio de Rumbo, marcado; `recordLeadSource` con `opts.visitByTouch` para las pruebas). Va con la plataforma (rama `feat/marca-anuncio-capas`, `supabase/actualizacion-2026-12-21-toque-whatsapp.sql`); orden al publicar: SQL, plataforma y después el CRM (sin la plataforma, la consulta responde 404 y todo queda como antes).

**Compilación en Hostinger (21-dic):** la primera subida falló al revisar tipos en `src/next-config.test.ts` (archivo del proyecto original): Hostinger dejó de ver el `export default` de `next.config`, aunque en local y el 16-dic compilaba. Se cambió solo esa prueba: lee la configuración con `import * as` y la tipa como `NextConfig`; las 10 pruebas siguen pasando.

### 34. El endpoint de registrar el aviso aprobado pide la clave compartida (26-dic-2026, sin migración)
- **Por qué:** auditoría de seguridad del 26-dic (hallazgo B1): `POST {plataforma}/api/crm/alertas-pago/:id/registrar` era el único endpoint de este archivo sin la clave `RUMBO_CHECKOUT_SECRET` que sí piden sus hermanos. No era explotable (la puerta real es `claim` contra wacrm con la clave de la plataforma, y solo avisos que Gabriel aprobó en Telegram), pero se cierra por consistencia y defensa en profundidad.
- **Qué hace:** `requestRegistration` (`src/lib/ai/payment-alerts.ts`) ahora manda `Authorization: Bearer ${RUMBO_CHECKOUT_SECRET}`, igual que `previewRegistration`. Sin la clave, la plataforma responde 401 y Telegram avisa que no se registró, con el botón para reintentar. Prueba: `src/lib/rumbo/registro-clave.test.ts`.
- **Orden al publicar:** primero el CRM (empieza a mandar la clave; la plataforma todavía la ignora, sin ventana rota) y después la plataforma (ya la exige). Necesita `RUMBO_CHECKOUT_SECRET` en el CRM, que ya está (lo usan vista-previa y meta-toque).

### Pruebas
`npx vitest run src/lib/rumbo` (las de `src/lib/rumbo`) y la suite completa `npm test`. `npx tsc --noEmit` sin errores.

### Para activarlo (lo hace Gabriel, en este orden)
1. Publicar el CRM con esta rama (con su «sí»).
2. Cargar `RUMBO_CHECKOUT_SECRET` en el CRM (el mismo valor que `CHECKOUT_SECRETO` en Hostinger).
3. Pegar el contexto del bot con checkout cuando la plataforma tenga `CHECKOUT_ACTIVO=si` (hecho el 18-nov; desde el 20-nov es `crm/Comportamiento AI/PEGAR_EN_CONTEXTO_DEL_NEGOCIO.txt`).
Sin esos pasos, los cambios no hacen nada: sin `{{ENLACE_PAGO}}` en la respuesta ni `[[ENVIAR:…]]`, el bot funciona igual que antes.
