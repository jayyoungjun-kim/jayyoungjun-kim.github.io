import {parseFragment} from 'parse5';
import {plainRich,cleanRich} from './rich-text.js';
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const graphemes=new Intl.Segmenter();
export function readNewsTitle(html){
 const root=parseFragment(html);let link;
 const walk=n=>{if(n.tagName==='a'&&!link)link=n;for(const child of n.childNodes||[])walk(child);};walk(root);
 return {title:plainRich(html).trim().replace(link?/\s*↗\s*$/:/$^/,''),href:link?.attrs.find(a=>a.name==='href')?.value||''};
}
export function newsTitleHTML(title,href){
 href=href.trim();
 if(!href)return escape(title);
 title=title.trimEnd();
 // Keep the final character and arrow together without preventing the title from wrapping.
 const ending=graphemes.segment(title).containing(title.length-1)?.index??title.length;
 return '<a href="'+escape(href)+'" target="_blank" rel="noreferrer">'+escape(title.slice(0,ending))+
  '<span class="news-title-ending">'+escape(title.slice(ending))+'&nbsp;<span class="outbound-link" aria-hidden="true">↗</span></span></a>';
}
export function normalizeNewsTitle(html){
 const {title,href}=readNewsTitle(cleanRich(html));
 return newsTitleHTML(title,href);
}
