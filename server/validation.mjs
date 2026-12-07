import { isIP } from 'node:net';
import { badRequest } from './errors.mjs';

export function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('Tuma taarifa katika muundo wa JSON object.');
  return value;
}

export function field(value, label, min, max) {
  if (typeof value !== 'string') throw badRequest(`${label}: andika maandishi yanayofaa.`);
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (cleaned.length < min || cleaned.length > max) throw badRequest(`${label}: tumia herufi ${min} hadi ${max}.`);
  return cleaned;
}

export function email(value) {
  const result = field(value, 'Barua pepe', 5, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(result)) throw badRequest('Andika barua pepe halali.');
  return result;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) throw badRequest('Nenosiri jipya liwe na herufi 12 hadi 128.');
  return value;
}

export function boolean(value, label) {
  if (typeof value !== 'boolean') throw badRequest(`${label}: chagua ndiyo au hapana.`);
  return value;
}

export function streamUrl(value) {
  const result = field(value, 'Anwani ya sauti', 0, 2048);
  if (!result) return '';
  try {
    const parsed = new URL(result);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash || !host.includes('.') || isIP(host.replace(/^\[|\]$/g, '')) || /(?:^|\.)(?:localhost|local|internal|lan|home|onion)$/.test(host)) throw new Error();
    return parsed.href;
  } catch { throw badRequest('Tumia anwani ya sauti ya HTTPS ya umma, bila jina la kuingia au nenosiri.'); }
}

export function station(value) {
  const input = object(value);
  const program = object(input.program);
  const timezone = field(input.timezone, 'Eneo la saa', 1, 80);
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); }
  catch { throw badRequest('Eneo la saa halitambuliki. Mfano: Africa/Dar_es_Salaam.'); }
  const result = {
    name: field(input.name, 'Jina la redio', 2, 80),
    mosqueName: field(input.mosqueName, 'Jina la msikiti', 2, 160),
    tagline: field(input.tagline, 'Maelezo mafupi', 0, 160),
    timezone,
    streamUrl: streamUrl(input.streamUrl),
    streamEnabled: boolean(input.streamEnabled, 'Matangazo'),
    commentsOpen: boolean(input.commentsOpen, 'Maoni'),
    announcement: field(input.announcement, 'Tangazo', 0, 500),
    program: {
      category: field(program.category, 'Aina ya mada', 0, 80),
      title: field(program.title, 'Kichwa cha mada', 2, 160),
      subtitle: field(program.subtitle, 'Maelezo ya mada', 0, 300)
    }
  };
  for (const [key, options] of Object.entries({ speakerIcon: ['mic', 'person', 'none'], topicIcon: ['topic', 'lesson', 'book', 'none'] })) {
    if (!(key in program)) continue;
    if (!options.includes(program[key])) throw badRequest('Chagua ikoni halali ya kipindi.');
    result.program[key] = program[key];
  }
  if ('showTopic' in program) result.program.showTopic = boolean(program.showTopic, 'Onyesha mada');
  if (result.streamEnabled && !result.streamUrl) throw badRequest('Weka anwani ya sauti kabla ya kuwezesha matangazo.');
  return result;
}

export function realDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function schedule(value) {
  const input = object(value);
  const start = field(input.start, 'Muda wa kuanza', 5, 5);
  const end = field(input.end, 'Muda wa kumaliza', 5, 5);
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) throw badRequest('Weka muda wa saa 24, na muda wa kumaliza uwe baada ya kuanza.');
  if (!['daily', 'weekly', 'date'].includes(input.recurrence)) throw badRequest('Chagua urudiaji wa ratiba unaotambulika.');
  const weekdays = Array.isArray(input.weekdays) ? [...new Set(input.weekdays)] : [];
  if (input.recurrence === 'weekly' && (!weekdays.length || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) throw badRequest('Chagua angalau siku moja ya wiki.');
  if (input.recurrence === 'date' && !realDate(input.date)) throw badRequest('Chagua tarehe halali ya ratiba.');
  return {
    title: field(input.title, 'Kichwa cha kipindi', 2, 160),
    speaker: field(input.speaker ?? '', 'Mzungumzaji', 0, 160),
    start, end, recurrence: input.recurrence,
    weekdays: input.recurrence === 'weekly' ? weekdays.sort() : [],
    date: input.recurrence === 'date' ? input.date : '',
    enabled: boolean(input.enabled, 'Hali ya ratiba')
  };
}

export function boundedInteger(value, fallback, min, max) {
  if (value === null || value === undefined || value === '') return fallback;
  if (!/^\d+$/.test(String(value))) throw badRequest('Namba ya ukurasa au kikomo si sahihi.');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw badRequest(`Namba iwe kati ya ${min} na ${max}.`);
  return number;
}

export function commentCursor(value) {
  if (value === null) return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(value);
  if (!match) throw badRequest('Kiungo cha maoni ya awali si sahihi.');
  return { date: match[1], id: match[2] };
}
