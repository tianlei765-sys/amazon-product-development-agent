import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "Inter", "system-ui", "sans-serif"]
      },
      colors: {
        ink: "#070B14",
        panel: "rgba(14, 21, 38, 0.72)",
        line: "rgba(148, 163, 184, 0.18)",
        cyanx: "#2DE2E6",
        violetx: "#8B5CF6",
        orangex: "#FF9F1C",
        mintx: "#2DD4BF"
      },
      boxShadow: {
        glow: "0 0 48px rgba(45, 226, 230, 0.16)",
        card: "0 24px 80px rgba(0, 0, 0, 0.34)"
      },
      keyframes: {
        shimmer: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" }
        },
        pulseGlow: {
          "0%, 100%": { boxShadow: "0 0 0 rgba(45, 226, 230, 0)" },
          "50%": { boxShadow: "0 0 40px rgba(45, 226, 230, 0.32)" }
        },
        floaty: {
          "0%, 100%": { transform: "translate3d(0, 0, 0)" },
          "50%": { transform: "translate3d(0, -10px, 0)" }
        }
      },
      animation: {
        shimmer: "shimmer 2.2s infinite",
        pulseGlow: "pulseGlow 2s ease-in-out infinite",
        floaty: "floaty 7s ease-in-out infinite"
      }
    }
  },
  plugins: []
};

export default config;
