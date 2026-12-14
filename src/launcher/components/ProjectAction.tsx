import { useState } from "react";
import type { LauncherProject } from "../types";
import LauncherIcon from "./LauncherIcon";

type ProjectActionProps = {
  project: LauncherProject;
};

export default function ProjectAction({ project }: ProjectActionProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const hostname = new URL(project.url).hostname;

  return (
    <div className="launcher-project-action">
      <a className="launcher-action" href={project.url} rel="noopener noreferrer" target="_blank">
        <span>{project.actionLabel}</span><svg aria-hidden="true" fill="none" viewBox="0 0 32 32" stroke="currentColor" strokeWidth="2"><path d="M3 16h24m-9-9 9 9-9 9" /></svg>
      </a>
      <button
        aria-expanded={detailsOpen}
        aria-label={`${detailsOpen ? "隐藏" : "显示"} ${project.name} 详情`}
        className="launcher-project-action__details-toggle"
        onClick={() => setDetailsOpen((isOpen) => !isOpen)}
        type="button"
      >
        <LauncherIcon name="info" />
      </button>
      {detailsOpen && (
        <section aria-label={`${project.name} 详情`} className="launcher-project-action__details">
          <strong>{project.name}</strong>
          <p>{project.description}</p>
          {(project.id === "ark" || project.id === "world") && <p>ARK / WORLD 使用同一世界档案，仅呈现方式不同</p>}
          <span>{hostname}</span>
        </section>
      )}
    </div>
  );
}
