export class RateLimitError extends Error {
 constructor(public retryAfter:number){super('Too many requests');}
}
export function limited(seconds:number):never {
 const retry=Number.isFinite(seconds)&&seconds>0?Math.ceil(seconds):60;
 window.dispatchEvent(new CustomEvent('vg-rate-limit',{detail:retry}));
 throw new RateLimitError(retry);
}
