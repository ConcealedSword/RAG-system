/** @type {import('tailwindcss').Config} */
// Design B ("Meridian") palette. Every colour is a CSS variable (see index.css) so
// the whole UI, including the original screens that use gray-*/blue-*/white,
// switches between light and dark by swapping variables, not by per-class overrides.
const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "Inter", '"Segoe UI"', "system-ui", "sans-serif"],
        serif: ["Newsreader", "Georgia", "serif"],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', "ui-monospace", "Consolas", "monospace"],
      },
      colors: {
        bg: c("c-bg"),
        paper: c("c-paper"),
        wash: c("c-wash"),
        line: c("c-line"),
        line2: c("c-line2"),
        ink: c("c-ink"),
        soft: c("c-soft"),
        dim: c("c-dim"),
        acc: c("c-acc"),
        accs: c("c-accs"),
        white: c("c-paper"),
        gray: {
          50: c("g50"), 100: c("g100"), 200: c("g200"), 300: c("g300"), 400: c("g400"),
          500: c("g500"), 600: c("g600"), 700: c("g700"), 800: c("g800"), 900: c("g900"),
        },
        blue: {
          50: c("c-accs"), 100: c("c-accs"), 200: c("b200"), 300: c("b300"), 400: c("c-acc"),
          500: c("c-acc"), 600: c("c-acc"), 700: c("b700"), 800: c("b700"), 900: c("b700"),
        },
      },
      boxShadow: {
        card: "var(--shadow-card)",
      },
    },
  },
  plugins: [],
};
