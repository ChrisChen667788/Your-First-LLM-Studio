// Shared verbatim by the confirmation UI and the server. No free-form input.
export const probeLimits = {
  prompt: "Reply with only the number 7. Do not explain.",
  cap: 96,
  extended: 512,
} as const;
