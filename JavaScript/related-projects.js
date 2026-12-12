import { renderRelatedProjects } from './related-projects-view.js';

const home = new URL('../index.html', import.meta.url);
let mountedProject;
let dispose;

async function mountRelatedProjects() {
  const project = document.querySelector('.project-container[data-project-category]');
  if (!project || project === mountedProject) return;
  mountedProject = project;
  dispose?.();

  try {
    const response = await fetch(home);
    if (!response.ok || !project.isConnected) return;
    const source = new DOMParser().parseFromString(await response.text(), 'text/html');
    dispose = renderRelatedProjects(project, source.querySelector('.home-project-grid'), home, location.pathname);
  } catch {
    // The existing project links remain available if the catalog cannot be loaded.
  }
}

mountRelatedProjects();
document.addEventListener('portfolio:project-updated', mountRelatedProjects);
