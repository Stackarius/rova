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
          DEFAULT: "#111111",
          soft: "#171717",
          muted: "#737373"
        },
        primary: {
          DEFAULT: "#00843D",
          dark: "#006B31",
          light: "#3DDC84",
          soft: "#E8F5EE"
        },
        surface: {
          DEFAULT: "#FFFFFF",
          secondary: "#F5F5F5",
          muted: "#FAFAFA"
        },
        line: "#E5E5E5",
        success: "#15803D",
        danger: "#B91C1C",
        warn: "#B45309"
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem"
      },
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif"
        ]
      },
      boxShadow: {
        card: "0 1px 2px rgba(17,17,17,0.04), 0 8px 24px rgba(17,17,17,0.06)"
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
