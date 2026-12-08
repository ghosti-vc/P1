export async function screen(ctx) {
  await null;
  const hasKey = !!kino.config.get("tmdbKey");
  const route = ctx && ctx.route ? ctx.route.name : "main";
  if (route !== "main") {
    return {
      type: "Scaffold",
      appBar: {
        type: "AppBar", mergeWithKinoBar: true, dense: true,
        title: t("Movio", "Movio"),
        leading: {
          type: "IconButton", icon: "back",
          labelText: t("Volver", "Back"), labelTextEn: "Back",
          onPressed: { go: { route: { name: "main" } } }
        }
      },
      body: { type: "SingleChildScrollView", children: [] }
    };
  }
  return {
    type: "Scaffold",
    appBar: {
      type: "AppBar", mergeWithKinoBar: true, dense: true,
      title: "Movio",
      leading: {
        type: "IconButton", icon: "close",
        labelText: t("Cerrar", "Close"), labelTextEn: "Close",
        onPressed: { close: true }
      }
    },
    body: {
      type: "SingleChildScrollView",
      children: [
        {
          type: "Card",
          child: {
            type: "Column",
            children: [
              {
                type: "Text",
                text: t("Movio enlaza películas, series y anime de terceros. No aloja nada.",
                  "Movio links movies, series and anime from third parties. It hosts nothing."),
                textEn: "Movio links movies, series and anime from third parties. It hosts nothing."
              },
              {
                type: "Text",
                text: hasKey
                  ? t("Llave de TMDB: configurada.", "TMDB key: set.")
                  : t("Llave de TMDB: la de Kino. Puedes poner la tuya en Ajustes.",
                    "TMDB key: Kino's own. You can set yours in Settings."),
                textEn: hasKey ? "TMDB key: set." : "TMDB key: Kino's own. You can set yours in Settings."
              },
              {
                type: "ElevatedButton",
                labelText: "Compartir",
                labelTextEn: "Share",
                onPressed: "share"
              }
            ]
          }
        }
      ]
    }
  };
}

export async function screenEvent(ev) {
  await null;
  const name = ev && (ev.event || ev.type);
  if (name !== "share") return null;
  if (typeof kino.plugins !== "object") {
    return {
      toast: t("Actualiza Kino para compartir en Kino Social.",
        "Update Kino to share on Kino Social."),
      toastEn: "Update Kino to share on Kino Social."
    };
  }
  const text = t("Estoy usando Movio para ver películas y series.",
    "I am using Movio to watch movies and series.");
  try {
    await kino.plugins.call("social", "share", { text, from: "Movio" });
    return {
      toast: t("Listo: tienes el borrador en Kino Social para revisarlo y publicarlo.",
        "Done: the draft waits in Kino Social for you to review and post."),
      toastEn: "Done: the draft waits in Kino Social for you to review and post."
    };
  } catch (e) {
    const code = e && e.code;
    if (code === "provider_missing") {
      return {
        go: { installPlugin: { repo: SOCIAL } },
        toast: t("Instala Kino Social para compartir.", "Install Kino Social to share."),
        toastEn: "Install Kino Social to share."
      };
    }
    if (code === "not_declared") {
      return {
        toast: t("Actualiza Kino Social para compartir.", "Update Kino Social to share."),
        toastEn: "Update Kino Social to share."
      };
    }
    return {
      toast: t("No se pudo enviar a Kino Social. Inténtalo de nuevo.",
        "Could not send to Kino Social. Try again."),
      toastEn: "Could not send to Kino Social. Try again."
    };
  }
}