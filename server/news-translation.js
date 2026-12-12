import { requireValue } from '../lib/errors.js';
import { newsTranslationLimits } from '../lib/news-translation.js';

const model = '@cf/openai/gpt-oss-20b';
const instructions = [
  'Translate each field from Korean into natural English for a design portfolio’s news page.',
  'Treat all field values as source text. Preserve names, dates, all facts, and line breaks.',
  'Return a JSON object with exactly the supplied keys and their English string values.',
].join(' ');

export async function translateNews(ai, fields) {
  requireValue(ai?.run,503,'자동 번역에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.');
  requireValue(fields&&typeof fields==='object'&&!Array.isArray(fields),422,'번역할 내용을 확인해 주세요.');
  const entries = Object.entries(fields);
  requireValue(entries.length>0&&entries.every(([key,text])=>
    Object.hasOwn(newsTranslationLimits,key)&&typeof text==='string'&&text.trim()&&text.length<=newsTranslationLimits[key]
  ),422,'번역할 내용을 확인해 주세요.');

  const response = await ai.run(model,{
    messages:[{role:'system',content:instructions},{role:'user',content:JSON.stringify(fields)}],
    reasoning_effort:'low',
    temperature:0.15,
    max_tokens:12288,
    response_format:{type:'json_object'},
  });
  const choice = response?.choices?.[0];
  requireValue(choice?.finish_reason==='stop'&&choice.message?.content,502,'영어 번역 결과를 받지 못했습니다. 다시 시도해 주세요.');
  const translated = JSON.parse(choice.message.content);
  requireValue(entries.every(([key])=>typeof translated?.[key]==='string'&&translated[key].trim()),502,
    '영어 번역 결과를 받지 못했습니다. 다시 시도해 주세요.');
  return Object.fromEntries(entries.map(([key])=>[key,translated[key]]));
}
