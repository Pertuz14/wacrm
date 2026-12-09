"use client";

// Rumbo (RUMBO.md, cambio 18) — botón «No necesita respuesta» en el encabezado del chat abierto.
//
// Solo aparece cuando el chat espera respuesta. Marca el chat como atendido HASTA el último
// mensaje del cliente que se ve ahora (conversations.atendido_hasta): un mensaje nuevo del
// cliente lo devuelve a la cola solo. «Deshacer» deja la marca como estaba. No borra ni
// oculta mensajes. La base comprueba el rol (agente o más, su cuenta: RLS) y que la marca no
// pase del último mensaje del cliente (migración 077). El CRM no tiene historial de eventos
// del chat: quién marcó se ve aquí, en «Atendido por …».

import { useCallback, useState } from "react";
import { CheckCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { esperaRespuesta, marcadoComoAtendido } from "@/lib/rumbo/atendido";
import type { Conversation, Profile } from "@/types";

type Marca = Pick<Conversation, "atendido_hasta" | "atendido_por" | "atendido_el">;

const UNDO_MS = 8000;

export function NoNecesitaRespuesta({
  conversation,
  profiles,
}: {
  conversation: Conversation;
  profiles: Profile[];
}) {
  const t = useTranslations("Rumbo.atendido");
  const { isViewer } = useAuth();
  const [local, setLocal] = useState<{ clave: string; marca: Marca } | null>(null);
  const [saving, setSaving] = useState(false);

  // Lo que llega por tiempo real manda: la marca local vale solo mientras el chat siga como estaba al hacer clic.
  const clave = `${conversation.id}|${conversation.atendido_hasta ?? ""}|${conversation.last_inbound_at ?? ""}`;
  const view: Conversation = local && local.clave === clave ? { ...conversation, ...local.marca } : conversation;

  const guardar = useCallback(
    async (hasta: string | null): Promise<Marca | null> => {
      const { data, error } = await createClient()
        .from("conversations")
        .update({ atendido_hasta: hasta })
        .eq("id", conversation.id)
        .select("atendido_hasta, atendido_por, atendido_el")
        .single();
      if (error || !data) {
        console.error("[rumbo] atendido_hasta:", error?.message);
        return null;
      }
      return data as Marca;
    },
    [conversation.id],
  );

  const marcar = useCallback(async () => {
    if (saving || !conversation.last_inbound_at) return;
    const antes: Marca = {
      atendido_hasta: conversation.atendido_hasta ?? null,
      atendido_por: conversation.atendido_por ?? null,
      atendido_el: conversation.atendido_el ?? null,
    };
    setSaving(true);
    // Hasta el mensaje que se ve ahora: si llegó otro mientras tanto, sigue contando.
    const nueva = await guardar(conversation.last_inbound_at);
    setSaving(false);
    if (!nueva) {
      toast.error(t("error"));
      return;
    }
    setLocal({ clave, marca: nueva });
    toast.success(t("marcado"), {
      duration: UNDO_MS,
      action: {
        label: t("deshacer"),
        onClick: async () => {
          const vuelta = await guardar(antes.atendido_hasta ?? null);
          if (!vuelta) {
            toast.error(t("error"));
            return;
          }
          setLocal({ clave, marca: vuelta });
          toast(t("deshecho"));
        },
      },
    });
  }, [clave, conversation, guardar, saving, t]);

  if (esperaRespuesta(view)) {
    if (isViewer) return null;
    return (
      <button
        type="button"
        onClick={marcar}
        disabled={saving}
        aria-label={t("marcar")}
        title={t("marcarAyuda")}
        className="inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
      >
        <CheckCheck className="h-3.5 w-3.5" />
        {/* Con el chat angosto, solo el ícono (la barra se adapta a su contenedor: cambio 26 de RUMBO.md) */}
        <span className="hidden @2xl:inline">{t("marcar")}</span>
      </button>
    );
  }

  if (!marcadoComoAtendido(view)) return null;
  const nombre = profiles.find((p) => p.user_id === view.atendido_por)?.full_name ?? null;
  const cuando = view.atendido_el ? new Date(view.atendido_el).toLocaleString() : "";
  const detalle = nombre ? t("detallePor", { name: nombre, time: cuando }) : t("detalle", { time: cuando });
  return (
    <span
      title={detalle}
      aria-label={detalle}
      className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs text-muted-foreground"
    >
      <CheckCheck className="h-3.5 w-3.5 text-primary" />
      <span className="hidden max-w-40 truncate @2xl:inline">{nombre ? t("atendidoPor", { name: nombre }) : t("atendido")}</span>
    </span>
  );
}
