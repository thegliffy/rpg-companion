export type View =
  | { name: "home" }
  | { name: "campaign"; campaignId: number }
  | { name: "character"; characterId: number; back: View }
  | { name: "create-character"; campaignId: number | null; back: View }
  | { name: "admin" }
  | { name: "custom-content"; editContentId?: number; back?: View }
  | { name: "bestiary"; monsterId?: string }
  | { name: "arena" }
  /** Home's Settings tab, reachable directly from the header. */
  | { name: "settings" }
  | { name: "studio"; tab?: "characters" | "npcs" | "images" | "history" }
  | { name: "gallery"; imageId?: number };

/** Hash routes so reload and the browser Back button return to the same screen.
 * Public share links stay on `/c/:token` and never come through here. */
export function toHash(view: View): string {
  switch (view.name) {
    case "home":
      return "#/";
    case "settings":
      return "#/settings";
    case "bestiary":
      return view.monsterId ? `#/bestiary/${encodeURIComponent(view.monsterId)}` : "#/bestiary";
    case "arena":
      return "#/arena";
    case "admin":
      return "#/admin";
    case "custom-content":
      return view.editContentId != null ? `#/content/${view.editContentId}` : "#/content";
    case "campaign":
      return `#/campaign/${view.campaignId}`;
    case "character":
      return `#/character/${view.characterId}`;
    case "create-character":
      return view.campaignId != null ? `#/new/${view.campaignId}` : "#/new";
    case "studio":
      return view.tab && view.tab !== "characters" ? `#/studio/${view.tab}` : "#/studio";
    case "gallery":
      return view.imageId != null ? `#/gallery/${view.imageId}` : "#/gallery";
  }
}

export function parseHash(hash: string): View {
  const raw = hash.replace(/^#/, "");
  const path = raw === "" || raw === "/" ? "/" : raw.replace(/\/$/, "");
  const [head, id] = path.split("/").filter(Boolean);
  const num = id != null && id !== "" && Number.isFinite(Number(id)) ? Number(id) : null;

  switch (head) {
    case undefined:
      return { name: "home" };
    case "settings":
      return { name: "settings" };
    case "bestiary":
      return id ? { name: "bestiary", monsterId: decodeURIComponent(id) } : { name: "bestiary" };
    case "arena":
      return { name: "arena" };
    case "admin":
      return { name: "admin" };
    case "content":
      return num != null ? { name: "custom-content", editContentId: num } : { name: "custom-content" };
    case "campaign":
      return num != null ? { name: "campaign", campaignId: num } : { name: "home" };
    case "character":
      return num != null
        ? { name: "character", characterId: num, back: { name: "home" } }
        : { name: "home" };
    case "new":
      return { name: "create-character", campaignId: num, back: { name: "home" } };
    case "studio": {
      const tab = id === "npcs" || id === "images" || id === "history" || id === "characters" ? id : "characters";
      return { name: "studio", tab };
    }
    case "gallery":
      return num != null ? { name: "gallery", imageId: num } : { name: "gallery" };
    default:
      return { name: "home" };
  }
}

export type HistoryMark = { app?: boolean; canBack?: boolean };

export function historyMark(): HistoryMark {
  return (history.state ?? {}) as HistoryMark;
}
