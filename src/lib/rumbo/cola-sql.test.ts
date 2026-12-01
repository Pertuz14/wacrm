// Rumbo (RUMBO.md, cambio 18) — la migración 077 probada contra un PostgreSQL de verdad.
//
// Arma una base temporal (initdb) con lo mínimo que usa dashboard_overview, carga
// supabase/migrations/077_rumbo_cola_honesta.sql completa y comprueba la cola, la marca y las
// medianas con conversaciones de ejemplo. No toca ninguna base real.
//
// Necesita los binarios de PostgreSQL: RUMBO_PG_BIN=<carpeta de initdb/pg_ctl/psql>.
// Sin esa variable se salta (en CI no hay PostgreSQL).
//   PowerShell: $env:RUMBO_PG_BIN='C:\Program Files\PostgreSQL\17\bin'; npx vitest run src/lib/rumbo/cola-sql.test.ts

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const BIN = process.env.RUMBO_PG_BIN
const PORT = String(55000 + Math.floor(Math.random() * 900))
const exe = (name: string) => join(BIN ?? '', process.platform === 'win32' ? `${name}.exe` : name)

let dir = ''

function run(name: string, args: string[]) {
  const r = spawnSync(exe(name), args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${name} failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

/** Ejecuta SQL y devuelve la última línea (psql -At). */
function sql(query: string): string {
  const file = join(dir, `q${Math.random().toString(36).slice(2)}.sql`)
  writeFileSync(file, query)
  const out = run('psql', ['-h', '127.0.0.1', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', file])
  return out.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? ''
}

function sqlError(query: string): string {
  const file = join(dir, `e${Math.random().toString(36).slice(2)}.sql`)
  writeFileSync(file, query)
  const r = spawnSync(exe('psql'), ['-h', '127.0.0.1', '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', file], { encoding: 'utf8' })
  return r.status === 0 ? '' : r.stderr
}

const ACC = '00000000-0000-0000-0000-0000000000a1'
const USER = '00000000-0000-0000-0000-0000000000u1'.replace('u', 'b')

// Lo mínimo que lee dashboard_overview (columnas usadas), más auth.uid() de prueba.
const STUBS = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE accounts (id uuid PRIMARY KEY, reply_target_minutes int NOT NULL DEFAULT 5);
CREATE TABLE profiles (user_id uuid, account_id uuid, full_name text, avatar_url text, account_role text);
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid, name text, phone text, avatar_url text);
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid, contact_id uuid, status text NOT NULL DEFAULT 'open',
  assigned_agent_id uuid, last_message_text text, last_inbound_at timestamptz, last_reply_at timestamptz,
  closed_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  ai_autoreply_disabled boolean DEFAULT false, ai_handoff_summary text);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  sender_type text, sender_id uuid, ai_generated boolean DEFAULT false, status text DEFAULT 'sent',
  content_text text, error_code int, error_title text, created_at timestamptz DEFAULT now());
CREATE TABLE member_presence (user_id uuid, account_id uuid, status text, last_seen_at timestamptz);
CREATE TABLE pipelines (id uuid PRIMARY KEY, account_id uuid, name text, created_at timestamptz);
CREATE TABLE pipeline_stages (id uuid PRIMARY KEY, pipeline_id uuid, name text, color text, position int, created_at timestamptz);
CREATE TABLE deals (id uuid PRIMARY KEY, account_id uuid, pipeline_id uuid, stage_id uuid, status text, value numeric, created_at timestamptz, updated_at timestamptz, closed_at timestamptz);
CREATE TABLE broadcasts (id uuid PRIMARY KEY, account_id uuid, name text, status text, scheduled_at timestamptz, created_at timestamptz,
  total_recipients int, delivered_count int, read_count int, replied_count int, failed_count int);
CREATE TABLE automation_logs (account_id uuid, created_at timestamptz, status text);
CREATE TABLE flows (id uuid PRIMARY KEY, name text);
CREATE TABLE flow_runs (account_id uuid, flow_id uuid, status text, ended_at timestamptz);
CREATE TABLE message_templates (account_id uuid, status text);
CREATE TABLE whatsapp_config (account_id uuid, status text);
INSERT INTO accounts VALUES ('${ACC}', 5);
INSERT INTO profiles VALUES ('${USER}', '${ACC}', 'Gabriel', null, 'owner');
`

/** Una conversación con sus mensajes; `t` en minutos desde ahora (negativos = pasado). */
function conversation(name: string, msgs: { t: number; who: 'customer' | 'bot' | 'human' | 'auto' | 'flow' }[], extra = '') {
  const parts = [`INSERT INTO conversations (id, account_id, last_message_text) VALUES ('${name}', '${ACC}', '${name}');`]
  msgs.forEach((m, i) => {
    const id = `${name.slice(0, 34)}${String(i).padStart(2, '0')}`
    const at = `now() + make_interval(secs => ${m.t * 60})`
    const sender = m.who === 'customer' ? `'customer', null, false` : m.who === 'bot' ? `'bot', null, true`
      : m.who === 'human' ? `'agent', '${USER}', false` : m.who === 'flow' ? `'bot', null, false` : `'agent', null, false`
    parts.push(`INSERT INTO messages (id, conversation_id, sender_type, sender_id, ai_generated, created_at) VALUES ('${id}', '${name}', ${sender}, ${at});`)
    if (m.who === 'auto') parts.push(`INSERT INTO rumbo_mensajes_automaticos (message_id) VALUES ('${id}');`)
  })
  parts.push(`UPDATE conversations c SET
    last_inbound_at = (SELECT max(created_at) FROM messages WHERE conversation_id = c.id AND sender_type = 'customer'),
    last_reply_at = (SELECT max(created_at) FROM messages WHERE conversation_id = c.id AND (sender_type = 'agent' OR ai_generated))
    WHERE id = '${name}';`)
  if (extra) parts.push(extra)
  return parts.join('\n')
}

const overview = (path: string) =>
  sql(`SELECT set_config('test.uid', '${USER}', false); SELECT dashboard_overview(7, 'UTC') #>> '{${path}}';`)

/** Minutos que lleva esperando el que más espera. */
const waitedMinutes = () =>
  Number(sql(`SELECT set_config('test.uid', '${USER}', false);
    SELECT round(extract(epoch FROM now() - (dashboard_overview(7, 'UTC') #>> '{attention,oldestWaitingSince}')::timestamptz) / 60);`))

describe.skipIf(!BIN)('077_rumbo_cola_honesta.sql (PostgreSQL real)', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'rumbo-pg-'))
    run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale'])
    // stdio 'ignore': el servidor hereda la salida y spawnSync esperaría para siempre a que se cierre
    const started = spawnSync(exe('pg_ctl'), ['-D', join(dir, 'data'), '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`, '-l', join(dir, 'log.txt'), '-w', 'start'], { stdio: 'ignore' })
    if (started.status !== 0) throw new Error('pg_ctl start failed')
    sql(STUBS)
    sql(readFileSync(join(process.cwd(), 'supabase', 'migrations', '077_rumbo_cola_honesta.sql'), 'utf8'))
    // Se puede correr dos veces (idempotente)
    sql(readFileSync(join(process.cwd(), 'supabase', 'migrations', '077_rumbo_cola_honesta.sql'), 'utf8'))
  }, 120_000)

  afterAll(() => {
    if (!dir) return
    spawnSync(exe('pg_ctl'), ['-D', join(dir, 'data'), '-m', 'immediate', 'stop'])
    rmSync(dir, { recursive: true, force: true })
  })

  const A = '00000000-0000-0000-0000-00000000aa00' // «gracias» sin responder
  const W = '00000000-0000-0000-0000-00000000ab00' // otra que espera, más nueva

  it('la cola: un «gracias» sin marcar espera; marcado sale; un mensaje nuevo lo devuelve', () => {
    sql(conversation(A, [{ t: -120, who: 'customer' }, { t: -119, who: 'bot' }, { t: -60, who: 'customer' }]))
    sql(conversation(W, [{ t: -10, who: 'customer' }]))
    expect(overview('attention,waiting')).toBe('2')
    // El que más espera es A, desde su «gracias» (hace 60 min), no desde su primer mensaje
    expect(waitedMinutes()).toBe(60)

    // Marcar: el agente pone la marca en el último mensaje del cliente
    sql(`SELECT set_config('test.uid', '${USER}', false); UPDATE conversations SET atendido_hasta = last_inbound_at WHERE id = '${A}';`)
    expect(overview('attention,waiting')).toBe('1')
    expect(sql(`SELECT atendido_por FROM conversations WHERE id = '${A}'`)).toBe(USER)
    expect(sql(`SELECT atendido_el IS NOT NULL FROM conversations WHERE id = '${A}'`)).toBe('t')
    // El que más espera ahora es W (hace 10 min), no A
    expect(waitedMinutes()).toBe(10)

    // El cliente vuelve a escribir: vuelve a la cola sin tocar la marca, esperando desde ese mensaje
    sql(`INSERT INTO messages (conversation_id, sender_type, created_at) VALUES ('${A}', 'customer', now() - interval '2 minutes');
         UPDATE conversations SET last_inbound_at = now() - interval '2 minutes' WHERE id = '${A}';`)
    expect(overview('attention,waiting')).toBe('2')
    expect(sql(`SELECT atendido_hasta IS NOT NULL FROM conversations WHERE id = '${A}'`)).toBe('t')
  })

  it('la marca nunca pasa del último mensaje del cliente, y nadie inventa quién marcó', () => {
    expect(sqlError(`UPDATE conversations SET atendido_hasta = now() + interval '1 day' WHERE id = '${W}';`)).toMatch(/cannot be later/)
    expect(sqlError(`UPDATE conversations SET atendido_hasta = '9999-01-01' WHERE id = '${W}';`)).toMatch(/cannot be later/)
    sql(`UPDATE conversations SET atendido_por = '00000000-0000-0000-0000-000000000666' WHERE id = '${A}';`)
    expect(sql(`SELECT atendido_por FROM conversations WHERE id = '${A}'`)).toBe(USER)
    // Deshacer: vuelve a null y se limpian quién y cuándo
    sql(`UPDATE conversations SET atendido_hasta = null WHERE id = '${W}';`)
    expect(sql(`SELECT coalesce(atendido_por::text, 'null') FROM conversations WHERE id = '${W}'`)).toBe('null')
  })

  it('cerrada no espera; marcar no borra mensajes', () => {
    const before = sql(`SELECT count(*) FROM messages`)
    sql(`UPDATE conversations SET status = 'closed' WHERE id = '${W}';`)
    expect(overview('attention,waiting')).toBe('1')
    sql(`UPDATE conversations SET status = 'open' WHERE id = '${W}';`)
    expect(sql(`SELECT count(*) FROM messages`)).toBe(before)
  })

  it('las medianas: sin lo que el bot ya atendió, sin respuestas de más de 24 h, sin automáticos ni marcadas', () => {
    sql(`DELETE FROM conversations;`)
    const conv = (n: number) => `00000000-0000-0000-0000-0000000${String(n).padStart(3, '0')}00`
    // B: el bot responde en 1 min y una persona 3 días después → solo cuenta el bot (1 min)
    sql(conversation(conv(1), [{ t: -5000, who: 'customer' }, { t: -4999, who: 'bot' }, { t: -680, who: 'human' }]))
    // C: una persona responde en 5 min → humana 5
    sql(conversation(conv(2), [{ t: -600, who: 'customer' }, { t: -595, who: 'human' }]))
    // D: la persona responde 30 h después → no cuenta
    sql(conversation(conv(3), [{ t: -3000, who: 'customer' }, { t: -1200, who: 'human' }]))
    // E: llega el video automático a los segundos y la persona a los 20 min → humana 20
    sql(conversation(conv(4), [{ t: -500, who: 'customer' }, { t: -499.9, who: 'auto' }, { t: -480, who: 'human' }]))
    // F: pregunta marcada con el botón → no cuenta aunque después respondan
    sql(conversation(conv(5), [{ t: -400, who: 'customer' }, { t: -100, who: 'human' }], ''))
    sql(`UPDATE conversations SET atendido_hasta = last_inbound_at WHERE id = '${conv(5)}';`)
    // G: un flujo responde a los 2 min (no es respuesta) y la persona a los 40 → humana 40
    sql(conversation(conv(6), [{ t: -300, who: 'customer' }, { t: -298, who: 'flow' }, { t: -260, who: 'human' }]))

    expect(Number(overview('replies,medianHuman'))).toBeCloseTo(20, 2)
    expect(Number(overview('replies,ai,medianMinutes'))).toBeCloseTo(1, 2)
    const team = JSON.parse(sql(`SELECT set_config('test.uid', '${USER}', false); SELECT dashboard_overview(7,'UTC') #> '{replies,team}';`))
    expect(team[0].replies).toBe(3) // C, E y G
  })

  it('rumbo_turnos no se puede llamar desde la app', () => {
    expect(sql(`SELECT has_function_privilege('authenticated', 'public.rumbo_turnos(uuid, timestamptz)', 'EXECUTE')`)).toBe('f')
    expect(sql(`SELECT has_function_privilege('authenticated', 'public.dashboard_overview(integer, text)', 'EXECUTE')`)).toBe('t')
  })

  it('la carga hacia atrás reconoce los envíos de la API y deja los ecos de la app', () => {
    sql(`DELETE FROM conversations; DELETE FROM rumbo_mensajes_automaticos;`)
    sql(`INSERT INTO conversations (id, account_id) VALUES ('${A}', '${ACC}');
         INSERT INTO messages (id, conversation_id, sender_type, created_at) VALUES
           ('${A.slice(0, 34)}01', '${A}', 'agent', date_trunc('second', now()) - interval '1 hour' + interval '123456 microseconds'),
           ('${A.slice(0, 34)}02', '${A}', 'agent', date_trunc('second', now()) - interval '1 hour'),
           ('${A.slice(0, 34)}03', '${A}', 'agent', date_trunc('second', now()) - interval '1 hour' + interval '250 milliseconds');
         INSERT INTO messages (id, conversation_id, sender_type, sender_id, created_at) VALUES
           ('${A.slice(0, 34)}04', '${A}', 'agent', '${USER}', now() - interval '1 hour' + interval '7 microseconds');`)
    sql(readFileSync(join(process.cwd(), 'supabase', 'migrations', '077_rumbo_cola_honesta.sql'), 'utf8'))
    expect(sql(`SELECT string_agg(right(message_id::text, 2), ',' ORDER BY message_id) FROM rumbo_mensajes_automaticos`)).toBe('01')
  })
})
