const defaultLinks = {
  'Simple Complex': 'https://simplecomplexstudio.com/',
  'Phi Design School': 'https://www.phi.design/programs/courses/beautiful-interface',
};
const textLine = /^const text = ('[^']*'|"(?:\\.|[^"\\])*");/m;
const linksLine = /^const introLinks = (.+);$/m;

export function validIntroLink(url) {
  if(typeof url!=='string'||url.length>4096||!/^https?:\/\//i.test(url)||/[\s\\\u0000-\u001f\u007f]/.test(url))return false;
  try {
    const address = new URL(url);
    return !!address.hostname && !address.username && !address.password;
  } catch {
    return false;
  }
}

export function normalizeIntroLinks(text, config = defaultLinks) {
  // Older sources assign a URL to every occurrence of each organization name.
  if (!Array.isArray(config)) {
    return [...text.matchAll(/\b(?:Simple Complex|Phi Design School)\b/g)]
      .filter(match => validIntroLink(config?.[match[0]]))
      .map(match => ({start:match.index,end:match.index+match[0].length,url:config[match[0]]}));
  }
  const links = [];
  let endOfPrevious = 0;
  for (const link of [...config].sort((a,b) => a?.start - b?.start)) {
    const { start, end, url } = link || {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < endOfPrevious || start >= end ||
      end > text.length || !text.slice(start,end).trim() || !validIntroLink(url)) continue;
    links.push({start,end,url});
    endOfPrevious = end;
  }
  return links;
}

export function readHomeIntro(source) {
  const textMatch = textLine.exec(source);
  const linksMatch = linksLine.exec(source);
  if(!textMatch)return null;
  try {
    const text = textMatch[1].startsWith('"') ? JSON.parse(textMatch[1]) : textMatch[1].slice(1,-1);
    const config = linksMatch ? JSON.parse(linksMatch[1]) : defaultLinks;
    return {text,links:normalizeIntroLinks(text,config),config,textMatch,linksMatch};
  } catch {
    return null;
  }
}

const escapeText = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export function homeIntroMarkup(text, config) {
  let markup = '', endOfPrevious = 0;
  for (const {start,end,url} of normalizeIntroLinks(text,config)) {
    const href = escapeText(url).replaceAll('"','&quot;');
    markup += escapeText(text.slice(endOfPrevious,start))
      + `<a href="${href}" target="_blank" rel="noopener noreferrer">${escapeText(text.slice(start,end))}&#8288;<span class="outbound-link" aria-hidden="true">↗</span></a>`;
    endOfPrevious = end;
  }
  return markup + escapeText(text.slice(endOfPrevious));
}
