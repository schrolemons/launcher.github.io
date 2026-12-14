import type { LauncherProject, ProjectId } from "../types";

type ProjectRailProps = {
  projects: LauncherProject[];
  activeId: ProjectId;
  onSelect: (id: ProjectId) => void;
};

export default function ProjectRail({ projects, activeId, onSelect }: ProjectRailProps) {
  return (
    <nav className="launcher-rail" aria-label="项目选择">
      {projects.map((project) => (
        <button
          key={project.id}
          className="launcher-rail__project"
          type="button"
          aria-label={`选择 ${project.code}`}
          aria-pressed={project.id === activeId}
          onClick={() => onSelect(project.id)}
        >
          {project.code}
        </button>
      ))}
    </nav>
  );
}
