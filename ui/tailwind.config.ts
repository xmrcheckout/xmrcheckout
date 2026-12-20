import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#101217",
        "ink-soft": "#1f2430",
        cream: "#ffffff",
        sand: "#f4f4f5",
        clay: "#c0733f",
        monero: "#f26822",
        sage: "#5d7a6a",
        fog: "rgba(16, 18, 23, 0.08)",
        card: "rgba(255, 255, 255, 0.9)",
        stroke: "rgba(16, 18, 23, 0.18)",
      },
      fontFamily: {
        sans: ["Space Grotesk", "Helvetica Neue", "Arial", "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(16, 18, 23, 0.04)",
        card: "0 1px 3px rgba(16, 18, 23, 0.06)",
        deep: "0 18px 42px rgba(16, 18, 23, 0.18)",
      },
      borderRadius: {
        xl: "0.5rem",
        "2xl": "0.5rem",
        "3xl": "0.625rem",
        surface: "0.625rem",
      },
    },
  },
  plugins: [],
};

export default config;
