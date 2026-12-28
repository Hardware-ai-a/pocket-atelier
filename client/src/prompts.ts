export const PROMPT_DECK = [
  "A lantern left burning in the rain",
  "Two cups of tea on a windowsill",
  "A cat asleep on an open sketchbook",
  "The last train home, seen from the platform",
  "A tiny greenhouse after watering",
  "Moonlight on a quiet harbor",
  "Breakfast for one, drawn from memory",
  "A paper boat in a city gutter-stream",
  "Your favorite mug as a tiny character",
  "Sunset through a dusty studio window",
  "A bicycle leaning against a bakery",
  "Hands folding an origami crane",
];

export function drawPrompt(): string {
  return PROMPT_DECK[Math.floor(Math.random() * PROMPT_DECK.length)] ?? PROMPT_DECK[0];
}
