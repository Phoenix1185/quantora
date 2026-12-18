import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#081128",
        deep: "#0D1834",
        surface: "#142142",
        surface2: "#1C2D53",
        mint: { DEFAULT: "#C4FF3D", deep: "#7DBB25" },
        violet: "#2E82FF",
        gold: "#FFC95A",
        text: "#F3F6FF",
        muted: "#A4B1D0",
        danger: "#FF5D7A",
      },
      fontFamily: {
        display: ["Sora", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: { sm: "10px", md: "16px", lg: "22px" },
      boxShadow: {
        glow: "0 0 0 1px rgba(196,255,61,0.2), 0 12px 40px -12px rgba(196,255,61,0.28)",
        card: "0 1px 0 rgba(255,255,255,0.04) inset, 0 10px 30px -18px rgba(0,0,0,0.8)",
      },
    },
  },
  plugins: [],
};
export default config;
