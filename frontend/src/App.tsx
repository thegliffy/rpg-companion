import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext";
import { AuthPage } from "./pages/AuthPage";
import { CampaignList } from "./pages/CampaignList";
import { CampaignDashboard } from "./pages/CampaignDashboard";
import { CharacterSheetPage } from "./pages/CharacterSheetPage";
import { CharacterCreationWizard } from "./pages/CharacterCreationWizard";
import { AdminPanel } from "./pages/AdminPanel";
import { CustomContentManager } from "./pages/CustomContentManager";
import { BestiaryPage } from "./pages/BestiaryPage";
import { ArenaPage } from "./pages/ArenaPage";
import { SharedCharacterPage } from "./pages/SharedCharacterPage";
import { AiStudioPage } from "./pages/AiStudioPage";
import { GalleryPage } from "./pages/GalleryPage";
import { BrandLockup } from "./components/BrandMark";
import { historyMark, parseHash, toHash, type View } from "./nav";

export type { View };

const APP_VERSION = import.meta.env.VITE_APP_VERSION ?? "dev";
const GIT_SHA = import.meta.env.VITE_GIT_SHA ?? "dev";

function App() {
  const { user, loading, logout } = useAuth();
  const [view, setView] = useState<View>(() => parseHash(window.location.hash));

  useEffect(() => {
    const mark = historyMark();
    if (!window.location.hash) {
      history.replaceState({ app: true }, "", "#/");
    } else if (!mark.app) {
      history.replaceState({ app: true, canBack: mark.canBack }, "", window.location.hash);
    }
    const onPop = () => setView(parseHash(window.location.hash));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openView(next: View) {
    const hash = toHash(next);
    if (window.location.hash !== hash) {
      history.pushState({ app: true, canBack: true }, "", hash);
    }
    setView(next);
  }

  function replaceView(next: View, canBack = false) {
    history.replaceState({ app: true, canBack }, "", toHash(next));
    setView(next);
  }

  /** In-app Back. Uses the browser history when this screen was opened from another,
   * otherwise replaces the current hash with a sensible parent. */
  function retreat(fallback: View) {
    if (historyMark().canBack) history.back();
    else replaceView(fallback);
  }

  // Public share links (/c/:token) bypass auth entirely -- checked before the loading/auth gates
  // below so an anonymous visitor never sees (or needs) the login page.
  const shareMatch = window.location.pathname.match(/^\/c\/([^/]+)\/?$/);
  if (shareMatch) return <SharedCharacterPage token={shareMatch[1]} />;

  if (loading) return <div className="boot">Opening the book…</div>;
  if (!user) return <AuthPage />;

  const shown: View =
    view.name === "admin" && user.role !== "admin"
      ? { name: "home" }
      : view.name === "custom-content" && user.role === "player"
        ? { name: "home" }
        : view;

  const playActive =
    shown.name === "home" ||
    shown.name === "campaign" ||
    shown.name === "character" ||
    shown.name === "create-character";

  return (
    <div className="app-frame">
      <header className="no-print app-header">
        <button type="button" className="brand-home" onClick={() => openView({ name: "home" })}>
          <BrandLockup />
        </button>
        <div className="app-header__session">
          <span className="user-chip">{user.username}</span>
          <button className="btn" onClick={() => logout()}>
            Log out
          </button>
        </div>
        <nav className="app-header__nav" aria-label="Primary">
          <button className={`btn${playActive ? " btn--active" : ""}`} onClick={() => openView({ name: "home" })}>
            Home
          </button>
          <button
            className={`btn${shown.name === "bestiary" ? " btn--active" : ""}`}
            onClick={() => openView({ name: "bestiary" })}
          >
            Bestiary
          </button>
          <button className={`btn${shown.name === "arena" ? " btn--active" : ""}`} onClick={() => openView({ name: "arena" })}>
            Arena
          </button>
          <button className={`btn${shown.name === "studio" ? " btn--active" : ""}`} onClick={() => openView({ name: "studio" })}>
            AI Studio
          </button>
          <button className={`btn${shown.name === "gallery" ? " btn--active" : ""}`} onClick={() => openView({ name: "gallery" })}>
            Gallery
          </button>
          {(user.role === "dm" || user.role === "admin") && (
            <button
              className={`btn${shown.name === "custom-content" ? " btn--active" : ""}`}
              onClick={() => openView({ name: "custom-content" })}
            >
              Custom content
            </button>
          )}
          {user.role === "admin" && (
            <button className={`btn${shown.name === "admin" ? " btn--active" : ""}`} onClick={() => openView({ name: "admin" })}>
              Admin
            </button>
          )}
          <button
            className={`btn${shown.name === "settings" ? " btn--active" : ""}`}
            onClick={() => openView({ name: "settings" })}
          >
            Settings
          </button>
        </nav>
      </header>

      <main className="app-main">
        {shown.name === "home" && (
          <CampaignList
            onOpenMonster={(monsterId) => openView({ name: "bestiary", monsterId })}
            onOpenCampaign={(campaignId) => openView({ name: "campaign", campaignId })}
            onOpenCharacter={(characterId) =>
              openView({ name: "character", characterId, back: { name: "home" } })
            }
            onCreateCharacter={() =>
              openView({ name: "create-character", campaignId: null, back: { name: "home" } })
            }
            onOpenContent={() => openView({ name: "custom-content" })}
          />
        )}
        {shown.name === "settings" && (
          <CampaignList
            onOpenMonster={(monsterId) => openView({ name: "bestiary", monsterId })}
            initialTab="settings"
            onOpenCampaign={(campaignId) => openView({ name: "campaign", campaignId })}
            onOpenCharacter={(characterId) =>
              openView({ name: "character", characterId, back: { name: "home" } })
            }
            onCreateCharacter={() =>
              openView({ name: "create-character", campaignId: null, back: { name: "home" } })
            }
            onOpenContent={() => openView({ name: "custom-content" })}
          />
        )}
        {shown.name === "campaign" && (
          <CampaignDashboard
            onOpenMonster={(monsterId) => openView({ name: "bestiary", monsterId })}
            campaignId={shown.campaignId}
            onBack={() => retreat({ name: "home" })}
            onOpenCharacter={(characterId) =>
              openView({ name: "character", characterId, back: { name: "campaign", campaignId: shown.campaignId } })
            }
            onCreateCharacter={() =>
              openView({
                name: "create-character",
                campaignId: shown.campaignId,
                back: { name: "campaign", campaignId: shown.campaignId },
              })
            }
            onOpenContent={() => openView({ name: "custom-content", back: { name: "campaign", campaignId: shown.campaignId } })}
          />
        )}
        {shown.name === "character" && (
          <CharacterSheetPage
            characterId={shown.characterId}
            onBack={() => retreat(shown.back)}
            onDuplicated={(characterId) =>
              openView({ name: "character", characterId, back: shown.back })
            }
          />
        )}
        {shown.name === "create-character" && (
          <CharacterCreationWizard
            campaignId={shown.campaignId}
            onDone={(characterId) =>
              characterId === null
                ? retreat(shown.back)
                : replaceView({ name: "character", characterId, back: shown.back }, true)
            }
          />
        )}
        {shown.name === "admin" && (
          <AdminPanel
            onBack={() => retreat({ name: "home" })}
            onOpenCharacter={(characterId) =>
              openView({ name: "character", characterId, back: { name: "admin" } })
            }
            onEditContent={(editContentId) =>
              openView({ name: "custom-content", editContentId, back: { name: "admin" } })
            }
          />
        )}
        {shown.name === "custom-content" && (
          <CustomContentManager
            onBack={() => retreat(shown.back ?? { name: "home" })}
            editContentId={shown.editContentId}
          />
        )}
        {shown.name === "bestiary" && (
          <BestiaryPage initialMonsterId={shown.monsterId} onBack={() => retreat({ name: "home" })} />
        )}
        {shown.name === "arena" && <ArenaPage onBack={() => retreat({ name: "home" })} />}
        {shown.name === "studio" && (
          <AiStudioPage
            tab={shown.tab ?? "characters"}
            onTab={(tab) => openView({ name: "studio", tab })}
            onOpenGallery={() => openView({ name: "gallery" })}
            onOpenCharacter={(characterId) => openView({ name: "character", characterId, back: { name: "studio", tab: shown.tab } })}
          />
        )}
        {shown.name === "gallery" && (
          <GalleryPage
            imageId={shown.imageId}
            onOpenImage={(id) => openView({ name: "gallery", imageId: id })}
            onCloseImage={() => openView({ name: "gallery" })}
            onOpenCharacter={(characterId) =>
              openView({ name: "character", characterId, back: shown.imageId != null ? { name: "gallery", imageId: shown.imageId } : { name: "gallery" } })
            }
            onOpenCampaign={(campaignId) => openView({ name: "campaign", campaignId })}
            onOpenContent={(editContentId) =>
              openView({ name: "custom-content", editContentId, back: shown.imageId != null ? { name: "gallery", imageId: shown.imageId } : { name: "gallery" } })
            }
            onUseInStudio={() => openView({ name: "studio", tab: "images" })}
          />
        )}
      </main>

      <footer className="no-print app-footer">
        RPG Companion v{APP_VERSION} · {GIT_SHA}
      </footer>
    </div>
  );
}

export default App;
