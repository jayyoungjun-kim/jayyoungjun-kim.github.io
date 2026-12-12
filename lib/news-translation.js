import { requireValue } from './errors.js';

const fieldLimits = {
  dateKo:100, dateEn:300, titleKo:180, titleEn:720,
  bodyKo:12000, bodyEn:48000, hrefKo:4096, hrefEn:4096,
};
const englishFields = [['dateKo','dateEn'],['titleKo','titleEn'],['bodyKo','bodyEn']];
export const newsTranslationLimits = Object.fromEntries(englishFields.map(([ko,en])=>[en,fieldLimits[ko]]));
const hangul = /\p{Script=Hangul}/u;

export function normalizeNews(input) {
  const news = {};
  for (const [key,limit] of Object.entries(fieldLimits)) {
    const value = input[key] ?? '';
    requireValue(typeof value==='string'&&value.length<=limit,422,'News 입력값을 확인해 주세요.');
    news[key] = value.trim();
  }
  requireValue(news.dateKo,422,'날짜를 입력해 주세요.');
  requireValue(news.titleKo||news.titleEn,422,'한국어 또는 English 제목을 입력해 주세요.');
  return news;
}

export function newsNeedingTranslation(news) {
  return Object.fromEntries(englishFields.flatMap(([ko,en])=>
    !news[en]?.trim()&&hangul.test(news[ko]) ? [[en,news[ko]]] : []));
}

export async function completeNewsEnglish(input, translate) {
  const news = normalizeNews(input);
  const pending = newsNeedingTranslation(news);
  if (Object.keys(pending).length) {
    const translated = await translate(pending);
    for (const [key,original] of Object.entries(pending)) {
      const value = typeof translated?.[key]==='string' ? translated[key].trim() : '';
      requireValue(value&&value!==original&&value.length<=fieldLimits[key],502,
        '영어 번역을 완료하지 못했습니다. 다시 시도하거나 영어를 직접 입력해 주세요.');
      news[key] = value;
    }
  }
  if (!input.titleEn?.trim()&&!news.hrefEn) news.hrefEn = news.hrefKo;
  return news;
}
