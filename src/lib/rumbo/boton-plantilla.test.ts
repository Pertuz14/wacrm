// Rumbo a la U — local change (see RUMBO.md, cambio 27).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forwardRumboButton, isRumboButton } from './boton-plantilla'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('Rumbo template buttons', () => {
  it('only payloads the platform owns leave the CRM', () => {
    expect(isRumboButton('rumbo_inscrito:simadi')).toBe(true)
    for (const p of ['inscrito:simadi', 'rumbo_inscrito', 'Ya me inscribí', 'rumbo_inscrito:simadi;x', '', null]) expect(isRumboButton(p)).toBe(false)
  })

  it('forwards the tap with the phone and the shared secret', async () => {
    vi.stubEnv('RUMBO_CHECKOUT_SECRET', 'secreto-de-prueba-0123456789abcdef-x')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    expect(await forwardRumboButton('584121234567', 'rumbo_inscrito:simadi')).toBe(true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/api\/crm\/boton$/)
    expect(init.headers.Authorization).toBe('Bearer secreto-de-prueba-0123456789abcdef-x')
    expect(JSON.parse(init.body)).toEqual({ telefono: '+584121234567', payload: 'rumbo_inscrito:simadi' })
  })

  it('never calls out for other buttons, without the secret, or without a phone; never throws', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('caída'))
    vi.stubGlobal('fetch', fetchMock)
    expect(await forwardRumboButton('584121234567', 'otro_boton')).toBe(false)
    expect(await forwardRumboButton('584121234567', 'rumbo_inscrito:simadi')).toBe(false)   // sin secreto
    vi.stubEnv('RUMBO_CHECKOUT_SECRET', 'secreto-de-prueba-0123456789abcdef-x')
    expect(await forwardRumboButton('', 'rumbo_inscrito:simadi')).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await forwardRumboButton('584121234567', 'rumbo_inscrito:simadi')).toBe(false)   // la plataforma no responde
  })
})
