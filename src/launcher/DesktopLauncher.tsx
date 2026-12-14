import { lazy, Suspense, useEffect, useState } from "react";
import type { LauncherProject } from "./types";
import { launcherProjects } from "./config";

const LazyLauncherApp = lazy(() => import("./LauncherApp"));

function LoadingScreen() {
  const [timedOut, setTimedOut] = useState(false);
  const selected = new URLSearchParams(window.location.search).get("project");
  const { media } = launcherProjects.find(project => project.id === selected) ?? launcherProjects[0];

  useEffect(() => {
    const id = window.setTimeout(() => setTimedOut(true), 5000);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="launcher-loading" role="status" aria-label="正在加载启动器">
      <img src={media.kind === "video" ? media.poster : media.src} alt="" />
      {timedOut && (
        <nav aria-label="直接访问项目">
          {launcherProjects.map(project => (
            <a key={project.id} href={project.url} target="_blank" rel="noopener noreferrer">
              {project.actionLabel} ↗
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function DesktopLauncher({ arkFeeds }: { arkFeeds?: LauncherProject["feeds"] }) {
  const [allowed, setAllowed] = useState(() => window.matchMedia("(min-width: 900px)").matches);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 900px)");
    const sync = () => setAllowed(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  if (!allowed) return null;

  return (
    <Suspense fallback={<LoadingScreen />}>
      <LazyLauncherApp arkFeeds={arkFeeds} />
    </Suspense>
  );
}
