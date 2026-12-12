export function renderHomeIntroEditor(host, fields, changes, update, readOnly) {
  function element(tag, className, content) {
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(content)node.textContent=content;
    return node;
  }
  function field(data) {
    const label=element('label','project-field');
    const control=element(data.url?'input':'textarea');
    label.append(element('span','',data.url?data.label+' 링크 주소':'영어 소개 문구'),control);
    if(data.url) {
      control.type='url';
      control.maxLength=4096;
      control.spellcheck=false;
    } else {
      control.rows=7;
      control.lang='en';
    }
    control.value=changes[data.id]??data.value;
    control.readOnly=readOnly;
    control.oninput=()=>{
      if(control.value===data.value)delete changes[data.id];
      else changes[data.id]=control.value;
      update();
    };
    return label;
  }
  const summary=element('section','project-panel');
  const links=element('section','project-panel');
  const text=fields.find(data=>data.id==='intro');
  summary.append(element('h2','','영어 소개'),field(text));
  links.append(element('h2','','본문 링크'),
    element('p','muted','소개 문구의 같은 이름에 연결됩니다. 주소를 비우면 이름만 표시됩니다.'),
    ...fields.filter(data=>data.url).map(field));
  host.className='home-intro-editor';
  host.replaceChildren(summary,links);
}
