import type { LauncherProject } from "../types";

type ProjectIdentityProps = {
  project: LauncherProject;
};

export default function ProjectIdentity({ project }: ProjectIdentityProps) {
  return (
    <section className="launcher-identity" aria-label={`${project.code} 项目预览`}>
      <h1 aria-label={project.name}>
        {project.code}
      </h1>
      <p className="launcher-identity__description">{project.description}</p>
    </section>
  );
}
