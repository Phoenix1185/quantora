import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#05080F",
        deep: "#0A101E",
        surface: "#101A2E",
        surface2: "#16233C",
        mint: { DEFAULT: "#35F2B3", deep: "#0FA97A" },
        violet: "#8B5CF6",
        gold: "#F5C453",
        text: "#EAF0FA",
        muted: "#93A1BE",
        danger: "#FF5D7A",
      },
      fontFamily: {
        display: ["Sora", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: { sm: "10px", md: "16px", lg: "22px" },
      boxShadow: {
        glow: "0 0 0 1px rgba(53,242,179,0.18), 0 12px 40px -12px rgba(53,242,179,0.35)",
        card: "0 1px 0 rgba(255,255,255,0.04) inset, 0 10px 30px -18px rgba(0,0,0,0.8)",
      },
    },
  },
  plugins: [],
};
export default config;
