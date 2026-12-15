import { GitCompareArrows, ShoppingBag } from "lucide-react";
import type { PromptTemplate } from "@openuidev/react-ui";

export const BRAND_LOGO = "/buy-or-skip-logo.svg";

// Tap-to-ask starters: each one opens a full verdict screen.
export const STARTERS = [
  { displayText: "Sony WH-1000XM6: buy or skip?", prompt: "Should I buy the Sony WH-1000XM6?" },
  { displayText: "Steam Deck OLED vs Nintendo Switch 2", prompt: "Steam Deck OLED vs Nintendo Switch 2, which should I buy?" },
  { displayText: "Is the Dyson V15 Detect worth it?", prompt: "Is the Dyson V15 Detect worth the money?" },
  { displayText: "Kindle Paperwhite: buy or skip?", prompt: "Should I buy the Kindle Paperwhite?" },
];

// Fill-in-the-blank chips: pick a completion and the verdict screen starts at once.
export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    displayText: "Should I buy…",
    prompt: "Should I buy the ",
    icon: <ShoppingBag size={14} />,
    completions: [
      { displayText: "AirPods Pro 3", prompt: "Should I buy the AirPods Pro 3?" },
      { displayText: "Meta Quest 3", prompt: "Should I buy the Meta Quest 3?" },
      { displayText: "Roborock Q7 Max", prompt: "Should I buy the Roborock Q7 Max?" },
      { displayText: "Ninja Creami", prompt: "Should I buy the Ninja Creami?" },
    ],
  },
  {
    displayText: "Compare…",
    prompt: "Compare ",
    icon: <GitCompareArrows size={14} />,
    completions: [
      { displayText: "Sony WH-1000XM6 vs Bose QC Ultra", prompt: "Compare Sony WH-1000XM6 vs Bose QuietComfort Ultra" },
      { displayText: "iPad Air vs Galaxy Tab S10", prompt: "Compare iPad Air vs Samsung Galaxy Tab S10" },
      { displayText: "Kindle Paperwhite vs Kobo Clara", prompt: "Compare Kindle Paperwhite vs Kobo Clara BW" },
    ],
  },
];
