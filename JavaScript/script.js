import { homeIntroMarkup } from './home-intro.js?links=1';
import { mountProjectGrid } from './project-grid.js';

const text = 'Founder and Director of Product Design at Simple Complex. Design educator focused on interaction design, UX, UI, and AX, with teaching experience at Yonsei University, Kaywon University of Art and Design, and Phi Design School.';
const introLinks = {"Simple Complex":"https://simplecomplexstudio.com/","Phi Design School":"https://www.phi.design/programs/courses/beautiful-interface"};
const target = document.querySelector('.main-header-title');
if (target) target.innerHTML = homeIntroMarkup(text, introLinks);
let projectGrid = mountProjectGrid(document);
document.addEventListener('portfolio:home-updated', () => {
  projectGrid?.cancelMotion();
  projectGrid = mountProjectGrid(document);
});
window.addEventListener('pagehide', () => projectGrid?.cancelMotion());
window.addEventListener('pageshow', () => {
  // The browser can restore radio state after the page's scripts have run.
  window.requestAnimationFrame(() => projectGrid?.restoreFilter());
});
