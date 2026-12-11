import { homeIntroMarkup } from './home-intro.js';
import { mountProjectGrid } from './project-grid.js';

const text = 'Founder and Director of Product Design at Simple Complex. Design educator focused on interaction design, UX, UI, and AX, with teaching experience at Yonsei University, Kaywon University of Art and Design, and Phi Design School.';
const target = document.querySelector('.main-header-title');
if (target) target.innerHTML = homeIntroMarkup(text);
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
