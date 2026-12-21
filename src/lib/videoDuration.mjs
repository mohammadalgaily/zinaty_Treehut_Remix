// Only old records without an explicit duration may infer time from prose.
export function videoDuration(model, seconds, prompt) {
  const omni = model === 'gemini-omni-1.2-flash' || model === 'gemini-omni-flash-preview'
  if (!omni && !['seedance-2.5','seedance-2.0'].includes(model)) throw new RangeError('Unknown duration policy')
  const [min,max,fallback] = omni ? [3,15,10] : [4,30,18]
  if (seconds !== undefined) {
    if (!Number.isInteger(seconds) || seconds < min || seconds > max)
      throw new RangeError('Invalid durationSeconds for ' + model)
    return seconds
  }
  const text = typeof prompt === 'string' ? prompt : ''
  const explicit = text.match(/Final duration:\s*(\d+)\s*seconds?/i)
    || text.match(/Target duration:\s*(\d+)\s*seconds?/i)
    || text.match(/Generate a\s*(\d+)-second ad/i)
    || text.match(/(\d+)-second\s+(?:UGC|skincare|loop|video|ad)/i)
  const last = explicit || [...text.matchAll(/\[\d+:\d+\s*[–-]\s*\d+:(\d+)\]/g)].at(-1)
    || [...text.matchAll(/(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*(\d+(?:\.\d+)?)s\s*\|/g)].at(-1)
    || [...text.matchAll(/\[\d+\s*[–-]\s*(\d+)s\]/g)].at(-1)
  return Math.max(min, Math.min(max, Math.ceil(Number(last?.[1])) || fallback))
}
