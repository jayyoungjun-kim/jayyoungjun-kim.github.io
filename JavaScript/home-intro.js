const links = {
  'Simple Complex': 'https://simplecomplexstudio.com/',
  'Phi Design School': 'https://www.phi.design/programs/courses/beautiful-interface',
};

export function homeIntroMarkup(text) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return escaped.replace(/\b(?:Simple Complex|Phi Design School)\b/g,
    name => `<a href="${links[name]}" target="_blank" rel="noopener noreferrer">${name}&#8288;<span class="outbound-link" aria-hidden="true">↗</span></a>`);
}
