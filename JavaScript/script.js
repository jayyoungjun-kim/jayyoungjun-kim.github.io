import { homeIntroMarkup } from './home-intro.js?links=2';
import { mountProjectGrid } from './project-grid.js';

const text = "Founder and Director of Product Design at Simple Complex. Design educator focused on interaction design, UX, UI, and AX, with teaching experience at Yonsei University, Kaywon University of Art and Design, and Phi Institute of Design.";
const introLinks = [{"start":42,"end":56,"url":"https://simplecomplexstudio.com/"},{"start":209,"end":232,"url":"https://www.phi.design/programs/courses/beautiful-interface"}];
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
