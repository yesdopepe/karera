const stop = /^(?:please\s+)?(?:stop|cancel|pause)(?:\s+(?:the |this )?(?:search|application|task))?[.!]?$/i;
const doNotSearch = /\b(?:don['’]t|do not|no need to|never)\s+(?:search|look|find)\b/i;
const acknowledgement = /^(?:ok(?:ay)?|thanks?(?: you)?|got it|cool|great)[.!]?$/i;
const outbound = /^(?:please )?(?:i (?:want|need) you to )?(?:send|submit|schedule|apply)\b/i;

export function controlTurn(text: string): "stop" | "acknowledgement" | "outbound" | null {
  if (stop.test(text) || doNotSearch.test(text)) return "stop";
  if (acknowledgement.test(text)) return "acknowledgement";
  if (outbound.test(text)) return "outbound";
  return null;
}
