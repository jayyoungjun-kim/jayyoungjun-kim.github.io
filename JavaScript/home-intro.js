export const HOME_INTRO_LINKS = [
  { id: 'intro-simple-complex', label: 'Simple Complex', url: 'https://simplecomplexstudio.com/' },
  { id: 'intro-phi-design-school', label: 'Phi Design School', url: 'https://www.phi.design/programs/courses/beautiful-interface' },
];

const defaults = Object.fromEntries(HOME_INTRO_LINKS.map(({label,url}) => [label,url]));
const textLine = /^const text = ('[^']*'|"(?:\\.|[^"\\])*");/m;
const linksLine = /^const introLinks = (\{[^\r\n]*\});/m;

export function validIntroLink(url) {
  if(typeof url!=='string'||!/^https?:\/\//i.test(url)||/[\s\\\u0000-\u001f\u007f]/.test(url))return false;
  try {
    const address = new URL(url);
    return !!address.hostname && !address.username && !address.password;
  } catch {
    return false;
  }
}

export function readHomeIntro(source) {
  const textMatch = textLine.exec(source);
  const linksMatch = linksLine.exec(source);
  if(!textMatch)return null;
  try {
    const text = textMatch[1].startsWith('"') ? JSON.parse(textMatch[1]) : textMatch[1].slice(1,-1);
    const configured = linksMatch ? JSON.parse(linksMatch[1]) : {};
    const links = Object.fromEntries(HOME_INTRO_LINKS.map(({label,url}) =>
      [label,typeof configured?.[label]==='string'?configured[label]:url]));
    return { text, links, textMatch, linksMatch };
  } catch {
    return null;
  }
}

const escapeText = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function homeIntroMarkup(text, links = defaults) {
  return escapeText(text).replace(/\b(?:Simple Complex|Phi Design School)\b/g,name => {
    const url = links[name];
    if (!validIntroLink(url)) return name;
    const href = escapeText(url).replaceAll('"','&quot;');
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${name}&#8288;<span class="outbound-link" aria-hidden="true">↗</span></a>`;
  });
}
