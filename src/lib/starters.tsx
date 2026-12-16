import { GitCompareArrows, ShoppingBag } from "lucide-react";
import type { PromptTemplate } from "@openuidev/react-ui";

export const BRAND_LOGO = "/buy-or-skip-logo.svg";

// Tap-to-ask starters: each one opens a full verdict screen.
const tile = (name: string, image: string, prompt = `Should I buy the ${name}?`) => ({
  displayText: name,
  prompt,
  icon: <img src={image} alt="" className="starter-tile__img" loading="lazy" />,
});

// Home tiles: the products with saved Monid runs, so every tile works in the no-spend replay mode.
export const STARTERS = [
  tile("Sony WH-1000XM6", "https://m.media-amazon.com/images/I/61ddahpESML._AC_UY218_.jpg"),
  tile("AirPods Pro 3", "https://m.media-amazon.com/images/I/61solmQSSlL._AC_UY218_.jpg"),
  tile("Steam Deck OLED", "https://m.media-amazon.com/images/I/61yx3cbytcL._AC_UY218_.jpg"),
  tile("Nintendo Switch 2", "https://m.media-amazon.com/images/I/714-Fh3ngmL._AC_UY218_.jpg"),
  tile("Dyson V15 Detect", "https://m.media-amazon.com/images/I/61KTlXRQ9ZL._AC_UY218_.jpg"),
  tile("Kindle Paperwhite", "https://m.media-amazon.com/images/I/61KMlIaN9pL._AC_UY218_.jpg"),
];

// Fill-in-the-blank chips: pick a completion and the verdict screen starts at once.
// Templates stick to products with saved Monid runs, so they work in the no-spend replay mode.
export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    displayText: "Should I buy…",
    prompt: "Should I buy the ",
    icon: <ShoppingBag size={14} />,
    completions: [
      { displayText: "AirPods Pro 3", prompt: "Should I buy the AirPods Pro 3?" },
      { displayText: "Nintendo Switch 2", prompt: "Should I buy the Nintendo Switch 2?" },
      { displayText: "Steam Deck OLED", prompt: "Should I buy the Steam Deck OLED?" },
      { displayText: "Kindle Paperwhite", prompt: "Should I buy the Kindle Paperwhite?" },
    ],
  },
  {
    displayText: "Compare…",
    prompt: "Compare ",
    icon: <GitCompareArrows size={14} />,
    completions: [
      { displayText: "Steam Deck OLED vs Switch 2", prompt: "Compare Steam Deck OLED vs Nintendo Switch 2" },
      { displayText: "AirPods Pro 3 vs Sony WH-1000XM6", prompt: "Compare AirPods Pro 3 vs Sony WH-1000XM6" },
    ],
  },
];
