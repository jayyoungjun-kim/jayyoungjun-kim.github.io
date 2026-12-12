import { normalizeIntroLinks, validIntroLink } from '../JavaScript/home-intro.js';

let selectionEvents;
export function disposeHomeIntroEditor() {
  selectionEvents?.abort();
  selectionEvents = undefined;
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function button(text, onclick) {
  const node = element('button', '', text);
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

function readEditor(editor) {
  let text = '';
  const links = [];
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.data;
      return;
    }
    const start = text.length;
    for (const child of node.childNodes) visit(child);
    if (node.dataset?.introLink && start < text.length) {
      links.push({start, end:text.length, url:node.dataset.introLink});
    }
  }
  visit(editor);
  return {text, links:normalizeIntroLinks(text,links)};
}

function drawEditor(editor, {text, links}) {
  let endOfPrevious = 0;
  const parts = [];
  for (const {start,end,url} of links) {
    parts.push(document.createTextNode(text.slice(endOfPrevious,start)));
    const span = element('span','intro-inline-link',text.slice(start,end));
    span.dataset.introLink = url;
    span.title = url;
    parts.push(span);
    endOfPrevious = end;
  }
  parts.push(document.createTextNode(text.slice(endOfPrevious)));
  editor.replaceChildren(...parts);
}

function selectionIn(editor) {
  const selection = document.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(range.startContainer,range.startOffset);
  const start = prefix.toString().length;
  const node = range.startContainer;
  const link = (node.nodeType===Node.ELEMENT_NODE?node:node.parentElement)?.closest('[data-intro-link]');
  if (link) prefix.setEndBefore(link);
  return {start,end:start+range.toString().length,linkStart:link?prefix.toString().length:null};
}

function restoreSelection(editor, {start,end}) {
  editor.focus();
  const walker = document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0, started = false, node;
  while ((node = walker.nextNode())) {
    const next = offset + node.length;
    if (!started && start <= next) {
      range.setStart(node,start-offset);
      started = true;
    }
    if (started && end <= next) {
      range.setEnd(node,end-offset);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    offset = next;
  }
}

export function renderHomeIntroEditor(host, fields, changes, update, readOnly) {
  disposeHomeIntroEditor();
  const originalText = fields.find(field=>field.id==='intro').value;
  const originalLinks = fields.find(field=>field.id==='intro-links').value;
  const panel = element('section','project-panel');
  const editor = element('div','rich-editor intro-rich-editor');
  editor.contentEditable = String(!readOnly);
  editor.lang = 'en';
  editor.setAttribute('role','textbox');
  editor.setAttribute('aria-label','영어 소개 문구');
  editor.setAttribute('aria-readonly',String(readOnly));
  drawEditor(editor,{text:changes.intro??originalText,links:JSON.parse(changes['intro-links']??originalLinks)});

  panel.append(element('h2','','영어 소개'));
  host.className = 'home-intro-editor';
  host.replaceChildren(panel);

  if (readOnly) {
    panel.append(editor);
    return;
  }

  let selection = null, dialogRange, editing;
  const toolbar = element('div','rich-toolbar');
  toolbar.setAttribute('role','group');
  toolbar.setAttribute('aria-label','본문 링크 편집');
  const linkButton = button('링크 추가',openLinkDialog);
  const unlinkButton = button('링크 해제',unlink);
  for (const control of [linkButton,unlinkButton]) control.onmousedown = event=>event.preventDefault();
  toolbar.append(linkButton,unlinkButton);

  const help = element('p','muted intro-link-help','본문에서 문구를 선택해 링크를 추가하거나, 연결된 문구에 커서를 두고 링크를 수정·해제하세요.');
  help.id = 'intro-link-help';
  editor.setAttribute('aria-describedby',help.id);

  const dialog = element('dialog');
  dialog.setAttribute('aria-labelledby','intro-link-heading');
  const form = element('form');
  const heading = element('h2');
  heading.id = 'intro-link-heading';
  const linkText = element('p','intro-link-selection');
  const label = element('label','project-field','웹 주소');
  const url = element('input');
  url.type='url';
  url.required=true;
  url.maxLength=4096;
  url.placeholder='https://';
  label.append(url);
  const actions = element('div','actions');
  const submit = element('button','primary','적용');
  submit.type='submit';
  actions.append(button('취소',closeLinkDialog),submit);
  form.append(heading,linkText,label,actions);
  dialog.append(form);
  panel.append(toolbar,editor,help,dialog);

  function linksInSelection(links) {
    if (!selection) return [];
    const {start,end,linkStart} = selection;
    return links.filter(link => start===end
      ? link.start===linkStart
      : link.start<end && link.end>start);
  }

  function updateToolbar() {
    selection = selectionIn(editor) ?? selection;
    const {links} = readEditor(editor);
    const touched = linksInSelection(links);
    editing = touched.length===1 && touched[0].start<=selection.start && touched[0].end>=selection.end
      ? touched[0] : null;
    linkButton.textContent = editing ? '링크 수정' : '링크 추가';
    linkButton.disabled = !editing && (!selection || selection.start===selection.end);
    unlinkButton.disabled = !touched.length;
  }

  function changed() {
    const {text,links} = readEditor(editor);
    const serialized = JSON.stringify(links);
    if (text===originalText && serialized===originalLinks) {
      delete changes.intro;
      delete changes['intro-links'];
    } else {
      if (text===originalText) delete changes.intro;
      else changes.intro = text;
      changes['intro-links'] = serialized;
    }
    updateToolbar();
    update();
  }

  function openLinkDialog() {
    updateToolbar();
    if (linkButton.disabled) return;
    const {text} = readEditor(editor);
    dialogRange = {...(editing ?? selection)};
    heading.textContent = editing ? '링크 수정' : '링크 추가';
    linkText.textContent = text.slice(dialogRange.start,dialogRange.end);
    url.value = editing?.url ?? '';
    url.setCustomValidity('');
    dialog.showModal();
    url.focus();
    url.select();
  }

  function closeLinkDialog() {
    dialog.close();
    restoreSelection(editor,dialogRange);
    updateToolbar();
  }

  function unlink() {
    updateToolbar();
    const data = readEditor(editor);
    const touched = linksInSelection(data.links);
    if (!touched.length) return;
    drawEditor(editor,{...data,links:data.links.filter(link=>!touched.includes(link))});
    restoreSelection(editor,selection);
    changed();
  }

  url.oninput = ()=>url.setCustomValidity('');
  form.onsubmit = event=>{
    event.preventDefault();
    const address = url.value.trim();
    if (!validIntroLink(address)) {
      url.setCustomValidity('http:// 또는 https://로 시작하는 웹 주소를 입력해 주세요.');
      url.reportValidity();
      return;
    }
    const {start,end} = dialogRange;
    const {text,links} = readEditor(editor);
    // Retain parts of existing links outside the newly selected range.
    const remaining = links.flatMap(link=>{
      if (link.end<=start || link.start>=end) return [link];
      const fragments = [];
      if (link.start<start) fragments.push({...link,end:start});
      if (link.end>end) fragments.push({...link,start:end});
      return fragments;
    });
    const updated = normalizeIntroLinks(text,[...remaining,{start,end,url:address}]);
    drawEditor(editor,{text,links:updated});
    closeLinkDialog();
    changed();
  };
  dialog.oncancel = event=>{
    event.preventDefault();
    closeLinkDialog();
  };

  editor.oninput = changed;
  editor.onpaste = event=>{
    event.preventDefault();
    document.execCommand('insertText',false,event.clipboardData.getData('text/plain').replace(/\r?\n/g,' '));
  };
  editor.ondrop = event=>event.preventDefault();
  editor.onbeforeinput = event=>{
    if (event.inputType.startsWith('format') || ['insertParagraph','insertLineBreak'].includes(event.inputType)) {
      event.preventDefault();
    }
  };
  editor.onkeydown = event=>{
    if ((event.metaKey||event.ctrlKey) && event.key.toLowerCase()==='k') {
      event.preventDefault();
      openLinkDialog();
    }
  };
  selectionEvents = new AbortController();
  document.addEventListener('selectionchange',()=>{
    if (editor.isConnected && !dialog.open && selectionIn(editor)) updateToolbar();
  },{signal:selectionEvents.signal});
  updateToolbar();
}
