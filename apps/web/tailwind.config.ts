import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./features/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#202923",
          soft: "#2C3630",
          muted: "#647067"
        },
        primary: {
          DEFAULT: "#176B52",
          dark: "#125640",
          hover: "#125640",
          light: "#B8D96B",
          soft: "#EAF2ED"
        },
        secondary: {
          DEFAULT: "#B8D96B",
          hover: "#A6C958"
        },
        surface: {
          DEFAULT: "#FFFFFF",
          secondary: "#E9EDE5",
          muted: "#F4F2E9"
        },
        line: "#D9E3D8",
        success: "#16804A",
        danger: "#C43D3D",
        warn: "#A9650B",
        info: "#35745F"
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem"
      },
      fontFamily: {
        sans: ["Inter", "var(--font-barlow)", "ui-sans-serif", "system-ui", "Segoe UI", "sans-serif"],
        display: ["Inter", "var(--font-barlow-condensed)", "var(--font-barlow)", "ui-sans-serif", "sans-serif"],
        mono: ["var(--font-plex-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"]
      },
      boxShadow: {
        card: "0 1px 2px rgba(32,41,35,0.04), 0 8px 24px rgba(23,107,82,0.06)"
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" }
        },
        "slide-up": {
          from: { opacity: "0", transform: "translateY(12px)" },
          to: { opacity: "1", transform: "translateY(0)" }
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.5" }
        }
      },
      animation: {
        "fade-in": "fade-in 160ms ease-out",
        "slide-up": "slide-up 220ms ease-out",
        "pulse-soft": "pulseSoft 1.4s ease-in-out infinite"
      }
    }
  },
  plugins: []
};

export default config;
