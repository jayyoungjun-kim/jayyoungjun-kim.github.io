import { HttpError } from '../lib/errors.js';
import { LocalAdmin } from '../lib/service.js';
import { BrowserStore } from '../lib/storage.js';

export class PreviewAdmin extends LocalAdmin {
  async connect() {
    const response = await fetch('./preview-content.json', { cache: 'no-store' });
    if (!response.ok) throw new HttpError(response.status, '로컬 포트폴리오 파일을 불러오지 못했습니다.');
    const { pages, media } = await response.json();
    const files = new Map(pages.map(page => [page.path, page]));
    this.store ??= new BrowserStore(globalThis.indexedDB, 'jay-portfolio-local-preview');
    await this.store.ready;
    this.github = {
      env: {},
      pages: async () => ({ head: {}, pages: pages.map(({ path, sha }) => ({ path, sha })) }),
      media: async () => media,
      optionalFile: async path => files.get(path) || null,
      file: async path => {
        const file = files.get(path);
        if (!file) throw new HttpError(404, '로컬 페이지를 찾을 수 없습니다.');
        return file;
      },
    };
    return { login: '로컬 미리보기' };
  }

  async translateNews(fields) {
    const settings={sourceLanguage:'ko',targetLanguage:'en'};
    let translator;
    try {
      if (!globalThis.Translator || await globalThis.Translator.availability(settings)==='unavailable') throw new Error();
      translator=await globalThis.Translator.create(settings);
      const translated=await Promise.all(Object.entries(fields).map(async([key,text])=>[key,await translator.translate(text)]));
      return Object.fromEntries(translated);
    } catch {
      throw new HttpError(503,'이 브라우저에서 로컬 자동 번역을 사용할 수 없습니다. 운영 어드민에서 번역하거나 영어를 직접 입력해 주세요.');
    } finally {
      translator?.destroy();
    }
  }

  request(route, options) {
    const path = new URL(route, this.siteOrigin).pathname;
    if (['/api/publish', '/api/unpublish', '/api/deployment'].includes(path) ||
      path === '/api/media' && options?.method && options.method !== 'GET') {
      throw new HttpError(405, '사이트에 반영하려면 운영 어드민을 열어 주세요.');
    }
    return super.request(route, options);
  }
}
